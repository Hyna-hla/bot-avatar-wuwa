import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findBrowserExecutable, withHeadlessPage } from '../tools/lib/chrome-cdp.mjs';

function listCdpTempDirs() {
  return readdirSync(tmpdir()).filter((name) => name.startsWith('bot-avatar-cdp-'));
}

test('headless WebGL renders built-in Rin and Nadeshiko pack without console errors', async () => {
  await withHeadlessPage(async ({ navigate, evaluate, logs }) => {
    await navigate('/tools/poses.html');
    await evaluate(`new Promise((r) => {
      const check = () => document.querySelectorAll('bot-avatar').length > 0 &&
        [...document.querySelectorAll('bot-avatar')].every((el) => el.tex) ? r(true) : setTimeout(check, 50);
      check();
    })`);
    const nonTransparent = await evaluate(`(() => {
      const c = document.querySelector('bot-avatar').shadowRoot?.querySelector('canvas') || document.querySelector('bot-avatar canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let opaque = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 200) opaque++;
      return opaque;
    })()`);
    assert.ok(nonTransparent > 1000, `expected rendered avatar pixels, got ${nonTransparent}`);
    assert.deepEqual(logs.filter((l) => l.startsWith('[exception]')), []);
  });
});

test('findBrowserExecutable rejects directory CHROME_BIN and failed launch cleans up temp dirs immediately', async () => {
  const prevBin = process.env.CHROME_BIN;
  process.env.CHROME_BIN = tmpdir();
  try {
    assert.throws(() => findBrowserExecutable(), /CHROME_BIN/);
  } finally {
    if (prevBin === undefined) delete process.env.CHROME_BIN;
    else process.env.CHROME_BIN = prevBin;
  }

  const before = new Set(listCdpTempDirs());
  for (const badExecutable of [join(tmpdir(), 'missing-chrome-executable-xyz'), tmpdir()]) {
    const start = Date.now();
    await assert.rejects(
      withHeadlessPage(async () => {}, { executablePath: badExecutable }),
      /launch|ENOENT|EACCES|EPERM|EISDIR|exited|executable/i
    );
    const elapsed = Date.now() - start;
    assert.ok(elapsed < 5000, `expected failed spawn to reject immediately, took ${elapsed}ms`);
  }

  const leaked = listCdpTempDirs().filter((name) => !before.has(name));
  assert.deepEqual(leaked, []);
});

test('navigate rejects promptly instead of hanging if CDP WebSocket closes mid-load', async () => {
  let activeRes;
  let hangArrived;
  const hangArrivedPromise = new Promise((r) => {
    hangArrived = r;
  });

  const slowServer = createServer((req, res) => {
    if (req.url === '/hang.png') {
      activeRes = res;
      res.writeHead(200, { 'Content-Type': 'image/png' });
      hangArrived();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body><img src="/hang.png"></body></html>');
  });

  await new Promise((r) => slowServer.listen(0, '127.0.0.1', r));
  const { port } = slowServer.address();
  const slowUrl = `http://127.0.0.1:${port}/slow.html`;

  try {
    await withHeadlessPage(async ({ navigate, evaluate, send }) => {
      const navPromise = navigate(slowUrl);
      const rejectionCheck = assert.rejects(navPromise, /closed/i);

      await hangArrivedPromise;
      await evaluate('location.pathname');

      const { targetInfos } = await send('Target.getTargets');
      const pageTarget = targetInfos.find((t) => t.type === 'page');
      assert.ok(pageTarget, 'expected active page target');
      await send('Target.closeTarget', { targetId: pageTarget.targetId }).catch(() => {});

      let timer;
      try {
        await Promise.race([
          rejectionCheck,
          new Promise((_, rej) => {
            timer = setTimeout(() => rej(new Error('navigate hung after CDP WebSocket closed')), 4000);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    });
  } finally {
    activeRes?.destroy();
    slowServer.closeAllConnections?.();
    await new Promise((r) => slowServer.close(r));
  }
});

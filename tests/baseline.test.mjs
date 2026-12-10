import test from 'node:test';
import assert from 'node:assert/strict';
import { withHeadlessPage } from '../tools/lib/chrome-cdp.mjs';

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

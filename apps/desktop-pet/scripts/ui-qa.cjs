'use strict';

// Drive an isolated Electron instance with simulated cursor samples and in-memory
// provider responses. Never make an external request or touch portable settings.
const assert = require('node:assert/strict');
// Usage: node scripts/ui-qa.cjs [label]
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const label = process.argv[2] || 'after';

if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(root, '.pet-uiqa-'));
  const outDir = path.join(root, 'release', 'ui-qa');
  fs.mkdirSync(outDir, { recursive: true });
  try {
    for (const entry of ['src', 'package.json', 'vendor/avatars', 'vendor/bot-avatar.js', 'vendor/tray-icon.png', 'vendor/app-icon.png']) {
      fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
    }
    const result = require('node:child_process').spawnSync(
      require('electron'),
      [__filename, dir, outDir, label],
      { stdio: 'inherit', windowsHide: true, timeout: 90000 },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error('ui-qa exited with ' + result.status);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app, BrowserWindow, screen, ipcMain } = require('electron');
  const dir = process.argv[2];
  const outDir = process.argv[3];
  const tag = process.argv[4] || 'after';
  const data = path.join(dir, 'data');
  fs.mkdirSync(data, { recursive: true });

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const longLine = '漂泊者，距离周一 04:00 战歌重奏刷新只剩不到半天啦！记得把周本和千道门扉清一清哦~';
  const mockReply = '[happy]我一直都在这里呀，漂泊者。今天想先做什么呢？';

  const calls = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url: String(url), headers: options.headers, body });
    const claude = url.hostname === 'api.anthropic.com';
    return { ok: true, json: async () => claude
      ? { content: [{ type: 'text', text: mockReply }] }
      : { choices: [{ message: { content: mockReply } }] } };
  };
  let pointer = { x: 600, y: 400 };
  let rect, zones;
  const errors = [];
  ipcMain.on('pet:mask-rect', (_, r) => { rect = r; });
  ipcMain.on('pet:hit', (_, z) => { zones = z; });
  {
    app.setPath('userData', data);
    fs.writeFileSync(path.join(data, 'wuwa-pet-settings.json'), JSON.stringify({
      character: 'aemeath',
      size: 250,
      x: 80,
      y: 70,
      showHudPill: false,
      sfxMute: true,
      waveplateBase: 120,
      waveplateSyncedAt: Date.now(),
      buddy: { enabled: false },
      autoGhostInGame: false,
      bridgeEnabled: false,
      followCursor: true,
    }));

    let mainWin = null;
    app.on('browser-window-created', (_, w) => {
      w.webContents.on('console-message', (_, level, message) => {
        if (level >= 3) errors.push(message);
      });
      w.webContents.once('did-finish-load', () => {
        if (!mainWin && w.webContents.getURL().includes('index.html') && !w.webContents.getURL().includes('buddy')) {
          mainWin = w;
        }
      });
    });

    async function shot(wc, name) {
      const img = await wc.capturePage();
      const file = path.join(outDir, `${tag}-${name}.png`);
      fs.writeFileSync(file, img.toPNG());
      console.log('SHOT', file, img.getSize().width + 'x' + img.getSize().height);
    }

    async function until(test, ms = 12000) {
      const start = Date.now();
      while (Date.now() - start < ms) {
        if (test()) return true;
        await wait(80);
      }
      throw new Error('timeout');
    }
    app.whenReady().then(() => { screen.getCursorScreenPoint = () => pointer; });

    require(path.join(dir, 'src/main.cjs'));
    app.whenReady().then(async () => {
      try {
        if (!(await until(() => mainWin))) throw new Error('main window not created');
        await wait(1600);
        const wc = mainWin.webContents;

        const run = code => wc.executeJavaScript(code);
        const state = () => run('petAPI.requestState()');
        const box = () => run('document.querySelector("#pet").getBoundingClientRect().toJSON()');
        const center = b => ({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
        const local = p => ({ x: p.x - mainWin.getBounds().x, y: p.y - mainWin.getBounds().y });
        const area = screen.getPrimaryDisplay().workArea;
        const mid = center(area);
        const away = { x: mid.x + 60, y: mid.y + 70 };
        pointer = away;
        await wait(400);
        assert(!(await run('petAPI.askChat("blocked")')).ok);
        assert.equal(calls.length, 0);
        await shot(wc, '01-pet');

        const drag = async (from, to) => {
          pointer = from;
          await wait(180);
          const p = local(from);
          await run('petAPI.startDrag(' + p.x + ',' + p.y + ');petAPI.requestState()');
          pointer = to;
          await wait(80);
          await run('petAPI.stopDrag("drag");petAPI.requestState()');
          await wait(400);
        };
        for (const [edge, to] of Object.entries({
          left: { ...mid, x: area.x + 2 }, right: { ...mid, x: area.x + area.width - 3 },
          top: { ...mid, y: area.y + 2 }, bottom: { ...mid, y: area.y + area.height - 3 },
        })) {
          await drag(center(mainWin.getBounds()), to);
          assert.equal((await state()).peek?.edge, edge, JSON.stringify({ edge, to, bounds: mainWin.getBounds(), state: await state() }));
          pointer = away;
          await wait(580);
          await shot(wc, 'edge-' + edge);
          const b = await box();
          const bounds = mainWin.getBounds();
          assert(Math.abs(bounds.width - 480) <= 2 && Math.abs(bounds.height - 480) <= 2, JSON.stringify(bounds));
          console.log('PEEK', edge, mainWin.getBounds(), center(b), b.width);
          assert(Math.abs(b.width - 100) < 1);
          assert(rect && rect.left < center(b).x && rect.right > center(b).x && rect.top < center(b).y && rect.bottom > center(b).y);
          const at = { x: mainWin.getBounds().x + center(b).x, y: mainWin.getBounds().y + center(b).y };
          pointer = at;
          await wait(440);
          if (await run('matchMedia("(hover: hover) and (pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches')) {
            assert((await box()).width > b.width + 8, 'approach');
          }
          if (edge === 'left') {
            await shot(wc, 'edge-close');
            const down = { x: at.x, y: at.y + 115 };
            await drag(at, down);
            assert.equal((await state()).peek?.edge, 'left');
            assert(Math.abs(mainWin.getBounds().y - bounds.y - 115) <= 2, 'slide along the edge');
            await drag(down, mid);
          } else {
            const p = local(at);
            wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
            wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 });
            await wait(350);
          }
          assert.equal((await state()).peek, null);
          assert(Math.abs((await box()).width - 250) < 1);
        }

        await drag(center(mainWin.getBounds()), mid);
        pointer = center(mainWin.getBounds());
        await wait(300);
        assert(!zones?.length);
        const input = (type, button = 'left', dx = 0, dy = 0) => {
          const p = local(pointer);
          wc.sendInputEvent({ type, button, x: p.x + dx, y: p.y + dy, clickCount: 1 });
        };
        input('mouseDown', 'middle');
        input('mouseUp', 'middle');
        await wait(150);
        assert(await run('!!document.querySelector(".snack")'), 'middle click');
        await shot(wc, 'snack');
        await wait(900);
        input('mouseDown');
        await wait(790);
        assert(await run('document.querySelector("#emote-layer").textContent.includes("💕")'), 'hold');
        await shot(wc, 'cuddle');
        input('mouseUp');
        await wait(1500);
        wc.send('pet:toast', longLine);
        await wait(280);
        await shot(wc, '03-bubble-long');

        await run('petAPI.openSettings();true');
        await until(() => BrowserWindow.getAllWindows().some(w => w.webContents.getURL().includes('settings.html')));
        const sw = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('settings.html'));
        const swc = sw.webContents;
        const ui = code => swc.executeJavaScript(code);
        await wait(480);
        for (const tab of ['assistant', 'appearance', 'audio', 'system', 'about']) {
          await ui('document.querySelector(\'[data-tab="' + tab + '"]\').click();true');
          await wait(120);
          await shot(swc, 'settings-' + tab);
        }
        await ui('document.querySelector(\'[data-tab="assistant"]\').click();true');
        for (const provider of ['openai', 'anthropic']) {
          await ui('document.querySelector(\'[data-preset="' + provider + '"]\').click();true');
          assert.equal(await ui('llmKey.value'), '');
          await ui('llmKey.value="qa-only-key";llmKey.dispatchEvent(new Event("input"));btnTestLlm.click();true');
          await wait(160);
          assert.match(await ui('llmStatus.textContent'), /连接成功/);
          await ui('btnSaveLlm.click();true');
          await wait(300);
          const snap = await ui('settingsAPI.getSnapshot()');
          assert(!JSON.stringify(snap).includes('qa-only-key'));
          assert(!fs.readFileSync(path.join(data, 'wuwa-pet-settings.json'), 'utf8').includes('qa-only-key'));
          assert.equal(snap.current.llmConfig.provider, provider);
          assert.equal((await state()).chatReady, true);
          assert(!(await ui('settingsAPI.testLlm({baseUrl:"https://other.example/v1"})')).ok);
          assert(!(await ui('settingsAPI.update({llmConfig:{baseUrl:"http://localhost:1234/v1"}})')).ok);
          assert.equal(await ui('llmKey.value'), '');
          sw.hide();
          wc.send('pet:toggle-chat');
          await wait(240);
          assert.equal(zones.length, 1);
          await run('chatInput.value="今天想先做什么呢？";document.querySelector("form").requestSubmit();true');
          await wait(400);
          assert.match(await run('chatLog.textContent'), /我一直都在这里/);
          await shot(wc, provider + '-reply');
          await run('chatHistory.click();true');
          await wait(320);
          assert.equal(zones.length, 2);
          assert((await box()).bottom < await run('chatPanel.getBoundingClientRect().top'));
          await shot(wc, provider + '-history');
          await run('chatClose.click();true');
          await wait(240);
          assert.equal(zones.length, 0);
          sw.show();
        }
        assert.deepEqual(calls.map(c => c.url), [
          ...Array(2).fill('https://api.openai.com/v1/chat/completions'),
          ...Array(2).fill('https://api.anthropic.com/v1/messages'),
        ]);
        assert.equal(calls.at(-1).body.messages.length, 1);
        assert.equal(calls.at(-1).headers['x-api-key'], 'qa-only-key');
        assert.equal(calls[1].headers.Authorization, 'Bearer qa-only-key');
        await ui('settingsAPI.update({size:130})');
        await wait(240);
        wc.send('pet:toggle-chat');
        await run('chatHistory.click();true');
        await wait(250);
        await shot(wc, 'small-history');
        await ui('settingsAPI.action("reset-position")');
        assert.deepEqual(errors, []);
        console.log('PASS: four edges, approach, restore, drag, hold, snack, chat history, two model protocols, key isolation');
      } catch (error) {
        console.error(error, errors);
        app.exit(1);
        return;
      }
      app.quit();
    });
  }
}
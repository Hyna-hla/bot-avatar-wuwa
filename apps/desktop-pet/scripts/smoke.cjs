'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');

// Work in a private copy: even a developer's ./data or portable.flag must
// never route a smoke test to their actual settings or custom packs.
if (!process.versions.electron) {
  const dir = fs.mkdtempSync(path.join(root, '.pet-test-'));
  try {
    for (const entry of ['src', 'vendor/avatars', 'vendor/bot-avatar.js', 'vendor/tray-icon.png', 'vendor/app-icon.png']) {
      fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
    }
    if (process.env.PET_NO_WEBGL) {
      // Simulate an unavailable driver in the disposable copy only.
      const core = path.join(dir, 'vendor/bot-avatar.js');
      fs.writeFileSync(core, `{
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
          return type === 'webgl' ? null : original.call(this, type, ...args);
        };
      }\n` + fs.readFileSync(core, 'utf8'));
    }
    const result = require('node:child_process').spawnSync(require('electron'), [__filename, dir], {
      stdio: 'inherit', windowsHide: true, timeout: 40000,
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'data/wuwa-pet-settings.json'), 'utf8'));
    assert.equal(saved.size, 240);
    console.log('PASS: exit flush');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app, BrowserWindow, ipcMain, powerMonitor } = require('electron');
  const dir = process.argv[2];
  const data = path.join(dir, 'data');
  fs.mkdirSync(data);
  app.setPath('userData', data);
  fs.writeFileSync(path.join(data, 'wuwa-pet-settings.json'), JSON.stringify({
    buddy: { enabled: true }, llmConfig: { apiKey: 'private' },
    autoGhostInGame: false, bridgeEnabled: false, followCursor: false,
  }));

  const masks = new Set();
  const revisions = new Map();
  const loads = new Map();
  function fail(error) { console.error(error); app.exit(1); }
  process.on('uncaughtException', fail);
  process.on('unhandledRejection', fail);
  app.on('browser-window-created', (_, w) => {
    w.hide();
    const wc = w.webContents;
    wc.on('did-start-loading', () => {
      masks.delete(wc.id);
      revisions.delete(wc.id);
    });
    wc.on('did-finish-load', () => loads.set(wc.id, (loads.get(wc.id) || 0) + 1));
  });
  ipcMain.on('pet:alpha-mask', (ev, data) => {
    if (data?.mask?.length !== 4096 || !data.mask.includes(1)) return;
    if (revisions.get(ev.sender.id) === data.revision) return;
    revisions.set(ev.sender.id, data.revision);
    masks.add(ev.sender.id);
  });
  async function until(test, message) {
    for (let n = 0; n < 140; n++) {
      if (test()) return;
      await wait(50);
    }
    assert.fail(message);
  }
  require(path.join(dir, 'src/main.cjs'));
  app.whenReady().then(async () => {
    await until(() => masks.size === 2, 'initial render');
    const windows = BrowserWindow.getAllWindows().map(w => w.webContents);
    const a = windows.find(w => !w.getURL().includes('buddy'));
    const b = windows.find(w => w !== a);
    for (const wc of windows) {
      const st = await wc.executeJavaScript('petAPI.requestState()');
      assert(!st.llmConfig);
      assert.equal(st.isBuddy, wc === b);
      assert.equal(st.maxFps, 60);
    }
    powerMonitor.emit('lock-screen');
    powerMonitor.emit('suspend');
    powerMonitor.emit('resume');
    for (const wc of windows) {
      assert((await wc.executeJavaScript('petAPI.requestState()')).suspended);
      assert(await wc.executeJavaScript('document.querySelector("bot-avatar").suspended && !document.querySelector("bot-avatar").blinkTimer'));
    }
    powerMonitor.emit('unlock-screen');
    for (const wc of windows) {
      assert.equal((await wc.executeJavaScript('petAPI.requestState()')).suspended, false);
      assert(await wc.executeJavaScript('!document.querySelector("bot-avatar").suspended && !!document.querySelector("bot-avatar").blinkTimer'));
    }
    console.log('PASS: overlapping sleep and lock events');
    masks.delete(a.id);
    await a.executeJavaScript('petAPI.cycleCharacter(1);petAPI.cycleCharacter(1);petAPI.cycleCharacter(1);true');
    await until(() => masks.has(a.id), 'fast switching');
    assert.equal(await a.executeJavaScript('document.querySelector("bot-avatar").rig'), 'denia');
    console.log('PASS: dual windows and fast switching');

    for (const [i, id] of ['lily', 'shorekeeper'].entries()) {
      masks.delete(a.id);
      await a.executeJavaScript("petAPI.loadPack('" + id + "').then(p => petAPI.importPackJson('demo.json', JSON.stringify(p)))");
      await until(() => masks.has(a.id), 'hot reload');
      const st = await a.executeJavaScript('petAPI.requestState()');
      assert.equal(st.packVersion, i + 1);
      assert.equal(st.character, 'custom-demo');
    }
    console.log('PASS: same-ID replacement');

    if (!process.env.PET_NO_WEBGL) {
      await a.executeJavaScript('document.querySelector("canvas").getContext("webgl").getExtension("WEBGL_lose_context").loseContext();true');
      await until(() => loads.get(a.id) === 2 && masks.has(a.id), 'WebGL recovery');
      assert.equal(await a.executeJavaScript('document.querySelector("bot-avatar").rig'), 'custom-demo');
      console.log('PASS: WebGL context loss');
    } else {
      assert.equal(await a.executeJavaScript('document.querySelector("bot-avatar canvas") === null'), true);
      console.log('PASS: flat fallback and hit mask without WebGL');
    }
    const primaryLoads = loads.get(a.id);
    b.forcefullyCrashRenderer();
    await until(() => loads.get(b.id) === 2 && masks.has(b.id), 'buddy crash recovery');
    assert.equal(await b.executeJavaScript('document.querySelector("bot-avatar").rig'), 'rover-female');
    assert.equal(loads.get(a.id), primaryLoads);
    console.log('PASS: isolated renderer crash recovery');
    await a.executeJavaScript('petAPI.resizeStep(1);petAPI.requestState()');
    app.quit();
  }).catch(fail);
}

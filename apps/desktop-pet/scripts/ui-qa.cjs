'use strict';

// UI screenshot QA harness: launches a disposable copy of the pet with a mock
// loopback LLM, drives the renderer via executeJavaScript and captures PNGs.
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
  const { app, BrowserWindow } = require('electron');
  const http = require('node:http');
  const dir = process.argv[2];
  const outDir = process.argv[3];
  const tag = process.argv[4] || 'after';
  const data = path.join(dir, 'data');
  fs.mkdirSync(data, { recursive: true });

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const longLine = '漂泊者，距离周一 04:00 战歌重奏刷新只剩不到半天啦！记得把周本和千道门扉清一清哦~';
  const mockReply = '[happy]我一直都在这里呀，漂泊者。今天想先做什么呢？';

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && req.url.endsWith('/models')) {
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'qa-mock' }, { id: 'qwen2.5:7b' }] }));
      return;
    }
    if (req.method === 'POST' && req.url.endsWith('/chat/completions')) {
      req.resume();
      req.on('end', () => {
        res.end(JSON.stringify({ choices: [{ message: { content: mockReply } }] }));
      });
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });

  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    app.setPath('userData', data);
    fs.writeFileSync(path.join(data, 'wuwa-pet-settings.json'), JSON.stringify({
      character: 'aemeath',
      size: 250,
      x: 80,
      y: 70,
      showHudPill: true,
      waveplateBase: 120,
      waveplateSyncedAt: Date.now(),
      llmConfig: { enabled: true, baseUrl: `http://127.0.0.1:${port}/v1`, model: 'qa-mock', apiKey: '' },
      buddy: { enabled: false },
      autoGhostInGame: false,
      bridgeEnabled: false,
      followCursor: false,
    }));

    let mainWin = null;
    app.on('browser-window-created', (_, w) => {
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
      return false;
    }

    require(path.join(dir, 'src/main.cjs'));
    app.whenReady().then(async () => {
      try {
        if (!(await until(() => mainWin))) throw new Error('main window not created');
        await wait(1600);
        const wc = mainWin.webContents;

        await wc.executeJavaScript('document.getElementById("bubble").classList.remove("visible");true');
        await wait(250);
        await shot(wc, '01-pet');

        await wc.executeJavaScript(`(() => {
          document.getElementById('quickDock').classList.add('visible');
          document.getElementById('hud').classList.add('visible');
          document.getElementById('hud').classList.add('dock-hover');
          return true;
        })()`);
        await wait(280);
        await shot(wc, '02-dock-hud');
        await wc.executeJavaScript(`(() => {
          document.getElementById('quickDock').classList.remove('visible');
          document.getElementById('hud').classList.remove('dock-hover');
          return true;
        })()`);

        wc.send('pet:toast', longLine);
        await wait(550);
        await shot(wc, '03-bubble-long');

        wc.send('pet:toggle-chat');
        await wait(420);
        await shot(wc, '04-chat-open');

        const hasPanel = await wc.executeJavaScript('Boolean(document.getElementById("chatPanel"))');
        if (hasPanel) {
          await wc.executeJavaScript(`(() => {
            const input = document.getElementById('chatInput');
            const form = document.getElementById('chat-capsule');
            input.value = '今天想先做什么呢？';
            form.requestSubmit();
            return true;
          })()`);
          await wait(650);
          await shot(wc, '05-chat-reply');
        }

        const canOpenSettings = await wc.executeJavaScript('Boolean(window.petAPI.openSettings)');
        if (canOpenSettings) {
          await wc.executeJavaScript('window.petAPI.openSettings();true');
          const got = await until(() => BrowserWindow.getAllWindows().some(w => w.webContents.getURL().includes('settings.html')));
          if (got) {
            const sw = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('settings.html'));
            await wait(700);
            const swc = sw.webContents;
            const tabs = ['assistant', 'appearance', 'audio', 'system', 'about'];
            let i = 0;
            for (const tab of tabs) {
              await swc.executeJavaScript(`document.querySelector('[data-tab="${tab}"]').click();true`);
              await wait(260);
              await shot(swc, `0${6 + i}-settings-${tab}`);
              i++;
            }
            // Exercise the model probe + appearance render on the after build.
            await swc.executeJavaScript(`document.querySelector('[data-tab="assistant"]').click();true`);
            await wait(200);
            const tested = await swc.executeJavaScript(`(() => {
              const btn = document.getElementById('btnTestLlm');
              if (btn) btn.click();
              return Boolean(btn);
            })()`);
            if (tested) {
              await wait(700);
              await shot(swc, '11-settings-llm-tested');
            }

            // End-to-end round-trip through the validated settings IPC.
            const checks = await swc.executeJavaScript(`(async () => {
              const api = window.settingsAPI;
              const out = {};
              let r = await api.update({ size: 300 });
              out.sizeOk = Boolean(r.ok && r.snapshot.current.size === 300);
              r = await api.update({ llmConfig: { baseUrl: 'http://example.com/v1', model: 'x' } });
              out.rejectPublicHost = Boolean(!r.ok);
              r = await api.update({ llmConfig: { enabled: true, baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', apiKey: '' } });
              out.saveLlm = Boolean(r.ok);
              r = await api.update({ persona: { characterId: 'aemeath', systemPrompt: 'QA 自定义人设' } });
              const c1 = r.ok && r.snapshot.characters.find(c => c.id === 'aemeath').persona === 'QA 自定义人设';
              r = await api.update({ persona: { characterId: 'aemeath', systemPrompt: '' } });
              const c2 = r.ok && r.snapshot.characters.find(c => c.id === 'aemeath').persona === '';
              out.personaRoundTrip = Boolean(c1 && c2);
              r = await api.action('reset-position');
              out.resetPosition = Boolean(r.ok);
              r = await api.action('unknown-action');
              out.rejectUnknownAction = Boolean(!r.ok);
              out.shortcuts = (await api.getSnapshot()).shortcuts;
              return out;
            })()`);
            const petState = await wc.executeJavaScript('window.petAPI.requestState()');
            checks.petStateSize = petState?.size;
            console.log('QA_CHECKS', JSON.stringify(checks));

            await swc.executeJavaScript(`document.querySelector('[data-tab="appearance"]').click();true`);
            await wait(300);
            await shot(swc, '12-settings-after-change');
          }
        }
      } catch (error) {
        console.error(error);
        app.exit(1);
        return;
      }
      server.close();
      app.quit();
    });
  });
}
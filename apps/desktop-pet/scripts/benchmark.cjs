'use strict';

// Run the real page, preload and avatar assets in disposable Electron windows.
// No production profile, global shortcuts, bridge server or synthetic OS input.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { setTimeout: wait } = require('node:timers/promises');
const root = process.env.PET_RELEASE
  ? path.resolve(__dirname, '../release/WuWaBotPet-win32-x64/resources/app')
  : path.resolve(__dirname, '..');

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-bench-'));
  try {
    const result = require('node:child_process').spawnSync(require('electron'), [__filename, profile], {
      stdio: 'inherit', windowsHide: true, timeout: 90000,
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const profile = process.argv[2];
  app.setPath('userData', profile);
  const preload = path.join(root, 'src/preload.cjs');
  const masks = new Map();
  const revisions = new Map();
  const ids = ['aemeath', 'rover-female', 'qingxiao', 'lily', 'denia', 'rover-male', 'shorekeeper'];
  ipcMain.handle('pet:load-pack', (_, id) => {
    assert(ids.includes(id));
    return fs.promises.readFile(path.join(root, 'vendor/avatars', id + '.json'), 'utf8');
  });
  ipcMain.on('pet:alpha-mask', (event, data) => {
    assert(data?.mask?.includes(1), 'empty alpha mask');
    if (data.revision != null && revisions.get(event.sender.id) === data.revision) return;
    revisions.set(event.sender.id, data.revision);
    masks.set(event.sender.id, data.mask);
  });

  const run = (w, fn) => w.webContents.executeJavaScript('(' + fn + ')()');
  async function choose(w, character, size) {
    const wc = w.webContents;
    await run(w, () => {
      window.benchLoaded = false;
      document.querySelector('bot-avatar').addEventListener('load', () => { window.benchLoaded = true; }, { once: true });
    });
    masks.delete(wc.id);
    wc.send('pet:state', { character, size, maxFps: Number(process.env.PET_FPS ?? 60), followCursor: true, lockedClickThrough: false, packVersion: 0 });
    const start = performance.now();
    while (!masks.has(wc.id) || !await run(w, () => window.benchLoaded)) {
      assert(performance.now() - start < 6000, 'missing mask for ' + character);
      await wait(10);
    }
    const elapsed = Math.round(performance.now() - start);
    assert.equal(await run(w, () => document.querySelector('bot-avatar').rig), character);
    return elapsed;
  }

  async function open(index) {
    const size = index ? 200 : 220;
    const width = Math.round(size * 1.92);
    const w = new BrowserWindow({
      x: 40 + index * 440, y: 40, focusable: false, skipTaskbar: true, width, height: width, frame: false, show: false, transparent: true,
      webPreferences: { preload, backgroundThrottling: false },
    });
    w.webContents.on('console-message', event => {
      if (event.level === 'error') console.error(event.message.slice(0, 240));
    });
    w.setIgnoreMouseEvents(true);
    w.showInactive();
    await w.loadFile(path.join(root, 'src/index.html'));
    await run(w, () => {
      const pet = document.querySelector('bot-avatar');
      pet.blink = 'off';
      const step = pet.step;
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      window.stats = { times: [], copies: 0, pixels: 0 };
      pet.step = function(dt) {
        stats.times.push(performance.now());
        return step.call(this, dt);
      };
      CanvasRenderingContext2D.prototype.drawImage = function(...args) {
        if (this.canvas === pet.canvas) {
          stats.copies++;
          stats.pixels += pet.canvas.width * pet.canvas.height;
        }
        return draw.apply(this, args);
      };
    });
    const loadMs = await choose(w, ids[index], size);
    console.log('load', ids[index], loadMs, 'ms', await run(w, () => {
      const cv = document.querySelector('bot-avatar').canvas;
      return { width: cv.width, dpr: devicePixelRatio, direct: !!cv.getContext('webgl') };
    }));
    return w;
  }

  async function memory(label, windows) {
    const resources = await Promise.all(windows.map(w => run(w, () => {
      const surface = document.querySelector('bot-avatar').surface;
      return { layers: surface.textures.size, meshes: surface.meshes.size,
        decoding: surface.decoding?.size };
    })));
    const metrics = app.getAppMetrics();
    const total = key => Math.round(metrics.reduce((sum, p) => sum + p.memory[key], 0) / 1024);
    console.log(JSON.stringify({ label, workingSetMiB: total('workingSetSize'),
      privateMiB: total('privateBytes'), resources,
      processes: metrics.map(p => [p.type, Math.round(p.memory.workingSetSize / 1024), Math.round(p.memory.privateBytes / 1024)]) }));
  }

  async function measure(label, windows, moving, duration) {
    await Promise.all(windows.map(w => run(w, () => {
      window.stats = { times: [], copies: 0, pixels: 0 };
    })));
    app.getAppMetrics();
    const start = performance.now();
    const timer = moving && setInterval(() => {
      const t = (performance.now() - start) / 380;
      for (const w of windows) w.webContents.send('pet:cursor', {
        x: 200 + 620 * Math.cos(t), y: 200 + 520 * Math.sin(t), inside: false, hit: false,
      });
    }, 16);
    await wait(duration);
    if (timer) clearInterval(timer);
    const elapsed = performance.now() - start;
    const metrics = app.getAppMetrics();
    const cpu = metrics.reduce((s, p) => s + p.cpu.percentCPUUsage, 0);
    const results = await Promise.all(windows.map(w => run(w, () => {
      const times = stats.times;
      const gaps = times.slice(1).map((v, i) => v - times[i]).sort((a,b) => a - b);
      return { frames: times.length, p95: gaps[Math.floor(gaps.length * 0.95)] || 0,
        copies: stats.copies, pixels: stats.pixels };
    })));
    console.log(JSON.stringify({ label, cpuPct: +Math.max(0, cpu).toFixed(2),
      workingSetMiB: Math.round(metrics.reduce((s, p) => s + p.memory.workingSetSize, 0) / 1024),
      windows: results.map(r => ({ fps: +(1000 * r.frames / elapsed).toFixed(1),
        p95ms: +r.p95.toFixed(1), copies: r.copies, copiedMP: +(r.pixels / 1e6).toFixed(1) })) }));
  }

  app.whenReady().then(async () => {
    const a = await open(0);
    if (process.env.PET_MEMORY) {
      const b = await open(1);
      await wait(750);
      await memory('initial', [a, b]);
      const cycles = Number(process.env.PET_MEMORY);
      assert(Number.isInteger(cycles) && cycles >= 1 && cycles <= 20);
      const initialMasks = [a, b].map(w => masks.get(w.webContents.id));
      for (let cycle = 1; cycle <= cycles; cycle++) {
        for (let n = 1; n <= ids.length; n++) {
          await Promise.all([choose(a, ids[n % ids.length], 220), choose(b, ids[(n + 1) % ids.length], 200)]);
        }
        await wait(750);
        for (const [i, w] of [a, b].entries()) {
          assert.deepEqual(masks.get(w.webContents.id), initialMasks[i], 'hit silhouette changed');
          const usage = await run(w, () => {
            const r = document.querySelector('bot-avatar').surface;
            return [r.textures.size, r.meshes.size, r.decoding.size];
          });
          assert.deepEqual(usage, [i ? 5 : 6, 2, 0]);
        }
        await memory('cycle ' + cycle, [a, b]);
      }
      await wait(3000);
      await memory('settled', [a, b]);
      b.destroy();
    } else if (!process.env.PET_COMPARE_ONLY) {
      await wait(500);
      await measure('idle', [a], false, 1200);
      await measure('follow', [a], true, 3000);
      const b = await open(1);
      await measure('dual', [a, b], true, 3000);
      const timings = [];
      for (const id of ids.slice(1).concat(ids[0])) timings.push(await choose(a, id, 220));
      console.log('switch ms', timings.join(', '));
      b.destroy();
    }
    const diff = await run(a, async () => {
      const direct = document.querySelector('bot-avatar');
      direct.pose = '0 0';
      const original = HTMLCanvasElement.prototype.getContext;
      let referenceGL;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        const context = original.call(this, type, ...args);
        if (type === 'webgl') referenceGL = context;
        return context;
      };
      const shared = document.createElement('bot-avatar');
      shared.blink = 'off';
      shared.rig = direct.rig;
      shared.style.cssText = 'position:absolute;width:220px;visibility:hidden';
      const loaded = new Promise(resolve => shared.addEventListener('load', resolve, { once: true }));
      document.body.append(shared);
      await loaded;
      HTMLCanvasElement.prototype.getContext = original;
      // Compare the actual premultiplied framebuffers, before Chromium converts
      // transparent pixels to straight alpha for the Canvas2D readback.
      function pixels(pet, pose, gl) {
        pet.pose = pose;
        const n = pet.canvas.width;
        const pixels = new Uint8Array(n * n * 4);
        gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        if (!pixels.some(value => value)) throw new Error('Empty comparison frame');
        return pixels;
      }
      return ['12 -8', '0 0', '-14 6', '0 0'].map(pose => {
        const actual = pixels(direct, pose, direct.surface.gl);
        const expected = pixels(shared, pose, referenceGL);
        const repeat = pixels(direct, pose, direct.surface.gl);
        let repeatDiff = 0;
        for (let i = 0; i < actual.length; i++) if (actual[i] !== repeat[i]) repeatDiff++;
        let changed = 0, alpha = 0, max = 0;
        for (let i = 0; i < actual.length; i++) if (actual[i] !== expected[i]) {
          changed++;
          if (i % 4 === 3) alpha++;
          max = Math.max(max, Math.abs(actual[i] - expected[i]));
        }
        return { pose, changed, alpha, max, repeatDiff };
      });
    });
    console.log('RGBA channel differences vs shared renderer', diff);
    // A repeated draw of the same pose can differ by one level at MSAA edges.
    // Enforce both per-channel and total error bounds, plus exact interaction masks above.
    assert(diff.every(d => d.max <= 1 && d.changed <= 64 && d.repeatDiff <= 64));
    a.destroy();
    app.quit();
  }).catch(error => { console.error(error); app.exit(1); });
}

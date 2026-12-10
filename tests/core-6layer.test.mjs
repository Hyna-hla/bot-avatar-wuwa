import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { h } from '../packages/vue/node_modules/vue/index.mjs';
import { renderToString } from '../packages/vue/node_modules/vue/server-renderer/index.mjs';
import { BotAvatar as VueBotAvatar } from '../packages/vue/index.js';
import React from '../packages/react/node_modules/react/index.js';
import { BotAvatar as ReactBotAvatar } from '../packages/react/index.js';
import { withHeadlessPage } from '../tools/lib/chrome-cdp.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const INIT_HOOKS = `(() => {
  window.__rafCalls = 0;
  const origRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    window.__rafCalls++;
    return origRaf(cb);
  };
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, opts) {
    if (type === 'webgl' || type === 'experimental-webgl') {
      const gl = origGetContext.call(this, type, { ...(opts || {}), preserveDrawingBuffer: true });
      if (gl && !window.__botAvatarGl) {
        window.__botAvatarGl = gl;
        window.__botAvatarGlCanvas = this;
      }
      return gl;
    }
    return origGetContext.call(this, type, opts);
  };
})();`;

const STAGE_HELPERS = `(() => {
  window.__testHelpers = {
    fnv1a(u8) {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < u8.length; i++) {
        h ^= u8[i];
        h = Math.imul(h, 16777619) >>> 0;
      }
      return h >>> 0;
    },
    makePng(size, drawFn) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const cx = cv.getContext('2d');
      drawFn(cx, size, cv);
      return cv.toDataURL('image/png');
    },
    waitLoad(el, timeoutMs = 2000) {
      return new Promise((resolve, reject) => {
        if (el.tex) return resolve(true);
        const timer = setTimeout(() => reject(new Error('Timed out waiting for bot-avatar load')), timeoutMs);
        el.addEventListener('load', () => {
          clearTimeout(timer);
          resolve(true);
        }, { once: true });
      });
    },
    mountCleanAvatar(attrs = {}) {
      const g = document.getElementById('g');
      if (g) g.innerHTML = '';
      document.querySelectorAll('bot-avatar.__test').forEach((n) => n.remove());
      const el = document.createElement('bot-avatar');
      el.className = '__test';
      el.style.width = attrs.width || '200px';
      for (const [k, v] of Object.entries(attrs)) {
        if (k !== 'width' && v != null) el.setAttribute(k, v);
      }
      document.body.append(el);
      return el;
    },
    read2d(el) {
      const c = el.querySelector('canvas');
      const scratch = document.createElement('canvas');
      scratch.width = c.width;
      scratch.height = c.height;
      const cx = scratch.getContext('2d', { willReadFrequently: true });
      cx.drawImage(c, 0, 0);
      return { w: c.width, h: c.height, data: cx.getImageData(0, 0, c.width, c.height).data };
    },
    readGl(el) {
      const c = el.querySelector('canvas');
      const gl = window.__botAvatarGl;
      const buf = new Uint8Array(c.width * c.height * 4);
      gl.finish();
      gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return buf;
    },
    maxChannelDiff(a, b) {
      let m = 0;
      for (let i = 0; i < a.length; i++) {
        const d = Math.abs(a[i] - b[i]);
        if (d > m) m = d;
      }
      return m;
    },
    uvToCanvasXY(el, u, v) {
      const c = el.querySelector('canvas');
      const w = c.width;
      const z = el.config.zoom ?? 1;
      const rx = el.config.faceWidth && el.config.faceWidth !== 1 ? el.config.head.rx : 0;
      const wide = el.config.faceWidth && el.config.faceWidth !== 1;
      const bleed = Math.max(
        el.config.overflow,
        (Math.max(0.5, el.config.extraExtent ?? 0.5) + el.config.overflow) * z - 0.5
      );
      const scale = (2 * z) / (1 + 2 * bleed);
      const ndcX = (u - 0.5) * scale;
      const ndcY = (0.5 - v) * scale;
      return [
        Math.round(((ndcX + 1) * 0.5) * w),
        Math.round(((1 - ndcY) * 0.5) * w),
      ];
    },
  };
})();`;

async function openStage(ctx, query = 'y=0&p=0&s=120') {
  await ctx.navigate(`/tools/poses.html?${query}`);
  await ctx.evaluate(`new Promise((r) => {
    const f = () => [...document.querySelectorAll('bot-avatar')].every((e) => e.tex) ? r(true) : setTimeout(f, 30);
    f();
  })`);
  await ctx.evaluate(STAGE_HELPERS);
}

test('core 6-layer WebGL suite', async (t) => {
  const nadeshikoPack = JSON.parse(readFileSync(resolve(REPO_ROOT, 'avatars/nadeshiko.json'), 'utf8'));
  await withHeadlessPage(async (ctx) => {
    await ctx.send('Page.addScriptToEvaluateOnNewDocument', { source: INIT_HOOKS });

    await t.test('test_v1_pack_backward_compat_pixel_identity', async () => {
      const logStart = ctx.logs.length;
      await openStage(ctx, 'y=0,15&p=0,-8&s=120');
      const res = await ctx.evaluate(`(async () => {
      const H = window.__testHelpers;
      const avatars = [...document.querySelectorAll('bot-avatar')];
      const byPose = Object.fromEntries(avatars.map((el) => {
        const { w, h, data } = H.read2d(el);
        return [el.getAttribute('pose'), { w, h, hash: H.fnv1a(data) }];
      }));

      // Verify explicit solid eye-style matches v1 default (within <=1 LSB hardware MSAA), while wuwa differs
      const rin0 = avatars.find((el) => el.getAttribute('pose') === '0 0');
      rin0.applyPose();
      const rinDefaultGl = H.readGl(rin0);
      rin0.eyeStyle = 'solid';
      const solidMaxGlDiff = H.maxChannelDiff(rinDefaultGl, H.readGl(rin0));
      rin0.eyeStyle = 'wuwa';
      const wuwaMaxGlDiff = H.maxChannelDiff(rinDefaultGl, H.readGl(rin0));
      rin0.eyeStyle = null;
      const restoredMaxGlDiff = H.maxChannelDiff(rinDefaultGl, H.readGl(rin0));

      // Verify a real version: 1 pack (nadeshiko) renders identically with default vs eye-style="solid"
      BotAvatar.define('v1-nadeshiko', ${JSON.stringify(nadeshikoPack)});
      const nad = H.mountCleanAvatar({ rig: 'v1-nadeshiko', pose: '0 0', width: '160px', blink: 'off' });
      await H.waitLoad(nad);
      const nadDefaultGl = H.readGl(nad);
      nad.setAttribute('eye-style', 'solid');
      const nadSolidMaxGlDiff = H.maxChannelDiff(nadDefaultGl, H.readGl(nad));
      nad.setAttribute('eye-style', 'wuwa');
      const nadWuwaMaxGlDiff = H.maxChannelDiff(nadDefaultGl, H.readGl(nad));
      BotAvatar.undefine('v1-nadeshiko');

      return { byPose, solidMaxGlDiff, wuwaMaxGlDiff, restoredMaxGlDiff, nadSolidMaxGlDiff, nadWuwaMaxGlDiff };
    })()`);

    assert.equal(res.byPose['0 0'].hash, 3088225376, 'Rin pose="0 0" must match v1 baseline pixel-for-pixel');
    assert.equal(res.byPose['15 -8'].hash, 4069169540, 'Rin pose="15 -8" must match v1 baseline pixel-for-pixel');
    assert.ok(res.solidMaxGlDiff <= 1, `explicit solid must match v1 default (maxGlDiff=${res.solidMaxGlDiff})`);
    assert.ok(res.restoredMaxGlDiff <= 1, `removing eye-style must restore v1 default (maxGlDiff=${res.restoredMaxGlDiff})`);
    assert.ok(res.wuwaMaxGlDiff > 40, `wuwa eye-style must alter eye rendering when explicitly set (maxGlDiff=${res.wuwaMaxGlDiff})`);
    assert.ok(res.nadSolidMaxGlDiff <= 1, `v1 nadeshiko pack must default to solid eye rendering (maxGlDiff=${res.nadSolidMaxGlDiff})`);
    assert.ok(res.nadWuwaMaxGlDiff > 40, `v1 nadeshiko pack must support explicit wuwa eye-style (maxGlDiff=${res.nadWuwaMaxGlDiff})`);
    assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_backExtra_flat_plane_and_shellMap_isolation', async () => {
      const logStart = ctx.logs.length;
      await openStage(ctx);
      const res = await ctx.evaluate(`(async () => {
      const H = window.__testHelpers;
      const S = 256;
      const back = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(90, 50, 30)';
        cx.beginPath();
        cx.arc(S * 0.5, S * 0.5, S * 0.34, 0, Math.PI * 2);
        cx.fill();
      });
      const face = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(245, 215, 195)';
        cx.beginPath();
        cx.arc(S * 0.5, S * 0.5, S * 0.25, 0, Math.PI * 2);
        cx.fill();
      });
      // Cyan halo well outside the skull ellipse at u=0.12, v=0.15
      const backExtra = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(0, 255, 255)';
        cx.beginPath();
        cx.arc(S * 0.12, S * 0.15, S * 0.04, 0, Math.PI * 2);
        cx.fill();
      });

      const pack = {
        format: 'bot-avatar-pack',
        version: 2,
        rig: {
          head: { x: 0.5, y: 0.5, rx: 0.30, ry: 0.30, depth: 0.30, profile: 0.8 },
          bumps: [],
          outlineFill: 0,
          hairDepth: 0.05,
          backDepth: -0.07,
          backExtraDepth: -0.20,
          backExtra: { lag: 0, unlit: true },
          backShell: { depth: 0.30, taper: [0.65, 0.90], uv: 0.92 },
          shade: 0.3,
          camera: 3.2,
          rest: { yaw: 0, pitch: 0 },
          idle: { yaw: 0, pitch: 0 },
          headYaw: [-18, 18],
          headPitch: [-12, 8],
          gazeYaw: [-40, 40],
          gazePitch: [-28, 28],
          reach: 1.4,
          overflow: 0.15,
        },
        layers: { face, back, backExtra, flat: face },
      };

      BotAvatar.define('test-back-extra', pack);
      const el = H.mountCleanAvatar({ rig: 'test-back-extra', pose: '0 0', width: '240px', blink: 'off' });
      await H.waitLoad(el);

      const findCyanCentroid = () => {
        const { w, h, data } = H.read2d(el);
        let sx = 0, sy = 0, count = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const k = (y * w + x) * 4;
            if (data[k + 3] > 200 && data[k] < 40 && data[k + 1] > 220 && data[k + 2] > 220) {
              sx += x; sy += y; count++;
            }
          }
        }
        return { count, cx: count ? sx / count : -1, cy: count ? sy / count : -1, w };
      };

      const expected0 = H.uvToCanvasXY(el, 0.12, 0.15);
      const at0 = findCyanCentroid();

      el.pose = '18 0';
      const at18 = findCyanCentroid();

      // Inspect the back/backShell upper-left and left rim pixels around head radius at pose="18 0"
      const { w, h, data } = H.read2d(el);
      const [rimX, rimY] = H.uvToCanvasXY(el, 0.25, 0.48);
      const rimSamples = [];
      let cyanContam = 0;
      for (let dy = -12; dy <= 12; dy += 3) {
        for (let dx = -6; dx <= 6; dx += 3) {
          const x = rimX + dx, y = rimY + dy;
          const k = (y * w + x) * 4;
          if (data[k + 3] > 200) {
            rimSamples.push([data[k], data[k + 1], data[k + 2], data[k + 3]]);
            if (data[k + 2] > 150 && data[k] < 50) cyanContam++;
          }
        }
      }

      // Property reflection check for backExtra
      const reflectedAttr = el.getAttribute('back-extra');
      el.backExtra = backExtra;
      const reflectedProp = el.backExtra;
      const reflectedAttrSet = el.getAttribute('back-extra');
      el.backExtra = null;
      const reflectedCleared = el.backExtra;

      // Lag spring check: backExtraYaw lags behind head yaw during motion and converges to yaw
      const elLag = H.mountCleanAvatar({ rig: 'test-back-extra', track: 'hover', blink: 'off', width: '120px' });
      elLag.config.backExtra = { lag: 0.15, unlit: true };
      await H.waitLoad(elLag);
      elLag.setGaze(18, 0);
      elLag.step(0.05);
      const lagMid = { yaw: elLag.yaw, backExtraYaw: elLag.backExtraYaw };
      let lagSettled = false;
      for (let i = 0; i < 200; i++) {
        if (elLag.step(1 / 60)) { lagSettled = true; break; }
      }
      const lagEnd = { lagSettled, yaw: elLag.yaw, backExtraYaw: elLag.backExtraYaw };
      elLag.remove();

      BotAvatar.undefine('test-back-extra');
      return { expected0, at0, at18, rimSamples, cyanContam, reflectedAttr, reflectedProp, reflectedAttrSet, reflectedCleared, lagMid, lagEnd };
    })()`);

    assert.ok(res.at0.count > 20, `expected cyan halo pixels at pose="0 0", got ${res.at0.count}`);
    assert.ok(Math.abs(res.at0.cx - res.expected0[0]) <= 2, `halo X at rest (${res.at0.cx}) must match expected (${res.expected0[0]})`);
    assert.ok(Math.abs(res.at0.cy - res.expected0[1]) <= 2, `halo Y at rest (${res.at0.cy}) must match expected (${res.expected0[1]})`);
    // At yaw=+18° and z=-0.20, rear parallax shifts cyan halo strictly LEFTWARD (smaller X) rather than collapsing toward z=0 (which would move rightward)
    assert.ok(res.at18.count > 20, `expected cyan halo pixels at pose="18 0", got ${res.at18.count}`);
    assert.ok(
      res.at18.cx < res.at0.cx - 4,
      `expected rear parallax shift leftward at yaw=18 (at0=${res.at0.cx}, at18=${res.at18.cx})`
    );
    assert.ok(res.rimSamples.length > 5, 'expected opaque pixels on back/backShell rim');
    assert.equal(res.cyanContam, 0, 'back/backShell rim must not be contaminated by backExtra cyan halo');
    assert.ok(
      res.rimSamples.every(([r, g, b]) => r > g && r > b && b < 80),
      `expected pure dark-brown back/backShell rim pixels, saw ${JSON.stringify(res.rimSamples.slice(0, 5))}`
    );
    assert.ok(res.reflectedProp && res.reflectedAttrSet === res.reflectedProp, 'el.backExtra must reflect back-extra attribute');
    assert.equal(res.reflectedCleared, null, 'el.backExtra = null must remove back-extra attribute');
    assert.ok(res.lagMid.yaw > 0.5 && res.lagMid.backExtraYaw < res.lagMid.yaw,
      `expected backExtraYaw (${res.lagMid.backExtraYaw}) to lag behind head yaw (${res.lagMid.yaw})`);
    assert.equal(res.lagEnd.lagSettled, true, 'backExtra lag spring must converge in step(dt)');
    assert.equal(res.lagEnd.backExtraYaw, res.lagEnd.yaw, 'converged backExtraYaw must match yaw');
    assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_frontExtra_veil_translucency_and_crown_mode', async () => {
      const logStart = ctx.logs.length;
      await openStage(ctx);
      const res = await ctx.evaluate(`(async () => {
      const H = window.__testHelpers;
      const S = 256;
      const face = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(240, 200, 160)';
        cx.beginPath();
        cx.arc(S * 0.5, S * 0.5, S * 0.35, 0, Math.PI * 2);
        cx.fill();
      });
      // Exact alpha=128 (~0.502) blue frontExtra covering center and crown/lower ornament regions
      const frontExtra = H.makePng(S, (cx) => {
        const img = cx.createImageData(S, S);
        for (let y = 0; y < S; y++) {
          for (let x = 0; x < S; x++) {
            const v = y / S, u = x / S;
            const inCenter = Math.hypot(u - 0.5, v - 0.5) < 0.16;
            const inCrownTop = Math.abs(u - 0.5) < 0.05 && Math.abs(v - 0.22) < 0.04;
            const inCrownLow = Math.abs(u - 0.5) < 0.05 && Math.abs(v - 0.65) < 0.04;
            if (inCenter || inCrownTop || inCrownLow) {
              const k = (y * S + x) * 4;
              img.data[k] = 0;
              img.data[k + 1] = 80;
              img.data[k + 2] = 240;
              img.data[k + 3] = 128; // ~0.502 alpha (would be discarded if uCutoff=0.5 with opacity<=0.99)
            }
          }
        }
        cx.putImageData(img, 0, 0);
      });

      const makePack = (frontExtraCfg) => ({
        format: 'bot-avatar-pack',
        version: 2,
        rig: {
          head: { x: 0.5, y: 0.5, rx: 0.34, ry: 0.34, depth: 0.30, profile: 0.8 },
          bumps: [],
          outlineFill: 0,
          hairDepth: 0.05,
          backDepth: -0.08,
          frontExtraDepth: 0.14,
          frontExtra: frontExtraCfg,
          locks: {
            root: 0.45, full: 0.60, x: [0.36, 0.64], center: 0.29, rootBlur: 0.04, swing: 0.35, maxSwing: 0.14,
            straighten: [0.7, 0.9, 0], width: [1, 0.6, 0.7], length: 1,
          },
          shade: 0,
          camera: 3.2,
          rest: { yaw: 0, pitch: 0 },
          idle: { yaw: 0, pitch: 0 },
          headYaw: [-18, 18],
          headPitch: [-12, 8],
          gazeYaw: [-40, 40],
          gazePitch: [-28, 28],
          reach: 1.4,
          overflow: 0.12,
        },
        layers: { face, frontExtra, flat: face },
      });

      // Case 1: veil mode, opacity = 1.0 -> ~50% blend
      BotAvatar.define('test-fe-1', makePack({ mode: 'veil', opacity: 1.0, swingScale: 0.65 }));
      const el = H.mountCleanAvatar({ rig: 'test-fe-1', pose: '0 0', width: '200px', blink: 'off' });
      await H.waitLoad(el);

      const sampleCenter = () => {
        const { w, h, data } = H.read2d(el);
        const cx = (w / 2) | 0, cy = (h / 2) | 0;
        const k = (cy * w + cx) * 4;
        return [data[k], data[k + 1], data[k + 2], data[k + 3]];
      };
      const pxOp1 = sampleCenter();

      // Case 2: veil mode, opacity = 0.5 -> ~25% blend (effective alpha ~0.251, well below 0.5)
      const waitReload = new Promise((resolve) => el.addEventListener('load', resolve, { once: true }));
      BotAvatar.define('test-fe-1', makePack({ mode: 'veil', opacity: 0.5, swingScale: 0.65 }));
      await waitReload;
      const pxOp05 = sampleCenter();

      // Case 3: crown mode at pose="18 0" — verify top crown anchors at backDepth (-0.08) while lower ornament floats at frontExtraDepth (+0.14)
      BotAvatar.define('test-fe-crown', makePack({ mode: 'crown', opacity: 1.0, ramp: [0.25, 0.55] }));
      const elCrown = H.mountCleanAvatar({ rig: 'test-fe-crown', pose: '18 0', width: '240px', blink: 'off' });
      await H.waitLoad(elCrown);
      const findBlueCentroidInBand = (vMin, vMax) => {
        const { w, h, data } = H.read2d(elCrown);
        const [, y0] = H.uvToCanvasXY(elCrown, 0.5, vMin);
        const [, y1] = H.uvToCanvasXY(elCrown, 0.5, vMax);
        let sx = 0, count = 0;
        for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
          for (let x = 0; x < w; x++) {
            const k = (y * w + x) * 4;
            if (data[k + 3] > 200 && data[k + 2] > data[k] + 25) {
              sx += x; count++;
            }
          }
        }
        return { count, cx: count ? sx / count : -1 };
      };
      const crownTop = findBlueCentroidInBand(0.16, 0.28);
      const crownLow = findBlueCentroidInBand(0.58, 0.72);

      // Property reflection check for frontExtra
      el.frontExtra = frontExtra;
      const feProp = el.frontExtra;
      const feAttr = el.getAttribute('front-extra');

      BotAvatar.undefine('test-fe-1');
      BotAvatar.undefine('test-fe-crown');
      return { pxOp1, pxOp05, crownTop, crownLow, feProp, feAttr };
    })()`);

    // Opacity 1.0 with alpha=128/255 (~0.502): 0.502*[0,80,240] + 0.498*[240,200,160] = [120, 140, 200]
    assert.ok(Math.abs(res.pxOp1[0] - 120) <= 4 && Math.abs(res.pxOp1[1] - 140) <= 4 && Math.abs(res.pxOp1[2] - 200) <= 4,
      `expected ~[120,140,200] blend at opacity=1.0, got ${JSON.stringify(res.pxOp1)}`);
    // Opacity 0.5 -> effective alpha=0.251: 0.251*[0,80,240] + 0.749*[240,200,160] = [180, 170, 180]
    assert.ok(Math.abs(res.pxOp05[0] - 180) <= 4 && Math.abs(res.pxOp05[1] - 170) <= 4 && Math.abs(res.pxOp05[2] - 180) <= 4,
      `expected ~[180,170,180] blend at opacity=0.5, got ${JSON.stringify(res.pxOp05)}`);
    // Crown mode at yaw=+18°: lower ornament (+0.14 depth) shifts farther RIGHT than top root (backDepth -0.08)
    assert.ok(res.crownTop.count > 10 && res.crownLow.count > 10, `expected crown top and lower pixels, got top=${res.crownTop.count}, low=${res.crownLow.count}`);
    assert.ok(res.crownLow.cx > res.crownTop.cx + 3, `expected crown lower part (${res.crownLow.cx}) to float right of anchored top (${res.crownTop.cx}) at yaw=18`);
    assert.ok(res.feProp && res.feAttr === res.feProp, 'el.frontExtra must reflect front-extra attribute');
    assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_wuwa_eye_catchlight_and_blink_fadeout', async () => {
      const logStart = ctx.logs.length;
      await openStage(ctx);
      const res = await ctx.evaluate(`(async () => {
      const H = window.__testHelpers;
      const S = 256;
      const face = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(250, 235, 220)';
        cx.beginPath();
        cx.arc(S * 0.5, S * 0.5, S * 0.40, 0, Math.PI * 2);
        cx.fill();
      });
      // Solid uniform dark-blue pupils so any catchlight stands out dramatically
      const eyes = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(40, 70, 140)';
        for (const u of [0.38, 0.62]) {
          cx.beginPath();
          cx.ellipse(S * u, S * 0.55, S * 0.06, S * 0.08, 0, 0, Math.PI * 2);
          cx.fill();
        }
      });

      const pack = {
        format: 'bot-avatar-pack',
        version: 2,
        rig: {
          head: { x: 0.5, y: 0.5, rx: 0.36, ry: 0.36, depth: 0.30, profile: 0.8 },
          bumps: [],
          outlineFill: 0,
          shade: 0,
          camera: 3.2,
          rest: { yaw: 0, pitch: 0 },
          idle: { yaw: 0, pitch: 0 },
          headYaw: [-18, 18],
          headPitch: [-12, 8],
          gazeYaw: [-40, 40],
          gazePitch: [-28, 28],
          eyes: {
            mode: 'sprite',
            style: 'wuwa',
            at: [0.38, 0.62, 0.55],
            perDeg: 0.0006,
            x: [-0.02, 0.02],
            y: [-0.02, 0.02],
          },
          reach: 1.4,
          overflow: 0.1,
        },
        layers: { face, eyes, flat: face },
      };

      BotAvatar.define('test-wuwa-eyes', pack);
      const el = H.mountCleanAvatar({ rig: 'test-wuwa-eyes', pose: '0 0', width: '240px', blink: 'off' });
      await H.waitLoad(el);

      const inspectLeftEyeUpperLeft = () => {
        const { w, h, data } = H.read2d(el);
        const [x0, y0] = H.uvToCanvasXY(el, 0.32, 0.47);
        const [x1, y1] = H.uvToCanvasXY(el, 0.38, 0.55);
        let maxLum = 0;
        let brightWhiteCount = 0;
        let blueLineCount = 0;
        for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
          for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
            const k = (y * w + x) * 4;
            const r = data[k], g = data[k + 1], b = data[k + 2];
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            // Distinguish catchlight/pupil from warm skin [250, 235, 220] (skin has r - b >= 25)
            const isNeutralWhite = r > 225 && g > 225 && b > 225 && Math.abs(r - b) < 12;
            if (isNeutralWhite) brightWhiteCount++;
            if (b > r + 20) blueLineCount++;
            if (isNeutralWhite && lum > maxLum) maxLum = lum;
          }
        }
        return { maxLum, brightWhiteCount, blueLineCount };
      };

      const scanEyeBox = (target) => {
        const { w, h, data } = H.read2d(target);
        const [x0, y0] = H.uvToCanvasXY(target, 0.30, 0.45);
        const [x1, y1] = H.uvToCanvasXY(target, 0.46, 0.65);
        let neutralWhiteCount = 0;
        let blueStrokeCount = 0;
        const eyeBox = [];
        for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) {
          for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
            const k = (y * w + x) * 4;
            const r = data[k], g = data[k + 1], b = data[k + 2], a = data[k + 3];
            eyeBox.push(r, g, b, a);
            if (r > 220 && g > 220 && b > 220 && Math.abs(r - b) < 12) neutralWhiteCount++;
            if (b > r + 25 && b > 90) blueStrokeCount++;
          }
        }
        return { neutralWhiteCount, blueStrokeCount, eyeBox, glBuf: H.readGl(target) };
      };

      // 1. Open neutral eyes (uForm === 0) must have bright catchlight in upper-left eye quadrant
      const neutralOpen = inspectLeftEyeUpperLeft();

      // 2. Live eye-style override to 'solid' removes catchlight without reload
      el.eyeStyle = 'solid';
      const solidOpen = inspectLeftEyeUpperLeft();
      el.eyeStyle = null; // back to rig.eyes.style === 'wuwa'
      const restoredOpen = inspectLeftEyeUpperLeft();

      // 3. Closed blink _seek('blink', 0.09) (lid = 0): zero catchlight, pure pupil line, matches 'solid'
      el._seek('blink', 0.09);
      const blinkWuwa = scanEyeBox(el);
      el.eyeStyle = 'solid';
      const blinkSolid = scanEyeBox(el);
      const blinkMaxEyeDiff = H.maxChannelDiff(blinkWuwa.eyeBox, blinkSolid.eyeBox);
      const blinkMaxGlDiff = H.maxChannelDiff(blinkWuwa.glBuf, blinkSolid.glBuf);
      el.eyeStyle = null;

      // 4. Happy (^ ^) expression: zero catchlight, pure pupil arc, matches 'solid'
      const elHappy = H.mountCleanAvatar({ rig: 'test-wuwa-eyes', pose: '0 0', expression: 'happy', width: '240px', blink: 'off' });
      await H.waitLoad(elHappy);
      const happyWuwa = scanEyeBox(elHappy);
      elHappy.eyeStyle = 'solid';
      const happySolid = scanEyeBox(elHappy);
      const happyMaxEyeDiff = H.maxChannelDiff(happyWuwa.eyeBox, happySolid.eyeBox);
      const happyMaxGlDiff = H.maxChannelDiff(happyWuwa.glBuf, happySolid.glBuf);

      BotAvatar.undefine('test-wuwa-eyes');
      return {
        neutralOpen,
        solidOpen,
        restoredOpen,
        blinkWuwa: { neutralWhiteCount: blinkWuwa.neutralWhiteCount, blueStrokeCount: blinkWuwa.blueStrokeCount },
        blinkMaxEyeDiff,
        blinkMaxGlDiff,
        happyWuwa: { neutralWhiteCount: happyWuwa.neutralWhiteCount, blueStrokeCount: happyWuwa.blueStrokeCount },
        happyMaxEyeDiff,
        happyMaxGlDiff,
      };
    })()`);

    assert.ok(res.neutralOpen.brightWhiteCount >= 6 && res.neutralOpen.maxLum > 225,
      `expected bright catchlight in upper-left eye when wuwa open, got ${JSON.stringify(res.neutralOpen)}`);
    assert.equal(res.solidOpen.brightWhiteCount, 0, 'eye-style="solid" override must remove catchlight');
    assert.ok(res.restoredOpen.brightWhiteCount >= 6, 'clearing eye-style must restore wuwa catchlight');

    assert.equal(res.blinkWuwa.neutralWhiteCount, 0, 'catchlight must vanish at closed blink (lid=0)');
    assert.ok(res.blinkWuwa.blueStrokeCount > 15, 'closed blink must still render pure pupil line');
    assert.ok(res.blinkMaxEyeDiff <= 1 && res.blinkMaxGlDiff <= 1,
      `closed blink in wuwa mode must match solid line (maxEyeDiff=${res.blinkMaxEyeDiff}, maxGlDiff=${res.blinkMaxGlDiff})`);

    assert.equal(res.happyWuwa.neutralWhiteCount, 0, 'catchlight must vanish in happy (^ ^) expression');
    assert.ok(res.happyWuwa.blueStrokeCount > 15, 'happy expression must render pure pupil ^ arc');
    assert.ok(res.happyMaxEyeDiff <= 1 && res.happyMaxGlDiff <= 1,
      `happy (^ ^) in wuwa mode must match solid arc (maxEyeDiff=${res.happyMaxEyeDiff}, maxGlDiff=${res.happyMaxGlDiff})`);
    assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_wuwa_eye_premultiplied_alpha_clamp_on_dark_bg', async () => {
      const logStart = ctx.logs.length;
      await openStage(ctx);
      const res = await ctx.evaluate(`(async () => {
      const H = window.__testHelpers;
      const S = 256;
      // Dark face background + semi-transparent edge to stress-test premultiplied RGB <= A bounds
      const face = H.makePng(S, (cx) => {
        const grad = cx.createRadialGradient(S * 0.5, S * 0.5, S * 0.34, S * 0.5, S * 0.5, S * 0.42);
        grad.addColorStop(0, 'rgba(8, 8, 12, 1)');
        grad.addColorStop(1, 'rgba(8, 8, 12, 0)');
        cx.fillStyle = grad;
        cx.fillRect(0, 0, S, S);
      });
      // High-luminance pale amber-gold pupils [245, 220, 140] with smooth antialiased alpha ramp
      const eyes = H.makePng(S, (cx) => {
        for (const u of [0.38, 0.62]) {
          const g = cx.createRadialGradient(S * u, S * 0.55, S * 0.04, S * u, S * 0.55, S * 0.085);
          g.addColorStop(0, 'rgba(245, 220, 140, 1)');
          g.addColorStop(0.75, 'rgba(245, 220, 140, 0.85)');
          g.addColorStop(1, 'rgba(245, 220, 140, 0)');
          cx.fillStyle = g;
          cx.beginPath();
          cx.arc(S * u, S * 0.55, S * 0.085, 0, Math.PI * 2);
          cx.fill();
        }
      });

      const pack = {
        format: 'bot-avatar-pack',
        version: 2,
        rig: {
          head: { x: 0.5, y: 0.5, rx: 0.36, ry: 0.36, depth: 0.30, profile: 0.8 },
          bumps: [],
          outlineFill: 0,
          shade: 0.45,
          camera: 3.2,
          rest: { yaw: 0, pitch: 0 },
          idle: { yaw: 0, pitch: 0 },
          headYaw: [-18, 18],
          headPitch: [-12, 8],
          gazeYaw: [-40, 40],
          gazePitch: [-28, 28],
          eyes: {
            mode: 'sprite',
            style: 'wuwa',
            at: [0.38, 0.62, 0.55],
            perDeg: 0.0006,
            x: [-0.02, 0.02],
            y: [-0.02, 0.02],
          },
          reach: 1.4,
          overflow: 0.1,
        },
        layers: { face, eyes, flat: face },
      };

      BotAvatar.define('test-amber-clamp', pack);
      const el = H.mountCleanAvatar({ rig: 'test-amber-clamp', pose: '0 0', width: '240px', blink: 'off' });
      await H.waitLoad(el);

      const gl = window.__botAvatarGl;
      if (!gl) throw new Error('Expected captured WebGL context');

      const checkGlReadPixels = () => {
        const w = el.querySelector('canvas').width;
        const h = el.querySelector('canvas').height;
        const buf = new Uint8Array(w * h * 4);
        gl.finish();
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        let violations = 0;
        let maxOverflow = 0;
        let sampleViolation = null;
        let nonZeroAlpha = 0;
        for (let i = 0; i < buf.length; i += 4) {
          const r = buf[i], g = buf[i + 1], b = buf[i + 2], a = buf[i + 3];
          if (a > 0) nonZeroAlpha++;
          if (r > a || g > a || b > a) {
            violations++;
            const ov = Math.max(r - a, g - a, b - a);
            if (ov > maxOverflow) {
              maxOverflow = ov;
              sampleViolation = [r, g, b, a];
            }
          }
        }
        return { violations, maxOverflow, sampleViolation, nonZeroAlpha, hash: H.fnv1a(buf) };
      };

      const check0 = checkGlReadPixels();
      el.eyeStyle = 'solid';
      const solidHash = checkGlReadPixels().hash;
      el.eyeStyle = null;

      // Also check turned pose (vShade > 1.0) and half-blink
      el.pose = '15 -8';
      const checkTurned = checkGlReadPixels();
      el._seek('blink', 0.04);
      const checkHalfBlink = checkGlReadPixels();

      BotAvatar.undefine('test-amber-clamp');
      return { check0, solidHash, checkTurned, checkHalfBlink };
    })()`);

    assert.notEqual(res.check0.hash, res.solidHash, 'wuwa amber eyes must actually apply wuwa shader vs solid');
    assert.ok(res.check0.nonZeroAlpha > 1000, 'expected rendered avatar pixels in WebGL buffer');
    assert.equal(res.check0.violations, 0,
      `pose="0 0" premultiplied clamp violated: ${res.check0.violations} pixels (sample=${JSON.stringify(res.check0.sampleViolation)})`);
    assert.equal(res.checkTurned.violations, 0,
      `pose="15 -8" premultiplied clamp violated: ${res.checkTurned.violations} pixels (sample=${JSON.stringify(res.checkTurned.sampleViolation)})`);
    assert.equal(res.checkHalfBlink.violations, 0,
      `half-blink premultiplied clamp violated: ${res.checkHalfBlink.violations} pixels (sample=${JSON.stringify(res.checkHalfBlink.sampleViolation)})`);
    assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });

    await t.test('test_broken_optional_extra_layer_graceful_degradation_and_zero_idle_loop', async () => {
      const logStart = ctx.logs.length;
      await openStage(ctx);
      const res = await ctx.evaluate(`(async () => {
      const H = window.__testHelpers;
      const S = 256;
      const face = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(248, 224, 200)';
        cx.beginPath();
        cx.arc(S * 0.5, S * 0.5, S * 0.34, 0, Math.PI * 2);
        cx.fill();
      });
      const eyes = H.makePng(S, (cx) => {
        cx.fillStyle = 'rgb(50, 90, 210)';
        for (const u of [0.38, 0.62]) {
          cx.beginPath();
          cx.arc(S * u, S * 0.55, S * 0.055, 0, Math.PI * 2);
          cx.fill();
        }
      });

      const pack = {
        format: 'bot-avatar-pack',
        version: 2,
        rig: {
          head: { x: 0.5, y: 0.5, rx: 0.34, ry: 0.34, depth: 0.30, profile: 0.8 },
          bumps: [],
          outlineFill: 0,
          backExtraDepth: -0.14,
          backExtra: { lag: 0.15, unlit: true },
          extraExtent: 0.55,
          shade: 0.3,
          camera: 3.2,
          rest: { yaw: 0, pitch: 0 },
          idle: { yaw: 12, pitch: -9 },
          headYaw: [-18, 18],
          headPitch: [-12, 8],
          gazeYaw: [-40, 40],
          gazePitch: [-28, 28],
          eyes: {
            mode: 'sprite',
            style: 'wuwa',
            at: [0.38, 0.62, 0.55],
            perDeg: 0.0006,
            x: [-0.02, 0.02],
            y: [-0.02, 0.02],
          },
          reach: 1.4,
          overflow: 0.1,
        },
        layers: {
          face,
          eyes,
          backExtra: 'data:image/png;base64,INVALID',
          flat: face,
        },
      };

      BotAvatar.define('test-broken-extra', pack);
      const t0 = performance.now();
      const el = H.mountCleanAvatar({ rig: 'test-broken-extra', track: 'page', blink: 'off', width: '160px' });
      await H.waitLoad(el, 2000);
      const loadMs = performance.now() - t0;

      const hasCanvas = !!el.querySelector('canvas')?.isConnected;
      const hasTex = !!el.tex;
      const hasBackExtraTex = !!el.backExtraTex;
      const bleedVar = el.style.getPropertyValue('--bot-avatar-bleed');

      // Check rendered pixels include skin face and blue eyes
      const { data } = H.read2d(el);
      let skinPx = 0, blueEyePx = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 200) {
          if (data[i] > 230 && data[i + 1] > 200 && data[i + 2] > 180) skinPx++;
          if (data[i + 2] > data[i] + 50 && data[i + 2] > 150) blueEyePx++;
        }
      }

      // Wake all springs (including backExtraYaw lag spring), wait for settle, then verify zero rAF idle loop
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 500, clientY: 100 }));
      await new Promise((r) => setTimeout(r, 150));
      document.documentElement.dispatchEvent(new PointerEvent('pointerleave'));
      await new Promise((r) => setTimeout(r, 1600));
      window.__rafCalls = 0;
      await new Promise((r) => setTimeout(r, 450));
      const idleRafCalls = window.__rafCalls;

      BotAvatar.undefine('test-broken-extra');
      return { loadMs, hasCanvas, hasTex, hasBackExtraTex, bleedVar, skinPx, blueEyePx, idleRafCalls };
    })()`);

    assert.ok(res.loadMs < 2000, `load must complete in <2s, took ${res.loadMs}ms`);
    assert.equal(res.hasCanvas, true, 'must keep WebGL canvas instead of falling back to flat img');
    assert.equal(res.hasTex, true, 'main face texture must load');
    assert.equal(res.hasBackExtraTex, false, 'broken backExtra must degrade to null');
    assert.equal(res.bleedVar, '15.00%', `extraExtent=0.55 + overflow=0.10 must expand --bot-avatar-bleed to 15.00%, got ${res.bleedVar}`);
    assert.ok(res.skinPx > 2000, `expected face pixels rendered, got ${res.skinPx}`);
    assert.ok(res.blueEyePx > 40, `expected blue eye pixels rendered, got ${res.blueEyePx}`);
    assert.equal(res.idleRafCalls, 0, `expected zero idle rAF loop after springs settle, saw ${res.idleRafCalls} calls`);
    assert.deepEqual(ctx.logs.slice(logStart).filter((l) => l.startsWith('[exception]')), []);
    });
  });
});

test('test_vue_and_react_wrapper_prop_forwarding', async () => {
  const vueHtml = await renderToString(
    h(VueBotAvatar, {
      src: 'face.png',
      backExtra: 'be.png',
      frontExtra: 'fe.png',
      eyeStyle: 'wuwa',
    })
  );
  assert.match(vueHtml, /back-extra="be\.png"/, `Vue wrapper must forward backExtra as back-extra, got: ${vueHtml}`);
  assert.match(vueHtml, /front-extra="fe\.png"/, `Vue wrapper must forward frontExtra as front-extra, got: ${vueHtml}`);
  assert.match(vueHtml, /eye-style="wuwa"/, `Vue wrapper must forward eyeStyle as eye-style, got: ${vueHtml}`);

  const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const prevH = internals.H;
  internals.H = {
    useRef: (v) => ({ current: v }),
    useImperativeHandle: () => {},
    useId: () => 'r1',
    useEffect: () => {},
  };
  let reactEl;
  try {
    reactEl = ReactBotAvatar.render(
      {
        src: 'face.png',
        backExtra: 'be.png',
        frontExtra: 'fe.png',
        eyeStyle: 'wuwa',
      },
      null
    );
  } finally {
    internals.H = prevH;
  }
  assert.equal(reactEl.type, 'bot-avatar');
  assert.equal(reactEl.props['back-extra'], 'be.png');
  assert.equal(reactEl.props['front-extra'], 'fe.png');
  assert.equal(reactEl.props['eye-style'], 'wuwa');
});


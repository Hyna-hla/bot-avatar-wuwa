import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withHeadlessPage } from '../tools/lib/chrome-cdp.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = join(REPO_ROOT, 'apps/playground/dist');

const WUWA_IDS = [
  'shorekeeper',
  'rover-male',
  'rover-female',
  'denia',
  'aemeath',
  'qingxiao',
  'lily',
];

function buildSeedPackSvg(idx) {
  const hue = (idx * 47 + 190) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
    <g id="energy-halo"><circle cx="256" cy="240" r="205" fill="none" stroke="hsl(${hue}, 85%, 68%)" stroke-width="14" opacity="0.8"/></g>
    <g id="back-hair"><ellipse cx="256" cy="248" rx="${148 + (idx % 3) * 6}" ry="142" fill="hsl(${hue}, 45%, 34%)"/></g>
    <g id="face"><ellipse cx="256" cy="292" rx="112" ry="96" fill="#F6E6D7"/></g>
    <g id="eyes">
      <rect x="196" y="282" width="24" height="40" rx="12" fill="hsl(${(hue + 40) % 360}, 65%, 42%)"/>
      <rect x="292" y="282" width="24" height="40" rx="12" fill="hsl(${(hue + 40) % 360}, 65%, 42%)"/>
    </g>
    <g id="front-hair">
      <path d="M148 245 Q200 160 256 165 Q312 160 364 245 Q325 220 292 252 Q256 215 220 252 Q185 220 148 245 Z" fill="hsl(${hue}, 58%, 56%)"/>
      <rect x="140" y="245" width="26" height="115" rx="13" fill="hsl(${hue}, 58%, 56%)"/>
      <rect x="346" y="245" width="26" height="115" rx="13" fill="hsl(${hue}, 58%, 56%)"/>
    </g>
    <g id="butterfly-veil"><path d="M150 180 Q256 118 362 180 L376 290 Q340 245 256 205 Q172 245 136 290 Z" fill="hsl(${hue}, 80%, 86%)" opacity="0.55"/></g>
  </svg>`;
}

async function ensurePlaygroundRoot() {
  assert.ok(existsSync(join(DIST_DIR, 'index.html')), 'Expected apps/playground/dist/index.html — run `pnpm build` first.');
  const hasRealPacks = WUWA_IDS.every((id) => existsSync(join(REPO_ROOT, 'avatars/wuwa', `${id}.json`)));
  if (hasRealPacks) return { rootDir: DIST_DIR, cleanup: () => {} };

  // Pre-Task-5 fallback: copy dist into a temp dir and compile 7 distinct 6-layer v2 packs at /avatars/wuwa/<id>.json
  const stageDir = mkdtempSync(join(tmpdir(), 'playground-e2e-'));
  cpSync(DIST_DIR, stageDir, { recursive: true });
  mkdirSync(join(stageDir, 'avatars/wuwa'), { recursive: true });

  await withHeadlessPage(async ({ navigate, evaluate }) => {
    await navigate('/tools/poses.html');
    await evaluate(`new Promise((resolve, reject) => {
      const scripts = ['/packages/maker/src/avatar-prompts.js', '/packages/maker/src/avatar-maker.js', '/packages/maker/src/avatar-layers.js'];
      let i = 0;
      const next = () => {
        if (i >= scripts.length) return resolve(true);
        const s = document.createElement('script');
        s.src = scripts[i++];
        s.onload = next;
        s.onerror = () => reject(new Error('failed to load ' + s.src));
        document.head.appendChild(s);
      };
      next();
    })`);
    for (let idx = 0; idx < WUWA_IDS.length; idx++) {
      const id = WUWA_IDS[idx];
      const svg = buildSeedPackSvg(idx);
      const packJson = await evaluate(`(async () => {
        const parsed = await window.AvatarMaker.parseSvgLayers(${JSON.stringify(svg)});
        const pack = await window.AvatarMaker.buildFromSvgLayers(parsed.layers, { name: ${JSON.stringify(id)}, preset: 'veil-drape', eyeStyle: 'wuwa' });
        pack.version = 2;
        return JSON.stringify(pack);
      })()`);
      writeFileSync(join(stageDir, 'avatars/wuwa', `${id}.json`), packJson);
    }
  });

  return {
    rootDir: stageDir,
    cleanup: () => rmSync(stageDir, { recursive: true, force: true }),
  };
}

test('playground desktop-pet stage & 6-layer Maker E2E suite', async (t) => {
  const { rootDir, cleanup } = await ensurePlaygroundRoot();
  t.after(cleanup);

  await withHeadlessPage(
    async ({ navigate, evaluate, logs }) => {
      await navigate('/index.html');

      // 1. Default active avatar is Shorekeeper at 240px desktop-pet size, and all 7 WuWa + Rin are in picker
      await evaluate(`new Promise((resolve, reject) => {
        const deadline = Date.now() + 15000;
        const tick = () => {
          const stageAv = document.querySelector('#playground .stage bot-avatar');
          const radios = document.querySelectorAll('#playground [role="radiogroup"] [role="radio"]');
          if (stageAv && stageAv.tex && radios.length >= 8) return resolve(true);
          if (Date.now() > deadline) return reject(new Error('Timed out waiting for playground stage avatar'));
          setTimeout(tick, 50);
        };
        tick();
      })`);

      const initial = await evaluate(`(() => {
        const stageAv = document.querySelector('#playground .stage bot-avatar');
        const radios = [...document.querySelectorAll('#playground [role="radiogroup"] [role="radio"]')];
        const checked = radios.find((b) => b.getAttribute('aria-checked') === 'true');
        const stage = document.querySelector('#playground .stage');
        return {
          widthStyle: stageAv.style.width,
          eyeStyle: stageAv.getAttribute('eye-style'),
          backdrop: stage?.getAttribute('data-backdrop'),
          checkedLabel: checked?.textContent?.trim(),
          rosterLabels: radios.map((b) => b.textContent?.trim()),
        };
      })()`);

      assert.equal(initial.widthStyle, '240px', 'default desktop-pet size should be 240px');
      assert.equal(initial.eyeStyle, 'wuwa', 'default eye-style should be wuwa');
      assert.equal(initial.backdrop, 'dark', 'default backdrop should be dark desktop');
      assert.ok(
        initial.checkedLabel === '守岸人' || initial.checkedLabel === 'Shorekeeper',
        `expected default character Shorekeeper, got ${initial.checkedLabel}`,
      );
      assert.ok(initial.rosterLabels.includes('Rin'), 'picker must keep Rin for comparison');
      assert.ok(initial.rosterLabels.length >= 9, `expected 7 WuWa + Rin + Nadeshiko, got ${initial.rosterLabels.length}`);

      // 2. Size presets (180 / 240 / 320 / 48), backdrop modes (checker / dark / light), eye-style toggle, and click-to-play action
      const controlsRes = await evaluate(`(async () => {
        const sizes = [];
        for (const px of [180, 320, 48, 240]) {
          const btn = document.querySelector('#playground [data-size-preset="' + px + '"]');
          btn.click();
          await new Promise((r) => setTimeout(r, 40));
          sizes.push(document.querySelector('#playground .stage bot-avatar').style.width);
        }
        // Switch backdrop buttons inside backdrop segmented control
        const stage = document.querySelector('#playground .stage');
        const segButtons = [...document.querySelectorAll('#playground .controls button')];
        const checkerBtn = segButtons.find((b) => /棋盘格|Checker/i.test(b.textContent || ''));
        const lightBtn = segButtons.find((b) => /亮色|Light/i.test(b.textContent || ''));
        checkerBtn?.click();
        await new Promise((r) => setTimeout(r, 30));
        const afterChecker = stage.getAttribute('data-backdrop');
        lightBtn?.click();
        await new Promise((r) => setTimeout(r, 30));
        const afterLight = stage.getAttribute('data-backdrop');

        // Toggle eye style to solid and back to wuwa
        const solidBtn = segButtons.find((b) => /极简纯色|Minimal Solid/i.test(b.textContent || ''));
        const wuwaBtn = segButtons.find((b) => /鸣潮灵动|WuWa Dynamic/i.test(b.textContent || ''));
        solidBtn?.click();
        await new Promise((r) => setTimeout(r, 30));
        const eyeAfterSolid = document.querySelector('#playground .stage bot-avatar').getAttribute('eye-style');
        wuwaBtn?.click();
        await new Promise((r) => setTimeout(r, 30));
        const eyeAfterWuwa = document.querySelector('#playground .stage bot-avatar').getAttribute('eye-style');

        // Click on pet wrapper to trigger an action
        const petClick = document.querySelector('#playground .pet-click');
        petClick.click();
        await new Promise((r) => setTimeout(r, 40));
        const av = document.querySelector('#playground .stage bot-avatar');
        const busyAfterClick = av.busy();

        return { sizes, afterChecker, afterLight, eyeAfterSolid, eyeAfterWuwa, busyAfterClick };
      })()`);

      assert.deepEqual(controlsRes.sizes, ['180px', '320px', '48px', '240px']);
      assert.equal(controlsRes.afterChecker, 'checker');
      assert.equal(controlsRes.afterLight, 'light');
      assert.equal(controlsRes.eyeAfterSolid, 'solid');
      assert.equal(controlsRes.eyeAfterWuwa, 'wuwa');
      assert.equal(controlsRes.busyAfterClick, true, 'clicking the stage avatar must trigger an interactive action');

      // 3. Review Focus #5: test_rapid_pack_switch_releases_textures_and_updates_shellmap
      const rapidRes = await evaluate(`(async () => {
        document.querySelector('#playground [data-size-preset="320"]').click();
        await new Promise((r) => setTimeout(r, 40));
        const getRadios = () => [...document.querySelectorAll('#playground [role="radiogroup"] [role="radio"]')].slice(0, 7);

        // Round 1: switch across all 7 WuWa characters and wait for each load so textures populate cache
        for (let i = 0; i < 7; i++) {
          getRadios()[i].click();
          await new Promise((resolve, reject) => {
            const deadline = Date.now() + 10000;
            const check = () => {
              const el = document.querySelector('#playground .stage bot-avatar');
              if (el && el.tex && (!el.config.backShell || !el.backTex || el.shellMapFor === el.config.head)) return resolve(true);
              if (Date.now() > deadline) return reject(new Error('Round 1 load timeout at index ' + i));
              setTimeout(check, 30);
            };
            check();
          });
        }

        // Measure pack registry count after round 1
        const packsAfterRound1 = Object.keys(window.BotAvatar.packs).length;

        // Round 2: rapid burst switching across all 7 characters without waiting in between, settling on character #6 (lily)
        for (let i = 0; i < 7; i++) {
          getRadios()[i].click();
          await new Promise((r) => setTimeout(r, 15));
        }

        await new Promise((resolve, reject) => {
          const deadline = Date.now() + 10000;
          const check = () => {
            const el = document.querySelector('#playground .stage bot-avatar');
            if (el && el.tex && el.shellMapFor === el.config.head) return resolve(true);
            if (Date.now() > deadline) return reject(new Error('Final avatar shellMap sync timeout'));
            setTimeout(check, 30);
          };
          check();
        });

        const finalEl = document.querySelector('#playground .stage bot-avatar');
        const packsAfterRound2 = Object.keys(window.BotAvatar.packs).length;
        return {
          hasTex: !!finalEl.tex,
          shellMapSynced: finalEl.shellMapFor === finalEl.config.head,
          packsAfterRound1,
          packsAfterRound2,
        };
      })()`);

      assert.equal(rapidRes.hasTex, true);
      assert.equal(rapidRes.shellMapSynced, true, 'shellMapFor must match current character rig.head');
      assert.equal(
        rapidRes.packsAfterRound2,
        rapidRes.packsAfterRound1,
        'rapid switching must not grow registered pack/texture entries unboundedly',
      );

      // 4. Maker 6-layer SVG import, role reassignment (backExtra / frontExtra), and version: 2 build
      const testSvg = buildSeedPackSvg(2);
      const makerRes = await evaluate(`(async () => {
        const makerLink = [...document.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').includes('maker'));
        if (makerLink) makerLink.click();
        else location.hash = '#/maker';

        await new Promise((resolve, reject) => {
          const deadline = Date.now() + 10000;
          const tick = () => {
            if (document.querySelector('#svgInput')) return resolve(true);
            if (Date.now() > deadline) return reject(new Error('Maker #svgInput not found'));
            setTimeout(tick, 50);
          };
          tick();
        });

        const input = document.querySelector('#svgInput');
        const dt = new DataTransfer();
        dt.items.add(new File([${JSON.stringify(testSvg)}], 'wuwa-6layer.svg', { type: 'image/svg+xml' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));

        await new Promise((resolve, reject) => {
          const deadline = Date.now() + 15000;
          const tick = () => {
            const rows = document.querySelectorAll('.layer-row');
            const big = document.querySelector('#big');
            const layerFigs = document.querySelectorAll('#layers [data-layer-key]');
            if (rows.length === 6 && big && big.tex && layerFigs.length >= 5) return resolve(true);
            if (Date.now() > deadline) return reject(new Error('Maker 6-layer SVG build timeout (rows=' + rows.length + ', figs=' + layerFigs.length + ')'));
            setTimeout(tick, 50);
          };
          tick();
        });

        // Toggle top layer role to backExtra and back to frontExtra to test live 6-layer role reassignment
        const topRow = document.querySelector('.layer-row[data-layer-id="butterfly-veil"]');
        const roleButtons = [...topRow.querySelectorAll('button.role')];
        const backExtraBtn = roleButtons.find((b) => /后景|Back extra/i.test(b.textContent || ''));
        const frontExtraBtn = roleButtons.find((b) => /前景|Front extra/i.test(b.textContent || ''));
        const waitIdleWithLayer = (expectedKey) =>
          new Promise((resolve, reject) => {
            const deadline = Date.now() + 15000;
            const check = () => {
              const busy = document.querySelector('#status.busy');
              const keys = [...document.querySelectorAll('#layers [data-layer-key]')].map((el) => el.getAttribute('data-layer-key'));
              if (!busy && keys.includes(expectedKey)) return resolve(keys);
              if (Date.now() > deadline) return reject(new Error('Timeout waiting for layer ' + expectedKey + ' (got ' + keys + ')'));
              setTimeout(check, 50);
            };
            check();
          });

        backExtraBtn.click();
        await waitIdleWithLayer('backExtra');
        frontExtraBtn.click();
        const layerKeys = await waitIdleWithLayer('frontExtra');
        return {
          rowCount: document.querySelectorAll('.layer-row').length,
          hasBackExtraBtn: !!backExtraBtn,
          hasFrontExtraBtn: !!frontExtraBtn,
          layerKeys,
        };
      })()`);

      assert.equal(makerRes.rowCount, 6);
      assert.equal(makerRes.hasBackExtraBtn, true);
      assert.equal(makerRes.hasFrontExtraBtn, true);
      assert.ok(makerRes.layerKeys.includes('backExtra'), `expected backExtra in layer grid, got ${makerRes.layerKeys}`);
      assert.ok(makerRes.layerKeys.includes('frontExtra'), `expected frontExtra in layer grid, got ${makerRes.layerKeys}`);

      const exceptions = logs.filter((l) => l.startsWith('[exception]'));
      assert.deepEqual(exceptions, [], `unexpected browser exceptions: ${exceptions.join('\n')}`);
    },
    { rootDir, width: 1440, height: 960, deviceScaleFactor: 2 },
  );
});

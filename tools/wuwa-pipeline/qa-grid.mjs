import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withHeadlessPage } from '../lib/chrome-cdp.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function resolvePackInput(packOrPath) {
  if (typeof packOrPath === 'string') {
    const abs = resolve(packOrPath);
    const httpUrl = abs.startsWith(REPO_ROOT + sep)
      ? '/' + relative(REPO_ROOT, abs).split(sep).join('/')
      : null;
    return { pack: JSON.parse(readFileSync(abs, 'utf8')), httpUrl };
  }
  if (packOrPath && typeof packOrPath === 'object') {
    return { pack: packOrPath, httpUrl: null };
  }
  throw new TypeError('runPackQa expected a pack JSON file path string or an in-memory AvatarPack object.');
}

/**
 * Render an AvatarPack across the 3×3 gaze matrix + 4 expression/blink cells + 6 layer thumbnails
 * in headless WebGL, compute deterministic pixel QA metrics, and optionally save the inspection PNG.
 *
 * @param {string | object} packOrPath
 * @param {string} [outPngPath]
 * @returns {Promise<{ ok: boolean, errors: string[], metrics: { hasEyes: boolean, borderClipPx: number, chinDarkBowlRatio: number, restOpaquePx: number } }>}
 */
export async function runPackQa(packOrPath, outPngPath) {
  const { pack, httpUrl } = resolvePackInput(packOrPath);

  let metrics = null;
  let pngBuffer = null;

  await withHeadlessPage(
    async ({ navigate, evaluate, screenshot, setViewport }) => {
      await navigate('/tools/wuwa-pipeline/qa-stage.html');
      if (httpUrl) {
        await evaluate(`fetch(${JSON.stringify(httpUrl)}).then((r) => r.json()).then((p) => window.renderQaSheet(p))`);
      } else {
        await evaluate(`window.renderQaSheet(${JSON.stringify(pack)})`);
      }

      if (outPngPath) {
        const [docW, docH] = await evaluate(
          '[document.documentElement.scrollWidth, document.documentElement.scrollHeight]'
        );
        await setViewport(Math.max(1480, docW), Math.max(1560, docH), 2);
        await evaluate(`new Promise((resolve) => {
          for (const el of document.querySelectorAll('bot-avatar')) {
            el.resize?.();
            el.applyPose?.();
          }
          const blinkEl = document.querySelector('bot-avatar[data-qa-expr="blink"]');
          if (blinkEl && typeof blinkEl._seek === 'function') {
            blinkEl._seek('blink', 0.09);
          }
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        })`);
      }

      metrics = await evaluate(`(async () => {
        const pack = window.__qaPack;
        const gazeAvatars = [...document.querySelectorAll('#qa-gaze-grid bot-avatar')];
        const restEl = document.querySelector('bot-avatar[data-qa-pose="0 0"]');
        const lookUpEl = document.querySelector('bot-avatar[data-qa-pose="0 -12"]');
        const neutralExprEl = document.querySelector('bot-avatar[data-qa-expr="neutral"]') || restEl;

        const readCanvasData = (el) => {
          const c = el?.querySelector('canvas');
          if (!c || !c.width || !c.height) return null;
          const scratch = document.createElement('canvas');
          scratch.width = c.width;
          scratch.height = c.height;
          const cx = scratch.getContext('2d', { willReadFrequently: true });
          cx.drawImage(c, 0, 0);
          return {
            width: c.width,
            height: c.height,
            data: cx.getImageData(0, 0, c.width, c.height).data,
          };
        };

        // 1. hasEyes
        const hasEyes = Boolean(
          pack?.rig?.eyes &&
          pack?.layers?.eyes &&
          neutralExprEl?.eyesTex &&
          neutralExprEl?.eyeGeo
        );

        // 2. restOpaquePx on pose="0 0"
        let restOpaquePx = 0;
        const restImg = readCanvasData(restEl);
        if (restImg) {
          const d = restImg.data;
          for (let i = 3; i < d.length; i += 4) {
            if (d[i] > 200) restOpaquePx++;
          }
        }

        // 3. borderClipPx across all 9 gaze poses (outer 2px border with alpha > 16)
        let borderClipPx = 0;
        for (const el of gazeAvatars) {
          const img = readCanvasData(el);
          if (!img) continue;
          const { width: w, height: h, data: d } = img;
          for (let y = 0; y < h; y++) {
            const isTopOrBot = y < 2 || y >= h - 2;
            if (isTopOrBot) {
              const rowOff = y * w * 4;
              for (let x = 0; x < w; x++) {
                if (d[rowOff + x * 4 + 3] > 16) borderClipPx++;
              }
            } else {
              const rowOff = y * w * 4;
              for (const x of [0, 1, w - 2, w - 1]) {
                if (x >= 0 && x < w && d[rowOff + x * 4 + 3] > 16) borderClipPx++;
              }
            }
          }
        }

        // 4. chinDarkBowlRatio
        // Measure chinV directly from pack.layers.face drawn on a 256×256 2D canvas
        let chinV = 0.80;
        let skinRgb = [245, 225, 210];
        if (pack?.layers?.face) {
          const faceImg = new Image();
          faceImg.crossOrigin = 'anonymous';
          const decoded = await new Promise((res) => {
            faceImg.onload = () => res(true);
            faceImg.onerror = () => res(false);
            faceImg.src = pack.layers.face;
          });
          if (decoded) {
            const N = 256;
            const fcv = document.createElement('canvas');
            fcv.width = fcv.height = N;
            const fcx = fcv.getContext('2d', { willReadFrequently: true });
            fcx.drawImage(faceImg, 0, 0, N, N);
            const fd = fcx.getImageData(0, 0, N, N).data;

            let maxChinY = -1;
            for (let y = 0; y < N; y++) {
              for (let x = 112; x <= 144; x++) {
                if (fd[(y * N + x) * 4 + 3] > 128) {
                  maxChinY = y;
                }
              }
            }
            if (maxChinY >= 0) {
              chinV = (maxChinY + 1) / N;
            }

            let sr = 0, sg = 0, sb = 0, sc = 0;
            for (let y = 104; y <= 168; y++) {
              for (let x = 108; x <= 148; x++) {
                const k = (y * N + x) * 4;
                if (fd[k + 3] > 220) {
                  sr += fd[k];
                  sg += fd[k + 1];
                  sb += fd[k + 2];
                  sc++;
                }
              }
            }
            if (sc > 0) {
              skinRgb = [sr / sc, sg / sc, sb / sc];
            }
          }
        }

        const measureChinRoiRatio = (el, preReadImg = null) => {
          if (!el) return 0;
          const img = preReadImg || readCanvasData(el);
          if (!img) return 0;
          const { width: cw, height: ch, data: d } = img;
          const bleed = parseFloat(el.style.getPropertyValue('--bot-avatar-bleed')) / 100 || 0;
          const zoom = pack?.rig?.zoom || 1;
          const span = 1 + 2 * bleed;

          const u0 = 0.43;
          const u1 = 0.57;
          const v0 = chinV + 0.015;
          const v1 = Math.min(0.98, chinV + 0.13);
          if (v1 <= v0) return 0;

          const toPxX = (u) => ((0.5 + (u - 0.5) * zoom + bleed) / span) * cw;
          const toPxY = (v) => ((0.5 + (v - 0.5) * zoom + bleed) / span) * ch;

          const x0 = Math.max(0, Math.floor(toPxX(u0)));
          const x1 = Math.min(cw - 1, Math.ceil(toPxX(u1)));
          const y0 = Math.max(0, Math.floor(toPxY(v0)));
          const y1 = Math.min(ch - 1, Math.ceil(toPxY(v1)));
          if (x1 < x0 || y1 < y0) return 0;

          let darkPx = 0;
          let totalPx = 0;
          for (let y = y0; y <= y1; y++) {
            const rowOff = y * cw * 4;
            for (let x = x0; x <= x1; x++) {
              totalPx++;
              const k = rowOff + x * 4;
              const a = d[k + 3];
              if (a <= 80) continue;
              const r = d[k], g = d[k + 1], b = d[k + 2];
              const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
              const skinDist = Math.hypot(r - skinRgb[0], g - skinRgb[1], b - skinRgb[2]);
              if (lum < 170 || (a > 128 && lum < 195 && skinDist > 48)) {
                darkPx++;
              }
            }
          }
          return totalPx > 0 ? darkPx / totalPx : 0;
        };

        const lookUpRatio = measureChinRoiRatio(lookUpEl);
        const restRatio = measureChinRoiRatio(restEl, restImg);
        const chinDarkBowlRatio = +Math.max(lookUpRatio, restRatio).toFixed(4);

        return {
          hasEyes,
          borderClipPx,
          chinDarkBowlRatio,
          restOpaquePx,
        };
      })()`);

      if (outPngPath) {
        pngBuffer = await screenshot({ captureBeyondViewport: true });
      }
    },
    { width: 1480, height: 1560, deviceScaleFactor: 2 }
  );

  const errors = [];
  if (!metrics.hasEyes) errors.push('missing_eyes');
  if (metrics.restOpaquePx < 1000) errors.push('empty_render');
  if (metrics.borderClipPx > 0) errors.push('border_clip');
  if (metrics.chinDarkBowlRatio >= 0.02) errors.push('chin_dark_bowl');

  if (outPngPath && pngBuffer) {
    const absOut = resolve(outPngPath);
    mkdirSync(dirname(absOut), { recursive: true });
    writeFileSync(absOut, pngBuffer);
  }

  return {
    ok: errors.length === 0,
    errors,
    metrics,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [packArg, outPngArg] = process.argv.slice(2);
  if (!packArg) {
    console.error('usage: node tools/wuwa-pipeline/qa-grid.mjs <pack.json> [out-qa.png]');
    process.exit(1);
  }
  const report = await runPackQa(packArg, outPngArg);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exit(1);
  }
}

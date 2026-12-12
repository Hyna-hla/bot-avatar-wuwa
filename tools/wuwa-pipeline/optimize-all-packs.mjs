import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withHeadlessPage } from '../lib/chrome-cdp.mjs';
import { compileCharacterPack } from './build-pack.mjs';
import { runPackQa } from './qa-grid.mjs';
import { WUWA_CHARACTER_IDS } from './characters.mjs';

const PIPELINE_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(PIPELINE_DIR, '../..');

function saveDataUrl(outPath, dataUrl) {
  mkdirSync(dirname(outPath), { recursive: true });
  const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  writeFileSync(outPath, Buffer.from(b64, 'base64'));
}

console.log('=== Running surgical 7-character layer refinement ===');

await withHeadlessPage(async ({ navigate, evaluate }) => {
  await navigate('/tools/poses.html?y=0&p=0&s=48');
  await evaluate(`new Promise((resolve, reject) => {
    const scripts = ['/packages/maker/src/avatar-prompts.js', '/packages/maker/src/avatar-maker.js', '/packages/maker/src/avatar-layers.js'];
    let i = 0;
    const next = () => {
      if (i >= scripts.length) return resolve(true);
      const s = document.createElement('script');
      s.src = scripts[i++];
      s.onload = next;
      s.onerror = reject;
      document.head.appendChild(s);
    };
    next();
  })`);

  // Install shared browser-side clean geometry & continuous color-unmixing helpers
  await evaluate(`(() => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode, open, close, blur, label, fillHoles, labPlanes, lab, dE, dominantColor, bbox, canvas, clamp01, smoothstep } = L;

    window.__OPT = {
      async load(url) {
        return L.key(await L.rasterize(url));
      },

      toPng(w, h, getRgba) {
        const n = w * h;
        const img = {
          w,
          h,
          r: new Float32Array(n),
          g: new Float32Array(n),
          b: new Float32Array(n),
          a: new Float32Array(n),
        };
        for (let i = 0; i < n; i++) {
          const [r, g, b, a] = getRgba(i);
          if (a <= 0.002) continue;
          img.r[i] = Math.max(0, Math.min(255, r));
          img.g[i] = Math.max(0, Math.min(255, g));
          img.b[i] = Math.max(0, Math.min(255, b));
          img.a[i] = clamp01(a);
        }
        // Decontaminate outer 3px semi-transparent anti-aliased fringe RGB via EDT so WebP + premultiplied WebGL never show dark jaggies!
        L.edtBleed(img, { rimPx: 3 });
        const c = canvas(w, h);
        const id = new ImageData(w, h);
        for (let i = 0; i < n; i++) {
          const a = img.a[i];
          if (a <= 0.002) continue;
          id.data[i * 4] = Math.round(img.r[i]);
          id.data[i * 4 + 1] = Math.round(img.g[i]);
          id.data[i * 4 + 2] = Math.round(img.b[i]);
          id.data[i * 4 + 3] = Math.round(clamp01(a) * 255);
        }
        c.getContext('2d').putImageData(id, 0, 0);
        return c.toDataURL('image/png');
      },

      // Subpixel anti-aliased coverage ramp for cutout masks (eliminates 1-bit binary cutout staircase steps!)
      softMask(mask, w, h, sigma = 1.0) {
        const b = blur(Float32Array.from(mask), w, h, sigma);
        const out = new Float32Array(w * h);
        for (let i = 0; i < out.length; i++) out[i] = smoothstep(0.16, 0.84, b[i]);
        return out;
      },

      // Remove disconnected tiny pixel islands (< minArea) while preserving smooth alpha edges within 3px of kept components
      cleanIslands(img, minArea = 140, alphaThresh = 0.2) {
        const { w, h } = img, n = w * h;
        const m = mapMask(n, i => img.a[i] >= alphaThresh);
        const { lab: lb, comps } = label(m, w, h);
        const keep = new Set(comps.filter(c => c.area >= minArea).map(c => c.id));
        const keepSoft = dilate(mapMask(n, i => keep.has(lb[i])), w, h, 3);
        for (let i = 0; i < n; i++) if (!keepSoft[i]) img.a[i] = 0;
        return img;
      },

      // Build a 100% spotless vector-smooth #FDF6F0 porcelain mochi face from a raw face mask + flat.png blush/chin cues!
      buildSpotlessFace(F, rawFaceMask, opts = {}) {
        const { w, h } = F, n = w * h;
        const PF = labPlanes(F);

        // Keep only the single main face component, holes filled and morphological jaggies smoothed
        let cleanMask = fillHoles(close(open(rawFaceMask, w, h, 4), w, h, 6), w, h);
        const { lab: lb, comps } = label(cleanMask, w, h);
        const main = comps.reduce((a, b) => (b.area > a.area ? b : a));
        cleanMask = mapMask(n, i => lb[i] === main.id);

        // Measure lower face box (without upper bald scalp) to cap forehead dome cleanly inside hair!
        const fbAll = bbox(cleanMask, w, h);
        const lowerMask = mapMask(n, i => cleanMask[i] && ((i / w) | 0) > fbAll.y0 + 0.35 * fbAll.h);
        const lfb = bbox(lowerMask, w, h);
        const fcx = opts.fcx ?? (lfb.x0 + lfb.x1) / 2;
        const chinY = fbAll.y1;
        // Core cheek half-width (excluding protruding side ears if any)
        const cheekRow = Math.round(chinY - 0.26 * (chinY - fbAll.y0));
        let cx0 = w, cx1 = 0;
        for (let x = 0; x < w; x++) if (cleanMask[cheekRow * w + x]) { if (x < cx0) cx0 = x; if (x > cx1) cx1 = x; }
        const coreRx = cx1 > cx0 ? ((cx1 - cx0) / 2) / 0.93 : lfb.w / 2;

        // Cap upper forehead dome so top of face never exceeds chinY - 1.68 * coreRx (well inside crown hair!)
        const maxForeheadRy = (opts.foreheadAspect ?? 0.84) * coreRx;
        const capCy = chinY - maxForeheadRy;
        const capRx = coreRx * (opts.foreheadWidthScale ?? 1.01);
        for (let i = 0; i < n; i++) {
          if (!cleanMask[i]) continue;
          const x = i % w, y = (i / w) | 0;
          if (y < capCy) {
            const d2 = ((x - fcx) / capRx) ** 2 + ((y - capCy) / (maxForeheadRy * 0.92)) ** 2;
            if (d2 > 1) cleanMask[i] = 0;
          }
        }
        // Also ensure face stays strictly >= 16px inside outer head silhouette in upper half if outerInset provided
        if (opts.outerInset) {
          for (let i = 0; i < n; i++) {
            const y = (i / w) | 0;
            if (y < chinY - 0.38 * (chinY - capCy * 0.5) && !opts.outerInset[i]) cleanMask[i] = 0;
          }
        }

        // Smooth anti-aliased alpha contour via Gaussian blur + linear coverage smoothstep (eliminates all 1px staircase steps!)
        const blurred = blur(Float32Array.from(cleanMask), w, h, 1.6);
        const alpha = new Float32Array(n);
        for (let i = 0; i < n; i++) alpha[i] = smoothstep(0.18, 0.82, blurred[i]);

        // Sample pure porcelain skin from lower-center chin area of F
        const skinDom = dominantColor(F, i => {
          const x = i % w, y = (i / w) | 0;
          return F.a[i] > 0.99 && cleanMask[i] && Math.abs(x - fcx) < coreRx * 0.35 && y > chinY - 0.32 * coreRx && y < chinY - 10 && PF.L[i] > 88;
        });
        const skin = opts.skin || (skinDom ? skinDom.color.map(Math.round) : [253, 245, 239]);
        const skinLab = lab(...skin);

        // Detect symmetric blush centers & size from F's lower cheeks (or clean chibi defaults)
        const blushMask = mapMask(n, i => {
          const x = i % w, y = (i / w) | 0;
          if (!cleanMask[i] || F.a[i] < 0.95) return false;
          if (y < chinY - 0.72 * coreRx || y > chinY - 14) return false;
          const dS = dE(PF, i, skinLab);
          return PF.L[i] > 83 && dS > 4.2 && dS < 26 && F.r[i] > F.g[i] + 12 && F.r[i] > F.b[i] + 10;
        });
        const { comps: bComps } = label(open(blushMask, w, h, 2), w, h);
        const validB = bComps.filter(c => c.area > 120 && c.area < 18000);
        const leftB = validB.filter(c => c.cx < fcx - coreRx * 0.2).sort((a, b) => b.area - a.area)[0];
        const rightB = validB.filter(c => c.cx > fcx + coreRx * 0.2).sort((a, b) => b.area - a.area)[0];

        const blushDx = leftB && rightB ? ((fcx - leftB.cx) + (rightB.cx - fcx)) / 2 : leftB ? (fcx - leftB.cx) : rightB ? (rightB.cx - fcx) : coreRx * 0.56;
        const blushY = leftB && rightB ? (leftB.cy + rightB.cy) / 2 : leftB ? leftB.cy : rightB ? rightB.cy : chinY - 0.34 * coreRx;
        const blushRx = leftB ? Math.max(28, Math.min(54, (leftB.x1 - leftB.x0) / 2)) : coreRx * 0.19;
        const blushRy = leftB ? Math.max(15, Math.min(30, (leftB.y1 - leftB.y0) / 2)) : blushRx * 0.54;
        const blushCol = opts.blushColor || [249, 198, 198];

        // Draw crisp vector-smooth face onto 2D canvas!
        const cv = canvas(w, h);
        const cx = cv.getContext('2d');
        const id = new ImageData(w, h);
        for (let i = 0; i < n; i++) {
          const a = alpha[i];
          if (a <= 0.002) continue;
          id.data[i * 4] = skin[0];
          id.data[i * 4 + 1] = skin[1];
          id.data[i * 4 + 2] = skin[2];
          id.data[i * 4 + 3] = Math.round(a * 255);
        }
        cx.putImageData(id, 0, 0);

        // Composite airbrushed peach-rose blushes + porcelain cheek glint + delicate mochi jaw warmth (clipped inside face alpha via source-atop)
        cx.save();
        cx.globalCompositeOperation = 'source-atop';

        // 1) Whisper-soft warm rose-peach subsurface glow along the bottom mochi jaw contour
        const jawGrad = cx.createLinearGradient(0, chinY - coreRx * 0.42, 0, chinY + 4);
        jawGrad.addColorStop(0, 'rgba(248, 198, 190, 0)');
        jawGrad.addColorStop(1, 'rgba(246, 186, 180, 0.11)');
        cx.fillStyle = jawGrad;
        cx.fillRect(Math.max(0, fcx - coreRx * 1.3), Math.max(0, chinY - coreRx * 0.45), coreRx * 2.6, coreRx * 0.55);

        // 2) Airbrushed elliptical radial peach-rose blushes + crisp anime porcelain cheek highlight dot
        const bRx = blushRx * 1.32;
        const bRy = blushRy * 1.35;
        for (const sgn of [-1, 1]) {
          const bx = fcx + sgn * blushDx;
          cx.save();
          cx.translate(bx, blushY);
          cx.scale(bRx, bRy);
          const rg = cx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
          rg.addColorStop(0, 'rgba(' + blushCol.join(',') + ', 0.80)');
          rg.addColorStop(0.52, 'rgba(' + blushCol.join(',') + ', 0.38)');
          rg.addColorStop(1, 'rgba(' + blushCol.join(',') + ', 0)');
          cx.fillStyle = rg;
          cx.beginPath();
          cx.arc(0, 0, 1, 0, Math.PI * 2);
          cx.fill();
          cx.restore();

          // Tiny tilted porcelain cheek catchlight oval on upper-outer blush
          cx.save();
          cx.translate(bx + sgn * blushRx * 0.28, blushY - blushRy * 0.24);
          cx.rotate(sgn * -0.25);
          cx.fillStyle = 'rgba(255, 255, 255, 0.72)';
          cx.beginPath();
          cx.ellipse(0, 0, Math.max(3.6, blushRx * 0.11), Math.max(2.1, blushRy * 0.11), 0, 0, Math.PI * 2);
          cx.fill();
          cx.restore();
        }

        // 3) Optional two-tone luminous celadon-jade forehead diamond mark (for Qingxiao!)
        if (opts.foreheadDiamond) {
          const { x: dx, y: dy, rx: drx, ry: dry, color } = opts.foreheadDiamond;
          cx.fillStyle = color;
          cx.beginPath();
          cx.moveTo(dx, dy - dry);
          cx.lineTo(dx + drx, dy);
          cx.lineTo(dx, dy + dry);
          cx.lineTo(dx - drx, dy);
          cx.closePath();
          cx.fill();
          // Luminous crystalline inner core
          cx.fillStyle = 'rgba(226, 255, 250, 0.72)';
          cx.beginPath();
          cx.moveTo(dx, dy - dry * 0.56);
          cx.lineTo(dx + drx * 0.52, dy);
          cx.lineTo(dx, dy + dry * 0.56);
          cx.lineTo(dx - drx * 0.52, dy);
          cx.closePath();
          cx.fill();
        }
        cx.restore();

        const outData = cx.getImageData(0, 0, w, h);
        const outImg = L.key(outData);
        return { url: cv.toDataURL('image/png'), img: outImg, cleanMask, skin, skinLab, fcx, chinY, coreRx };
      },
    };
  })()`);

  // =========================================================================
  // 1. QINGXIAO (清宵) — Continuous linear bangs unmixing + unbroken twin horns + seamless vector jade ribbon/hairpin + spotless face
  // =========================================================================
  const qxOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode, open, close, blur, label, fillHoles, labPlanes, lab, dE, dominantColor, canvas, clamp01, smoothstep } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/qingxiao/flat.png');
    const { w, h } = F, n = w * h;
    const PF = labPlanes(F);

    // 1. Fit Qingxiao's exact face contour directly from immutable flat.png (100% idempotent!)
    const skinDom0 = dominantColor(F, i => {
      const x = i % w, y = (i / w) | 0;
      return F.a[i] > 0.99 && x > 430 && x < 590 && y > 680 && y < 790 && PF.L[i] > 88;
    });
    const skin0 = skinDom0.color.map(Math.round);
    const skinLab0 = lab(...skin0);

    const visFace = fillHoles(close(mapMask(n, i => {
      if (F.a[i] < 0.85) return false;
      const x = i % w, y = (i / w) | 0;
      if (x < 280 || x > 744 || y < 395 || y > 815) return false;
      const dS = dE(PF, i, skinLab0);
      const isBlush = y > 645 && PF.L[i] > 82 && F.r[i] > F.g[i] + 10 && dS < 26;
      const isEye = x > 340 && x < 680 && y > 540 && y < 710 && PF.L[i] < 72 && F.b[i] > F.r[i] + 50;
      const isMark = x > 475 && x < 535 && y > 435 && y < 520 && F.g[i] > F.r[i] + 15;
      return dS < 10.5 || isBlush || isEye || isMark;
    }), w, h, 7), w, h);
    const vfb = L.bbox(visFace, w, h);
    const qFcx = (vfb.x0 + vfb.x1) / 2;
    const qChinY = vfb.y1;
    const qFrx = 226, qFry = 242, qFcy = qChinY - qFry;
    const rawFaceMask = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      const inEll = ((x - qFcx) / qFrx) ** 2 + ((y - qFcy) / qFry) ** 2 <= 1;
      if (y > qFcy + 0.22 * qFry) return visFace[i] || (inEll && y <= qChinY - 2 && F.a[i] > 0.7);
      return inEll;
    });

    // Build Qingxiao's back.png as a 100% smooth, symmetric rounded sky-blue inner skull dome
    // (tucked cleanly behind the outer flare spikes so spikes NEVER double-ghost, while passing
    // continuously behind BOTH left & right cloud horn bases so turning ±18° NEVER shows a dark notch under either horn!)
    const isMintCyan0 = (i) => F.a[i] > 0.15 && !rawFaceMask[i] && F.g[i] >= F.b[i] - 15 && F.g[i] > F.r[i] + 13;
    const hornSwirlZone0 = fillHoles(close(mapMask(n, i => isMintCyan0(i) && ((i / w) | 0) < 415), w, h, 5), w, h);
    const hornBlock0 = dilate(hornSwirlZone0, w, h, 4);
    const pureBlueDonor0 = mapMask(n, i => F.a[i] > 0.98 && !rawFaceMask[i] && !hornBlock0[i] && F.b[i] > F.g[i] + 24 && F.b[i] > F.r[i] + 44);
    const { near: nearBlue0 } = edt(pureBlueDonor0, w, h);

    // Smooth symmetric skull dome: top matches F's crown y ≈ 158, sides reach rx=298 down to y=608
    // (tucked cleanly inside the outer spiky tuft tips x=115..210 & x=806..885 so spikes NEVER double-ghost,
    // while passing continuously behind BOTH left & right cloud horn bases and behind her cheeks so backShell
    // wraps her full 3D cranium smoothly with ZERO notches or peanut-waist constriction!)
    const domeMask = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (rawFaceMask[i]) return true;
      if (y > 612) return false;
      const dx = (x - 508) / 298;
      const dy = y < 432 ? (y - 432) / 274 : (y - 432) / 235;
      return dx * dx + dy * dy <= 1.0;
    });
    const B0 = { w, h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
    const domeSoft = blur(Float32Array.from(domeMask), w, h, 2.2);
    for (let i = 0; i < n; i++) {
      const a = smoothstep(0.28, 0.72, domeSoft[i]);
      if (a <= 0.01) continue;
      const x = i % w, y = (i / w) | 0;
      if (rawFaceMask[i] && y > 470) {
        B0.r[i] = 71; B0.g[i] = 120; B0.b[i] = 174; B0.a[i] = a;
      } else if (F.a[i] > 0.92 && !hornBlock0[i] && !rawFaceMask[i] && F.b[i] > F.r[i] + 25) {
        B0.r[i] = F.r[i]; B0.g[i] = F.g[i]; B0.b[i] = F.b[i]; B0.a[i] = a;
      } else {
        const sx = (y < 410 && (x > 545 || x < 285)) ? 395 : x;
        const j = nearBlue0[y * w + sx];
        B0.r[i] = F.r[j]; B0.g[i] = F.g[j]; B0.b[i] = F.b[j]; B0.a[i] = a;
      }
    }
    const backSil = mapMask(n, i => B0.a[i] > 0.5);
    const outerInset = erode(backSil, w, h, 18);

    // Measure exact diamond mark centroid in F (x ∈ [475, 535], y ∈ [435, 520])
    let mx = 0, my = 0, mc = 0;
    for (let y = 435; y <= 520; y++) {
      for (let x = 475; x <= 535; x++) {
        const i = y * w + x;
        if (F.a[i] > 0.95 && F.g[i] > F.r[i] + 16) { mx += x; my += y; mc++; }
      }
    }
    const diamond = mc > 20
      ? { x: mx / mc, y: my / mc, rx: 14.5, ry: 27, color: '#9BDAD5' }
      : { x: 505, y: 477, rx: 14.5, ry: 27, color: '#9BDAD5' };

    const faceRes = OPT.buildSpotlessFace(F, rawFaceMask, {
      outerInset,
      foreheadAspect: 1.18,
      foreheadDiamond: diamond,
      blushColor: [248, 198, 202],
    });
    const { cleanMask: faceMask, skin, skinLab } = faceRes;

    // 2. Unbroken Twin Cloud Horns (frontExtra.png) — 100% of left & right horns including upper-right curly wisp!
    // Mint-cyan horn & ribbon pixels in F have G >= B - 15 && G > R + 14 (unlike sky-blue hair where B > G + 24).
    // Separation between twin horns and outer horizontal ribbon loop:
    // - Left ribbon loop enters behind hair at (x ~ 205, y >= 288) and goes outward-downward (x < 208, y > 286).
    // - Right ribbon loop enters behind hair at (x ~ 792, y >= 280) and goes outward-downward (x > 785, y > 278).
    // Everything above y = 276 (including the entire right horn tip up at y=30..276!) OR over the blue hair crown (B0.a > 0.3 && y < 405) is 100% HORN!
    const isMintCyan = (i) => F.a[i] > 0.15 && !faceMask[i] && F.g[i] >= F.b[i] - 15 && F.g[i] > F.r[i] + 13;
    const inRibbonZone = (i) => {
      // ONLY mint-cyan outer ribbon pixels can be in the ribbon zone — NEVER sky-blue hair tufts or cheek locks!
      if (!isMintCyan(i)) return false;
      const x = i % w, y = (i / w) | 0;
      if (y < 274) return false;
      if (x < 222 || x > 780 || y > 395) return true;
      return false;
    };
    let hornCore = mapMask(n, i => isMintCyan(i) && !inRibbonZone(i));
    // Include inner decorative teal swirl lines enclosed INSIDE the horns!
    const hornFilled = fillHoles(close(hornCore, w, h, 3), w, h);
    const { lab: lbH, comps: compsH } = label(hornFilled, w, h);
    const keepH = new Set(compsH.filter(c => c.area >= 90 && c.y0 < 270).map(c => c.id));
    const hornRegion = dilate(mapMask(n, i => keepH.has(lbH[i]) && !inRibbonZone(i)), w, h, 2);

    // Sample nearest pure blue hair color around horns for continuous unmixing along horn-over-hair border!
    const pureSkyHair = mapMask(n, i => F.a[i] > 0.98 && !faceMask[i] && !isMintCyan(i) && F.b[i] > F.g[i] + 24 && F.b[i] > F.r[i] + 45);
    const { near: nearSky } = edt(pureSkyHair, w, h);
    const pureHorn = erode(mapMask(n, i => hornRegion[i] && F.a[i] > 0.95 && isMintCyan(i)), w, h, 1);
    const { near: nearHorn } = edt(pureHorn, w, h);

    const frontExtraUrl = OPT.toPng(w, h, i => {
      if (!hornRegion[i] || F.a[i] <= 0.02) return [0, 0, 0, 0];
      // Outside hair dome (against transparent background): keep F's exact native RGBA!
      if (B0.a[i] < 0.2) return [F.r[i], F.g[i], F.b[i], F.a[i]];
      // Over blue hair dome: unmix horn against blue hair so anti-aliased edge has zero blue crust!
      if (pureHorn[i]) return [F.r[i], F.g[i], F.b[i], 1];
      const jH = nearHorn[i], jB = nearSky[i];
      const dr = F.r[jH] - F.r[jB], dg = F.g[jH] - F.g[jB], db = F.b[jH] - F.b[jB];
      const len2 = dr * dr + dg * dg + db * db;
      if (len2 < 64) return [F.r[i], F.g[i], F.b[i], F.a[i]];
      const a = clamp01(((F.r[i] - F.r[jB]) * dr + (F.g[i] - F.g[jB]) * dg + (F.b[i] - F.b[jB]) * db) / len2);
      if (a < 0.05) return [0, 0, 0, 0];
      return [F.r[jH], F.g[jH], F.b[jH], a * F.a[i]];
    });

    // 3. Seamless Continuous Vector Celestial Jade Silk Ribbon + Antique Hairpin (backExtra.png) — ZERO seams or rectangular cuts!
    const beCv = canvas(w, h);
    const beCx = beCv.getContext('2d');
    beCx.save();
    // Diagonal antique jade-cyan xianxia hairpin (kanzashi) behind head with carved finial & jade droplet
    beCx.strokeStyle = '#6FC0B8';
    beCx.lineWidth = 11;
    beCx.lineCap = 'round';
    beCx.beginPath();
    beCx.moveTo(114, 505);
    beCx.lineTo(906, 405);
    beCx.stroke();
    beCx.strokeStyle = '#B8EFE8';
    beCx.lineWidth = 3.5;
    beCx.beginPath();
    beCx.moveTo(120, 502);
    beCx.lineTo(900, 403);
    beCx.stroke();
    // Carved jade cloud finial on viewer-right tip & tassel bead on viewer-left
    beCx.fillStyle = '#9CE2DA';
    beCx.beginPath();
    beCx.arc(908, 404, 11, 0, Math.PI * 2);
    beCx.fill();
    beCx.fillStyle = '#8AD8D0';
    beCx.beginPath();
    beCx.ellipse(112, 526, 6.5, 14, 0.1, 0, Math.PI * 2);
    beCx.fill();

    // Single unbroken 3D-perspective celestial silk ribbon loop passing smoothly behind her head
    // Outer edge & inner edge giving a graceful tapered silk-ribbon thickness (thick on sides ~44px, thinner behind crown ~24px)
    const grad = beCx.createLinearGradient(60, 260, 964, 620);
    grad.addColorStop(0, '#96DCD4');
    grad.addColorStop(0.5, '#B2EBE4');
    grad.addColorStop(1, '#92D8D0');
    beCx.fillStyle = grad;
    beCx.beginPath();
    beCx.ellipse(512, 462, 466, 212, 0, 0, Math.PI * 2);
    beCx.ellipse(512, 470, 422, 184, 0, 0, Math.PI * 2, true);
    beCx.fill();
    beCx.restore();
    const backExtraUrl = beCv.toDataURL('image/png');

    // 4. Butter-Smooth Subpixel-Unmixed Front Hair (hair.png) — ZERO staircase teeth!
    const isBlueEye = (i) => faceMask[i] && PF.L[i] < 72 && F.b[i] > F.r[i] + 50 && ((i / w) | 0) > 540;
    const isDiamond = (i) => {
      const x = i % w, y = (i / w) | 0;
      return Math.abs(x - diamond.x) / (diamond.rx + 6) + Math.abs(y - diamond.y) / (diamond.ry + 6) <= 1.15;
    };
    const featureGuard = dilate(mapMask(n, i => isBlueEye(i) || isDiamond(i)), w, h, 4);

    // Keep Qingxiao's ENTIRE front hair (crown parting + center bangs + side flare spikes + lower cheek locks)
    // as ONE SINGLE CONTINUOUS UNBROKEN PIECE in hair.png! Because back.png is now a smooth tucked-in round dome
    // (without duplicate outer spikes or lower locks) and rig.locks.swing is 0.06, nothing ever splits or double-ghosts!
    const hairRaw0 = mapMask(n, i => {
      if (F.a[i] < 0.35 || hornRegion[i] || inRibbonZone(i) || featureGuard[i]) return false;
      const x = i % w, y = (i / w) | 0;
      if (faceMask[i]) {
        if (y > 655 && PF.L[i] > 82) return false;
        if (x > 484 && x < 527 && y > 416 && y < 452) return false;
        return F.b[i] > F.r[i] + 12 && dE(PF, i, skinLab) > 6;
      }
      return F.b[i] > F.r[i] + 16 && !isMintCyan(i);
    });
    const { lab: lbHQ, comps: compsHQ } = label(open(hairRaw0, w, h, 1), w, h);
    const keepHQ = new Set(compsHQ.filter(c => c.area >= 300).map(c => c.id));
    const hairRaw = dilate(mapMask(n, i => keepHQ.has(lbHQ[i])), w, h, 1);
    const pureHairDonor = erode(mapMask(n, i => hairRaw[i] && F.a[i] > 0.98 && dE(PF, i, skinLab) > 28), w, h, 2);
    const { near: nearDonor, d2: d2Donor } = edt(pureHairDonor, w, h);

    // Also fill smooth sky-blue hair under BOTH horn bases inside hair.png so horn bases never show a seam!
    const rootGrow = mapMask(n, i => {
      if (hairRaw[i]) return true;
      if (faceMask[i] || featureGuard[i]) return false;
      return hornRegion[i] && B0.a[i] > 0.65 && d2Donor[i] <= 42 * 42;
    });
    const rootFeather = new Float32Array(n).fill(1);

    const { d2: d2HairRawQ } = edt(hairRaw, w, h);
    const pureVisSkinQ = mapMask(n, i => F.a[i] > 0.98 && faceMask[i] && dE(PF, i, skinLab) < 7 && !featureGuard[i]);
    const { d2: d2SkinQ } = edt(pureVisSkinQ, w, h);

    // Celestial ice-blue anisotropic angel-ring hair sheen for Qingxiao (100% deterministic from immutable F!)
    const sheenQx = (r, g, b, x, y) => {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum < 0.42) return [r, g, b]; // keep dark parting & cel lines crisp
      const yArc = 316 + 0.0011 * (x - 508) * (x - 508);
      const band = Math.exp(-0.5 * ((y - yArc) / 21) ** 2) * (1 - smoothstep(185, 275, Math.abs(x - 508)));
      const wave = 0.62 + 0.38 * Math.cos((x - 508) * 0.065);
      const k = band * wave * 0.42;
      if (k <= 0.005) return [r, g, b];
      return [r * (1 - k) + 216 * k, g * (1 - k) + 240 * k, b * (1 - k) + 255 * k];
    };

    const hairUrl = OPT.toPng(w, h, i => {
      if (featureGuard[i]) return [0, 0, 0, 0];
      const x = i % w, y = (i / w) | 0;
      if (faceMask[i]) {
        if (y > 655 && PF.L[i] > 82) return [0, 0, 0, 0];
        if (d2HairRawQ[i] > 3 * 3 || d2Donor[i] > 18 * 18 || F.a[i] < 0.1) return [0, 0, 0, 0];
        // Deep inside solid hair (> 3.5px away from visible skin): keep 100% opaque original hair RGB + cel shading!
        if (!pureVisSkinQ[i] && d2SkinQ[i] > 14 && dE(PF, i, skinLab) > 14) {
          if (hornRegion[i] || inRibbonZone(i)) {
            const j = nearDonor[i];
            const [sr, sg, sb] = sheenQx(F.r[j], F.g[j], F.b[j], x, y);
            return [sr, sg, sb, 1];
          }
          const [sr, sg, sb] = sheenQx(F.r[i], F.g[i], F.b[i], x, y);
          return [sr, sg, sb, F.a[i]];
        }
        // Only within the 3.5px anti-aliased skin border: exact continuous linear unmixing!
        const j = nearDonor[i];
        const cr = F.r[j], cg = F.g[j], cb = F.b[j];
        const dr = cr - skin[0], dg = cg - skin[1], db = cb - skin[2];
        const len2 = dr * dr + dg * dg + db * db;
        if (len2 < 100) return [0, 0, 0, 0];
        const a = clamp01(((F.r[i] - skin[0]) * dr + (F.g[i] - skin[1]) * dg + (F.b[i] - skin[2]) * db) / len2);
        if (a < 0.08) return [0, 0, 0, 0];
        const [sr, sg, sb] = sheenQx(cr, cg, cb, x, y);
        return [sr, sg, sb, a * F.a[i]];
      }
      // Outside face: hanging cheek locks + upper root blend (inpainting clean blue hair under horn bases!)
      if (!rootGrow[i]) return [0, 0, 0, 0];
      if (hornRegion[i] || inRibbonZone(i)) {
        const j = nearDonor[i];
        const [sr, sg, sb] = sheenQx(F.r[j], F.g[j], F.b[j], x, y);
        return [sr, sg, sb, B0.a[i] * clamp01(rootFeather[i] * 2 - 0.5)];
      }
      const [sr, sg, sb] = sheenQx(F.r[i], F.g[i], F.b[i], x, y);
      return [sr, sg, sb, F.a[i] * clamp01(rootFeather[i] * 2 - 0.5)];
    });

    // 5. Clean back.png: keep the smooth upper dome down to y = 595 (covering temples & cheeks behind tufts),
    // and remove lower hanging shoulder-lock pixels below y = 595 outside face cavity so locks never double-ghost!
    const cavNear = dilate(rawFaceMask, w, h, 6);
    const backMask = mapMask(n, i => {
      if (B0.a[i] <= 0.05) return false;
      const y = (i / w) | 0;
      if (!cavNear[i] && y > 595) return false;
      return true;
    });
    const backSoft = blur(Float32Array.from(backMask), w, h, 2.2);
    const backUrl = OPT.toPng(w, h, i => {
      const a = B0.a[i] * smoothstep(0.25, 0.75, backSoft[i]);
      if (a <= 0.01) return [0, 0, 0, 0];
      return [B0.r[i], B0.g[i], B0.b[i], a];
    });

    window.__qxOut = { faceUrl: faceRes.url, frontExtraUrl, backExtraUrl, hairUrl, backUrl };
    return true;
  })()`);

  for (const [k, f] of [['faceUrl', 'face.png'], ['frontExtraUrl', 'frontExtra.png'], ['backExtraUrl', 'backExtra.png'], ['hairUrl', 'hair.png'], ['backUrl', 'back.png']]) {
    saveDataUrl(join(REPO_ROOT, 'tools/wuwa-pipeline/work/qingxiao', f), await evaluate(`window.__qxOut.${k}`));
  }
  console.log('[1/7] Qingxiao rebuilt cleanly');

  // =========================================================================
  // 2. LILY (莉莉) — Solid unbroken bangs + zero cheek crescent + spotless blushes + opaque white lilies over sheer black lace veil
  // =========================================================================
  const lyOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode, open, close, blur, label, fillHoles, labPlanes, lab, dE, dominantColor, bbox, canvas, clamp01, smoothstep } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/lily/flat.png');
    const { w, h } = F, n = w * h;
    const PF = labPlanes(F);

    // 1. Fit Lily's exact lower face contour & build spotless #FDF6F0 mochi face + smooth blushes!
    const skinDom = dominantColor(F, i => {
      const x = i % w, y = (i / w) | 0;
      return F.a[i] > 0.99 && x > 430 && x < 590 && y > 620 && y < 735 && PF.L[i] > 88;
    });
    const skin = skinDom.color.map(Math.round);
    const skinLab = lab(...skin);

    const visFace = fillHoles(close(mapMask(n, i => {
      if (F.a[i] < 0.85) return false;
      const x = i % w, y = (i / w) | 0;
      if (x < 285 || x > 740 || y < 450 || y > 768) return false;
      const dS = dE(PF, i, skinLab);
      const isBlush = y > 595 && PF.L[i] > 82 && F.r[i] > F.g[i] + 12 && dS < 26;
      const isEye = x > 350 && x < 670 && y > 495 && y < 645 && PF.L[i] < 65 && F.b[i] > F.g[i] + 20;
      return dS < 10.5 || isBlush || isEye;
    }), w, h, 7), w, h);
    const vfb = bbox(visFace, w, h);
    const fcx = (vfb.x0 + vfb.x1) / 2;
    const chinY = vfb.y1;
    const frx = 212, fry = 202, fcy = chinY - fry;
    const rawFaceMask = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      const inEll = ((x - fcx) / frx) ** 2 + ((y - fcy) / fry) ** 2 <= 1;
      if (y > fcy + 0.18 * fry) return visFace[i] || (inEll && y <= chinY - 2 && F.a[i] > 0.7);
      return inEll;
    });
    const faceRes = OPT.buildSpotlessFace(F, rawFaceMask, { skin, fcx, foreheadAspect: 0.95, blushColor: [250, 198, 198] });
    const { cleanMask: faceMask } = faceRes;

    // 2. Isolate ONLY the outer neutral charcoal-black lace veil hood (NEVER thin dark-purple hair outlines inside bangs or beside cheeks!)
    // Neutral charcoal has low chroma (max-min < 24) and thick hood body survives open(6)!
    const isNeutralDark = (i) => {
      if (F.a[i] < 0.25) return false;
      const mx = Math.max(F.r[i], F.g[i], F.b[i]), mn = Math.min(F.r[i], F.g[i], F.b[i]);
      return PF.L[i] < 45 && (mx - mn) < 25;
    };
    const veilThick = open(mapMask(n, isNeutralDark), w, h, 6);
    const { lab: lbV, comps: compsV } = label(veilThick, w, h);
    const keepV = new Set(compsV.filter(c => c.area > 1500).map(c => c.id));
    const veilGrowZone = dilate(mapMask(n, i => keepV.has(lbV[i])), w, h, 8);
    const veilMask = close(mapMask(n, i => veilGrowZone[i] && isNeutralDark(i)), w, h, 2);

    // 3. Isolate the white & pale-yellow lily flower wreath in upper crown (never bangs highlight specks below y = 460 in center!)
    const flowerRaw = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (F.a[i] < 0.4 || faceMask[i]) return false;
      if (!(y <= 445 || (x < 355 && y <= 525))) return false;
      return PF.L[i] > 70 && F.g[i] >= F.b[i] - 10;
    });
    const { lab: lbFl, comps: compsFl } = label(close(flowerRaw, w, h, 3), w, h);
    const keepFl = new Set(compsFl.filter(c => c.area > 300).map(c => c.id));
    const flowerMask = dilate(fillHoles(mapMask(n, i => keepFl.has(lbFl[i])), w, h), w, h, 2);

    // frontExtra.png: 100% opaque (alpha = 1.0) on white lily blossoms, soft sheer (alpha = 0.85) ONLY on black lace veil, with anti-aliased cutout borders!
    const flowerSoft = OPT.softMask(flowerMask, w, h, 0.95);
    const veilSoft = OPT.softMask(veilMask, w, h, 0.95);
    const frontExtraUrl = OPT.toPng(w, h, i => {
      const af = flowerSoft[i];
      const av = veilSoft[i] * 0.85;
      const a = Math.max(af, av) * F.a[i];
      if (a <= 0.005) return [0, 0, 0, 0];
      return [F.r[i], F.g[i], F.b[i], a];
    });

    // 4. Solid unbroken lavender-to-rose-pink hair.png (keep ONLY the main lower bangs+curls component below flower wreath, zero detached upper islands!)
    const isVioletEye = (i) => faceMask[i] && PF.L[i] < 66 && F.b[i] > F.g[i] + 20 && ((i / w) | 0) > 490;
    const eyeGuard = dilate(mapMask(n, isVioletEye), w, h, 5);

    const hairRegion0 = mapMask(n, i => {
      const y = (i / w) | 0;
      if (F.a[i] < 0.25 || veilMask[i] || flowerMask[i] || eyeGuard[i] || y < 275) return false;
      if (faceMask[i]) {
        if (y > 595 && PF.L[i] > 82 && F.r[i] > F.g[i] + 10 && dE(PF, i, skinLab) < 26) return false;
        return dE(PF, i, skinLab) > 6;
      }
      return true;
    });
    const { lab: lbHR, comps: compsHR } = label(hairRegion0, w, h);
    const mainHR = compsHR.reduce((a, b) => b.area > a.area ? b : a);
    const hairRegion = fillHoles(mapMask(n, i => lbHR[i] === mainHR.id), w, h);
    const pureHairDonor = erode(mapMask(n, i => hairRegion[i] && F.a[i] > 0.98 && dE(PF, i, skinLab) > 22), w, h, 2);
    const { near: nearDonor, d2: d2Donor } = edt(pureHairDonor, w, h);
    // Inpaint lavender hair smoothly underneath the lily flower wreath where flowers overlap hair (not outside head)
    const hairCushion = dilate(hairRegion, w, h, 26);
    const headInner = erode(mapMask(n, i => F.a[i] > 0.5), w, h, 14);

    // Exclude tiny (< 1200px) pale enclosed highlight specks inside bangs from pureVisSkinL so center V-bang never gets pinhole gaps!
    const pureVisSkinL0 = mapMask(n, i => F.a[i] > 0.98 && faceMask[i] && dE(PF, i, skinLab) < 7 && !eyeGuard[i]);
    const { lab: lbSkL, comps: compsSkL } = label(pureVisSkinL0, w, h);
    const keepSkL = new Set(compsSkL.filter(c => c.area >= 1200).map(c => c.id));
    const pureVisSkinL = mapMask(n, i => keepSkL.has(lbSkL[i]));
    const { d2: d2SkinL } = edt(pureVisSkinL, w, h);

    // Official Lily hair luster & lavender-to-sakura-rose tip ombré (100% deterministic from immutable F!)
    const gradeLilyHair = (r, g, b, x, y) => {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum < 0.44) return [r, g, b];
      let nr = r, ng = g, nb = b;
      // 1) Silky periwinkle-white angel-ring crown highlight arc below lily flower wreath
      const yArc = 372 + 0.0012 * (x - 512) * (x - 512);
      const sheen = Math.exp(-0.5 * ((y - yArc) / 20) ** 2) * (1 - smoothstep(140, 230, Math.abs(x - 512))) * (0.65 + 0.35 * Math.cos((x - 512) * 0.07)) * 0.38;
      if (sheen > 0.005) {
        nr = nr * (1 - sheen) + 245 * sheen;
        ng = ng * (1 - sheen) + 238 * sheen;
        nb = nb * (1 - sheen) + 255 * sheen;
      }
      // 2) Signature warm sakura-rose blush on lower bang tips (y ∈ [490, 595]) & hanging curl tips (y > 675)!
      const bangRose = (1 - smoothstep(95, 175, Math.abs(x - 510))) * smoothstep(475, 560, y) * (1 - smoothstep(585, 620, y)) * 0.44;
      const curlRose = smoothstep(665, 835, y) * 0.50;
      const roseW = Math.max(bangRose, curlRose) * smoothstep(0.45, 0.68, lum);
      if (roseW > 0.005) {
        nr = nr * (1 - roseW) + 248 * roseW;
        ng = ng * (1 - roseW) + 174 * roseW;
        nb = nb * (1 - roseW) + 214 * roseW;
      }
      return [nr, ng, nb];
    };

    const hairUrl = OPT.toPng(w, h, i => {
      if (eyeGuard[i]) return [0, 0, 0, 0];
      const x = i % w, y = (i / w) | 0;
      if (faceMask[i]) {
        if (y > 595 && PF.L[i] > 82 && F.r[i] > F.g[i] + 10 && dE(PF, i, skinLab) < 26) return [0, 0, 0, 0];
        if (d2Donor[i] > 18 * 18 || F.a[i] < 0.1) return [0, 0, 0, 0];
        if (!pureVisSkinL[i] && d2SkinL[i] > 14 && (dE(PF, i, skinLab) > 14 || hairRegion[i])) {
          if (flowerMask[i] || veilMask[i] || dE(PF, i, skinLab) <= 14) {
            const j = nearDonor[i];
            const [gr, gg, gb] = gradeLilyHair(F.r[j], F.g[j], F.b[j], x, y);
            return [gr, gg, gb, 1];
          }
          const [gr, gg, gb] = gradeLilyHair(F.r[i], F.g[i], F.b[i], x, y);
          return [gr, gg, gb, F.a[i]];
        }
        const j = nearDonor[i];
        const cr = F.r[j], cg = F.g[j], cb = F.b[j];
        const dr = cr - skin[0], dg = cg - skin[1], db = cb - skin[2];
        const len2 = dr * dr + dg * dg + db * db;
        if (len2 < 80) return [0, 0, 0, 0];
        const a = clamp01(((F.r[i] - skin[0]) * dr + (F.g[i] - skin[1]) * dg + (F.b[i] - skin[2]) * db) / len2);
        if (a < 0.08) return [0, 0, 0, 0];
        const [gr, gg, gb] = gradeLilyHair(cr, cg, cb, x, y);
        return [gr, gg, gb, a * F.a[i]];
      }
      if (hairRegion[i]) {
        const [gr, gg, gb] = gradeLilyHair(F.r[i], F.g[i], F.b[i], x, y);
        return [gr, gg, gb, F.a[i]];
      }
      if (flowerMask[i] && hairCushion[i] && headInner[i]) {
        const j = nearDonor[i];
        const [gr, gg, gb] = gradeLilyHair(F.r[j], F.g[j], F.b[j], x, y);
        return [gr, gg, gb, 1];
      }
      return [0, 0, 0, 0];
    });

    // 5. Shaded 3D lavender-to-rose back.png reaching up under the top black lace veil
    const veilInner = erode(mapMask(n, i => F.a[i] > 0.5), w, h, 14);
    const backMask = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (y > chinY - 12 && x > 345 && x < 679 && !faceMask[i]) return false;
      if (faceMask[i]) return true;
      return veilInner[i] && y >= 175 && y < 650 && x >= 215 && x <= 810;
    });
    const backSoft = blur(Float32Array.from(backMask), w, h, 2.0);
    const backUrl = OPT.toPng(w, h, i => {
      const a = smoothstep(0.25, 0.75, backSoft[i]);
      if (a <= 0.01) return [0, 0, 0, 0];
      const y = (i / w) | 0;
      if (faceMask[i] && y > 480) return [138, 115, 178, a];
      const t = smoothstep(220, 640, y);
      return [208 + 20 * t, 190 - 16 * t, 244 - 22 * t, a];
    });

    window.__lyOut = { faceUrl: faceRes.url, frontExtraUrl, hairUrl, backUrl };
    return true;
  })()`);

  for (const [k, f] of [['faceUrl', 'face.png'], ['frontExtraUrl', 'frontExtra.png'], ['hairUrl', 'hair.png'], ['backUrl', 'back.png']]) {
    saveDataUrl(join(REPO_ROOT, 'tools/wuwa-pipeline/work/lily', f), await evaluate(`window.__lyOut.${k}`));
  }
  console.log('[2/7] Lily rebuilt cleanly');

  // =========================================================================
  // 3. DENIA (达妮娅) — Spotless face + continuous hair cushion under headband & gem clip + island-cleaned hair/frontExtra
  // =========================================================================
  const dnOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode, open, close, blur, label, fillHoles, labPlanes, lab, dE, canvas, clamp01, smoothstep } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/denia/flat.png');
    const B = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/denia/back.png'), 200);
    const FC0 = await OPT.load('/tools/wuwa-pipeline/work/denia/face.png');
    const H0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/denia/hair.png'), 200);
    const { w, h } = F, n = w * h;
    const PF = labPlanes(F);

    const outerInset = erode(mapMask(n, i => B.a[i] > 0.5), w, h, 20);
    const faceRes = OPT.buildSpotlessFace(F, mapMask(n, i => FC0.a[i] > 0.5), {
      outerInset,
      blushColor: [250, 198, 196],
    });
    const { cleanMask: faceMask, skin, skinLab } = faceRes;

    // Cleanly extract Denia's 3 headwear accessories from F:
    // 1. Dark brown star-chain headband (y ∈ [200, 360], x ∈ [320, 680], dark warm brown PF.L < 46)
    // 2. Blue-gold oval gem clip (x ∈ [680, 775], y ∈ [345, 480], non-pink: either blue B > R + 15 or gold G > B + 20 or dark rim)
    // 3. White-silver double wing-ribbon + black bow + hanging white ribbon tail (x > 665, either neutral white/grey R>200,G>205,B>215 with R-B < 10, OR dark bow PF.L < 45)
    const isPinkHair = (i) => F.r[i] > 210 && F.r[i] - F.g[i] > 24 && F.r[i] - F.b[i] > 8;
    const isCobaltUnderHair = (i) => ((i / w) | 0) > 560 && F.b[i] > F.r[i] + 50;

    const headbandMask = close(open(mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      return F.a[i] > 0.5 && x > 325 && x < 675 && y > 205 && y < 355 && PF.L[i] < 50;
    }), w, h, 2), w, h, 2);

    const gemRaw = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (F.a[i] < 0.5 || x < 682 || x > 776 || y < 345 || y > 478) return false;
      return !isPinkHair(i);
    });
    const { lab: lbG, comps: compsG } = label(close(gemRaw, w, h, 2), w, h);
    const keepG = new Set(compsG.filter(c => c.area > 150).map(c => c.id));
    const gemMask = dilate(fillHoles(mapMask(n, i => keepG.has(lbG[i])), w, h), w, h, 1);

    const wingBowRaw = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (F.a[i] < 0.4 || faceMask[i] || gemMask[i] || x < 668 || isCobaltUnderHair(i)) return false;
      const isDarkBow = y > 230 && y < 420 && PF.L[i] < 48;
      const isWhiteWing = PF.L[i] > 70 && Math.abs(F.r[i] - F.b[i]) < 20 && (F.r[i] - F.g[i]) < 14;
      return isDarkBow || isWhiteWing;
    });
    const { lab: lbW, comps: compsW } = label(close(wingBowRaw, w, h, 2), w, h);
    const keepW = new Set(compsW.filter(c => c.area > 220).map(c => c.id));
    const wingBowMask = dilate(fillHoles(mapMask(n, i => keepW.has(lbW[i])), w, h), w, h, 1);

    const feMask = mapMask(n, i => headbandMask[i] || gemMask[i] || wingBowMask[i]);
    const feSoftD = OPT.softMask(feMask, w, h, 0.9);
    const frontExtraUrl = OPT.toPng(w, h, i => feSoftD[i] > 0.005 ? [F.r[i], F.g[i], F.b[i], F.a[i] * feSoftD[i]] : [0, 0, 0, 0]);

    // Inpaint continuous pastel sakura-pink hair cushion underneath headband & gem clip in BOTH back.png and hair.png,
    // and unmix hair.png cleanly over face skin so zero dark crust or floating strand remains!
    const purePinkB = mapMask(n, i => B.a[i] > 0.98 && !feMask[i] && isPinkHair(i));
    const { near: nearPinkB } = edt(purePinkB, w, h);
    const purePinkH = erode(mapMask(n, i => H0.a[i] > 0.98 && !feMask[i] && isPinkHair(i)), w, h, 2);
    const { near: nearPinkH } = edt(purePinkH, w, h);

    const hbCushion = dilate(headbandMask, w, h, 10);
    const gemCushion = dilate(gemMask, w, h, 10);
    const h0Dil = dilate(mapMask(n, k => H0.a[k] > 0.5), w, h, 8);

    const backUrl = OPT.toPng(w, h, i => {
      if (hbCushion[i] && B.a[i] > 0.2) {
        const j = nearPinkB[i];
        return [B.r[j], B.g[j], B.b[j], Math.max(B.a[i], 0.98)];
      }
      if (B.a[i] <= 0.01) return [0, 0, 0, 0];
      return [B.r[i], B.g[i], B.b[i], B.a[i]];
    });

    // Idempotent sakura angel-ring hair sheen for Denia (derived directly from immutable F!)
    const purePinkF_dn = erode(mapMask(n, i => F.a[i] > 0.98 && !faceMask[i] && !feMask[i] && isPinkHair(i)), w, h, 2);
    const { near: nearPinkF_dn } = edt(purePinkF_dn, w, h);
    const sheenDenia = (r, g, b, x, y) => {
      if (!(r > 205 && r - g > 20)) return [r, g, b];
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum < 0.52) return [r, g, b];
      const yArc = 382 + 0.0012 * (x - 492) * (x - 492);
      const band = Math.exp(-0.5 * ((y - yArc) / 18) ** 2) * (1 - smoothstep(135, 215, Math.abs(x - 492)));
      const wave = 0.65 + 0.35 * Math.cos((x - 492) * 0.075);
      const k = band * wave * 0.42;
      if (k <= 0.005) return [r, g, b];
      return [r * (1 - k) + 255 * k, g * (1 - k) + 240 * k, b * (1 - k) + 246 * k];
    };

    const hairUrl = OPT.toPng(w, h, i => {
      const x = i % w, y = (i / w) | 0;
      if (wingBowMask[i] && !H0.a[i]) return [0, 0, 0, 0];
      if ((gemCushion[i] || hbCushion[i]) && h0Dil[i]) {
        const j = nearPinkF_dn[i];
        const [sr, sg, sb] = sheenDenia(F.r[j], F.g[j], F.b[j], x, y);
        return [sr, sg, sb, Math.max(H0.a[i], headbandMask[i] || gemMask[i] ? 1 : H0.a[i])];
      }
      if (H0.a[i] <= 0.01) return [0, 0, 0, 0];
      const useF = F.a[i] > 0.9 && !feMask[i] && (!faceMask[i] || H0.a[i] > 0.86);
      const base = useF ? [F.r[i], F.g[i], F.b[i]] : [F.r[nearPinkF_dn[i]], F.g[nearPinkF_dn[i]], F.b[nearPinkF_dn[i]]];
      const [sr, sg, sb] = sheenDenia(base[0], base[1], base[2], x, y);
      return [sr, sg, sb, H0.a[i]];
    });

    window.__dnOut = { faceUrl: faceRes.url, frontExtraUrl, backUrl, hairUrl };
    return true;
  })()`);

  for (const [k, f] of [['faceUrl', 'face.png'], ['frontExtraUrl', 'frontExtra.png'], ['backUrl', 'back.png'], ['hairUrl', 'hair.png']]) {
    saveDataUrl(join(REPO_ROOT, 'tools/wuwa-pipeline/work/denia', f), await evaluate(`window.__dnOut.${k}`));
  }
  console.log('[3/7] Denia rebuilt cleanly');

  // =========================================================================
  // 4. SHOREKEEPER (守岸人) — Spotless face + opaque white left hood / sheer starry right veil + dark-shaded inset back under veil + extended bangs root
  // =========================================================================
  const skOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode, open, close, blur, label, fillHoles, labPlanes, lab, dE, canvas, clamp01, smoothstep } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/shorekeeper/flat.png');
    const B0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/shorekeeper/back.png'), 200);
    const FC0 = await OPT.load('/tools/wuwa-pipeline/work/shorekeeper/face.png');
    const H0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/shorekeeper/hair.png'), 160);
    const BE0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/shorekeeper/backExtra.png'), 160);
    const FE0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/shorekeeper/frontExtra.png'), 160);
    const { w, h } = F, n = w * h;
    const PFE = labPlanes(FE0);

    const outerInset = erode(mapMask(n, i => B0.a[i] > 0.5 || FE0.a[i] > 0.5), w, h, 24);
    const faceRes = OPT.buildSpotlessFace(F, mapMask(n, i => FC0.a[i] > 0.5), {
      outerInset,
      blushColor: [249, 198, 198],
    });
    const { cleanMask: faceMask } = faceRes;

    // 1. frontExtra.png: Keep left white hood, silver trim, and white butterfly pins 100% opaque (alpha = 1.0),
    // and make the upper starry-blue hood cap (y < 470) truly ~98% opaque while smoothly ramping the hanging lower side drapes (y = 470..820) to 78% sheer starry translucency!
    const feInner = erode(mapMask(n, i => FE0.a[i] > 0.15), w, h, 2);
    const frontExtraUrl = OPT.toPng(w, h, i => {
      if (FE0.a[i] <= 0.01) return [0, 0, 0, 0];
      const y = (i / w) | 0;
      const isWhiteOrSilverHood = (FE0.b[i] - FE0.r[i]) < 26 && PFE.L[i] > 68;
      // Restore full opacity inside the 2px-eroded interior of the veil while keeping crisp outer anti-aliasing!
      const baseA = feInner[i] ? 1.0 : Math.min(1.0, FE0.a[i] / Math.max(0.35, FE0.a[i]));
      const edgeA = feInner[i] ? 1.0 : clamp01(FE0.a[i] * 1.35);
      const veilAlpha = 0.99 - 0.21 * smoothstep(465, 760, y);
      const a = isWhiteOrSilverHood ? edgeA : baseA * edgeA * veilAlpha;
      return [FE0.r[i], FE0.g[i], FE0.b[i], a];
    });

    // 2. back.png: Strictly inset 14px inside frontExtra's upper hood contour AND shade the upper-right
    // hair under the starry-blue veil into deep starry-slate blue (#487EB6) so ZERO bright white arc bleeds through the translucent veil!
    const hoodSil = mapMask(n, i => FE0.a[i] > 0.25 || B0.a[i] > 0.5);
    const hoodInset = erode(hoodSil, w, h, 14);
    const backMask = mapMask(n, i => {
      if (B0.a[i] <= 0.05) return false;
      const y = (i / w) | 0;
      if (y < 560 && !hoodInset[i]) return false;
      return true;
    });
    const backSoft = blur(Float32Array.from(backMask), w, h, 2.0);
    const veilShadeWeight = blur(Float32Array.from({ length: n }, (_, i) => {
      const x = i % w, y = (i / w) | 0;
      return FE0.a[i] > 0.2 && x > 455 && y < 580 && (FE0.b[i] - FE0.r[i]) >= 20 ? 1 : 0;
    }), w, h, 10);

    const backUrl = OPT.toPng(w, h, i => {
      const a = B0.a[i] * smoothstep(0.25, 0.75, backSoft[i]);
      if (a <= 0.01) return [0, 0, 0, 0];
      const k = clamp01(veilShadeWeight[i] * 0.85);
      const r = B0.r[i] * (1 - k) + 64 * k;
      const g = B0.g[i] * (1 - k) + 124 * k;
      const b = B0.b[i] * (1 - k) + 182 * k;
      return [r, g, b, a];
    });

    // 3. hair.png: Smoothly extend the upper bangs root 10px upward under the hood edge
    const pureHair = erode(mapMask(n, i => H0.a[i] > 0.95), w, h, 1);
    const { near: nearH, d2: d2H } = edt(pureHair, w, h);
    const hairExt = mapMask(n, i => {
      if (H0.a[i] > 0.05) return true;
      const x = i % w, y = (i / w) | 0;
      return y >= 335 && y <= 460 && x >= 310 && x <= 680 && !faceMask[i] && hoodInset[i] && d2H[i] <= 10 * 10 && FE0.a[i] > 0.6;
    });
    const extSoft = blur(Float32Array.from(hairExt), w, h, 1.5);
    const hairUrl = OPT.toPng(w, h, i => {
      if (H0.a[i] > 0.05) return [H0.r[i], H0.g[i], H0.b[i], H0.a[i]];
      if (hairExt[i]) {
        const j = nearH[i];
        return [H0.r[j], H0.g[j], H0.b[j], clamp01(extSoft[i])];
      }
      return [0, 0, 0, 0];
    });

    const backExtraUrl = OPT.toPng(w, h, i => BE0.a[i] > 0.01 ? [BE0.r[i], BE0.g[i], BE0.b[i], BE0.a[i]] : [0, 0, 0, 0]);
    window.__skOut = { faceUrl: faceRes.url, frontExtraUrl, backUrl, hairUrl, backExtraUrl };
    return true;
  })()`);

  for (const [k, f] of [['faceUrl', 'face.png'], ['frontExtraUrl', 'frontExtra.png'], ['backUrl', 'back.png'], ['hairUrl', 'hair.png'], ['backExtraUrl', 'backExtra.png']]) {
    saveDataUrl(join(REPO_ROOT, 'tools/wuwa-pipeline/work/shorekeeper', f), await evaluate(`window.__skOut.${k}`));
  }
  console.log('[4/7] Shorekeeper rebuilt cleanly');

  // =========================================================================
  // 5. AEMEATH (爱弥斯) — 100% deterministic from immutable flat.png:
  //    Official 2-tone Sakura-Milk -> Sunset Peach-Apricot Bangs -> Vibrant Strawberry-Coral Ponytail palette
  //    + visible glowing cyan-white ponytail feather wing + wing hairclip + complete holographic halo
  // =========================================================================
  const aeOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode, open, close, blur, label, fillHoles, canvas, clamp01, smoothstep } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/aemeath/flat.png');
    const { w, h } = F, n = w * h;
    const PF = L.labPlanes(F);

    // 1. Derive Aemeath's clean symmetrical mochi face directly from immutable flat.png
    const aeSkinDom = L.dominantColor(F, i => {
      const x = i % w, y = (i / w) | 0;
      return F.a[i] > 0.99 && x > 420 && x < 570 && y > 680 && y < 780 && PF.L[i] > 88;
    });
    const aeSkin = aeSkinDom.color.map(Math.round);
    const aeSkinLab = L.lab(...aeSkin);
    const aeVisFace = fillHoles(close(mapMask(n, i => {
      if (F.a[i] < 0.85) return false;
      const x = i % w, y = (i / w) | 0;
      if (x < 295 || x > 700 || y < 440 || y > 798) return false;
      const dS = L.dE(PF, i, aeSkinLab);
      const isBlush = y > 635 && PF.L[i] > 82 && F.r[i] > F.g[i] + 10 && dS < 26;
      const isEye = x > 350 && x < 645 && y > 540 && y < 710 && F.r[i] > 180 && F.g[i] > 110 && F.b[i] < 95;
      return dS < 10.5 || isBlush || isEye;
    }), w, h, 7), w, h);
    const aeFb = L.bbox(aeVisFace, w, h);
    const aeFcx = (aeFb.x0 + aeFb.x1) / 2;
    const aeChinY = aeFb.y1;
    const aeFrx = 194, aeFry = 186, aeFcy = aeChinY - aeFry;
    const aeRawFace = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      const inEll = ((x - aeFcx) / aeFrx) ** 2 + ((y - aeFcy) / aeFry) ** 2 <= 1;
      if (y > aeFcy + 0.18 * aeFry) return aeVisFace[i] || (inEll && y <= aeChinY - 2 && F.a[i] > 0.7);
      return inEll;
    });

    // 2. Cleanly separate Aemeath's 3 signature accessories directly from immutable flat.png:
    //    (a) Small white-cyan-gold wing hairclip on right bangs (x ∈ [650, 760], y ∈ [310, 468]) -> frontExtra
    //    (b) Large glowing cyan-white feather wing wrapping her ponytail (x ∈ [762, 886], y ∈ [132, 566]) -> frontExtra
    //        (Because uSide=[0.26,0.38] drops x > 762 smoothly to backDepth, it sits directly on her ponytail in 3D without floating AND is never buried behind back.png!)
    //    (c) Glowing cyan holographic halo ring + 4-point star behind her head/ponytail -> backExtra
    const isPinkStroke = (i) => F.a[i] > 0.2 && (F.r[i] - F.g[i] > 24) && (F.r[i] - F.b[i] > 10);

    const smallClipRaw = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (F.a[i] < 0.45 || x < 652 || x > 760 || y < 312 || y > 468) return false;
      return !isPinkStroke(i);
    });
    const { lab: lbSC, comps: compsSC } = label(close(smallClipRaw, w, h, 2), w, h);
    const keepSC = new Set(compsSC.filter(c => c.area > 200).map(c => c.id));
    const smallClipMask = dilate(fillHoles(mapMask(n, i => keepSC.has(lbSC[i])), w, h), w, h, 1);

    // Large ponytail feather wing (exclude the outer-right halo ring arc x > 882 & upper-left star x < 766)
    const bigWingCore = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (F.a[i] < 0.45 || x < 766 || x > 882 || y < 134 || y > 565) return false;
      // Exclude the small outer-right halo arc segment around x > 856, y ∈ [200, 315] where pink/white feather ends
      if (x > 862 && y > 190 && y < 310 && F.b[i] > F.r[i] + 35) return false;
      return !isPinkStroke(i);
    });
    const { lab: lbBW, comps: compsBW } = label(close(bigWingCore, w, h, 2), w, h);
    const mainBW = compsBW.length ? compsBW.reduce((a, b) => b.area > a.area ? b : a) : null;
    const bigWingMask = mainBW ? dilate(fillHoles(mapMask(n, i => lbBW[i] === mainBW.id), w, h), w, h, 1) : new Uint8Array(n);

    const feMask = mapMask(n, i => smallClipMask[i] || bigWingMask[i]);
    const feSoftA = OPT.softMask(feMask, w, h, 0.9);
    const frontExtraUrl = OPT.toPng(w, h, i => feSoftA[i] > 0.005 ? [F.r[i], F.g[i], F.b[i], F.a[i] * feSoftA[i]] : [0, 0, 0, 0]);

    // Holographic halo ring + top 4-point star & circuit segments in backExtra.png
    const haloTopMask = mapMask(n, i => {
      if (F.a[i] < 0.12 || feMask[i] || aeRawFace[i] || isPinkStroke(i)) return false;
      const x = i % w, y = (i / w) | 0;
      return (y < 265 && x > 480 && x < 810) || (x > 855 && y > 180 && y < 440);
    });
    const beCv = canvas(w, h);
    const beCx = beCv.getContext('2d');
    beCx.save();
    // Draw smooth complete glowing holographic ring behind crown & ponytail matching F's exact ring geometry
    beCx.strokeStyle = 'rgba(132, 238, 255, 0.88)';
    beCx.lineWidth = 14;
    beCx.beginPath();
    beCx.ellipse(696, 336, 198, 192, -0.2, 0, Math.PI * 2);
    beCx.stroke();
    beCx.strokeStyle = 'rgba(238, 253, 255, 0.94)';
    beCx.lineWidth = 5;
    beCx.beginPath();
    beCx.ellipse(696, 336, 198, 192, -0.2, 0, Math.PI * 2);
    beCx.stroke();
    beCx.restore();
    const beData = beCx.getImageData(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      if (haloTopMask[i]) {
        const aTop = F.a[i], aBot = beData.data[i * 4 + 3] / 255;
        const aOut = aTop + aBot * (1 - aTop);
        if (aOut > 0.001) {
          beData.data[i * 4] = Math.round((F.r[i] * aTop + beData.data[i * 4] * aBot * (1 - aTop)) / aOut);
          beData.data[i * 4 + 1] = Math.round((F.g[i] * aTop + beData.data[i * 4 + 1] * aBot * (1 - aTop)) / aOut);
          beData.data[i * 4 + 2] = Math.round((F.b[i] * aTop + beData.data[i * 4 + 2] * aBot * (1 - aTop)) / aOut);
          beData.data[i * 4 + 3] = Math.round(aOut * 255);
        }
      }
    }
    beCx.putImageData(beData, 0, 0);
    const backExtraUrl = beCv.toDataURL('image/png');

    // 3. Build clean full hair/head silhouette for back.png directly from F (filling smoothly under smallClip & ponytail wing!)
    const rawPinkMask = mapMask(n, i => F.a[i] > 0.35 && !haloTopMask[i] && (aeRawFace[i] || isPinkStroke(i) || smallClipMask[i]));
    // Close smoothly across ponytail-under-wing (up to x <= 845) while excluding the two hanging front spiral locks below y = 695!
    const backClosed = fillHoles(close(rawPinkMask, w, h, 14), w, h);
    const { lab: lbBk, comps: compsBk } = label(backClosed, w, h);
    const mainBk = compsBk.reduce((a, b) => b.area > a.area ? b : a);
    const backSil0 = mapMask(n, i => {
      if (lbBk[i] !== mainBk.id) return false;
      const x = i % w, y = (i / w) | 0;
      // Never include the chin outline arc below faceMask's chin (prevents pink rim under chin!)
      if (!aeRawFace[i] && y > aeChinY - 16 && x > 348 && x < 646) return false;
      // Remove ONLY the two hanging front spiral cheek locks & lower jaw corners outside faceMask (left x < 420, y > 678; right x ∈ [585, 764], y > 698)
      // while keeping the full lush ponytail on the right (x > 764) and full head/cheek backing above y = 678!
      if (!aeRawFace[i] && y > 678 && x < 420) return false;
      if (!aeRawFace[i] && y > 698 && x >= 585 && x <= 764) return false;
      return true;
    });
    const outerInset = erode(backSil0, w, h, 18);
    const faceRes = OPT.buildSpotlessFace(F, aeRawFace, {
      skin: aeSkin,
      fcx: aeFcx,
      outerInset,
      foreheadAspect: 0.96,
      blushColor: [250, 196, 198],
    });
    const { cleanMask: faceMask, skin, skinLab } = faceRes;

    // 4. Official Aemeath 4-Band + 3-Zone Spatial Hair Color Grading (calibrated directly to refs/aemeath/icon.png!):
    //    - Crown & upper bangs: luminous silky sakura-milk pink (#FEDAE4 -> #FEE6EE) + snowy highlights (#FFF5F8)
    //    - Forehead bang tips across both eyes (y=445..612): signature warm sunset peach-apricot ombré (#FCA694 -> #FDD0B2) + coral-vermilion tip outlines (#E36870)
    //    - Side locks & especially her high ponytail (x > 590 on back): vibrant strawberry-rose coral (#F38DA3 -> #EC7189) + warm carmine cel lines (#C94E69)
    const gradeOfficialAemeath = (r, g, b, x, y, isFront) => {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      // Spatial weights:
      // 1) Crown glow weight (1.0 at upper-left/center crown (465, 330), easing smoothly outward/downward)
      const crownDist = Math.hypot((x - 465) / 235, (y - 330) / 175);
      const wCrown = 1 - smoothstep(0.35, 1.15, crownDist);
      // 2) Ponytail & lower-hair rich strawberry-coral weight (#EC7189 in official icon!)
      const wPonytail = isFront
        ? smoothstep(560, 820, y) * 0.42
        : Math.max(smoothstep(585, 760, x) * smoothstep(230, 560, y), smoothstep(520, 780, y) * 0.72);
      // 3) Signature sunset coral-apricot ombré across Aemeath's entire forehead fringe tips & curl ends!
      const fringeX = 1 - smoothstep(130, 205, Math.abs(x - 492));
      const fringeY = smoothstep(435, 545, y) * (1 - smoothstep(598, 635, y));
      const curlTipY = smoothstep(765, 895, y) * 0.55;
      const wApricot = isFront ? Math.max(fringeX * fringeY * 0.88, curlTipY) : (smoothstep(785, 900, y) * 0.42);

      let nr, ng, nb;
      if (lum <= 0.61) {
        // Band 1: Crisp cel-outline strokes -> vivid warm carmine-rose (#C64B66 .. #DE6D85)
        const t = clamp01((lum - 0.40) / 0.21);
        nr = 198 + 24 * t;
        ng = 75 + 34 * t;
        nb = 102 + 31 * t;
        // Warm coral-vermilion tint on bang tip outlines (#E2666C)
        if (wApricot > 0.05) {
          const k = wApricot * 0.75;
          nr = nr * (1 - k) + 228 * k;
          ng = ng * (1 - k) + 104 * k;
          nb = nb * (1 - k) + 108 * k;
        }
        return [nr, ng, nb];
      }
      if (lum <= 0.735) {
        // Band 2: Cel-shadow bands -> rich warm strawberry-coral (#E97891 .. #F396AB)
        const t = clamp01((lum - 0.61) / 0.125);
        nr = 233 + 11 * t;
        ng = 118 + 32 * t;
        nb = 144 + 27 * t;
        // Deeper coral shadow on ponytail (#DF617C)
        if (wPonytail > 0.05) {
          const k = wPonytail * 0.55;
          nr = nr * (1 - k) + 224 * k;
          ng = ng * (1 - k) + 96 * k;
          nb = nb * (1 - k) + 123 * k;
        }
        if (wApricot > 0.05) {
          const k = wApricot * 0.72;
          nr = nr * (1 - k) + 244 * k;
          ng = ng * (1 - k) + 144 * k;
          nb = nb * (1 - k) + 132 * k;
        }
        return [nr, ng, nb];
      }
      if (lum <= 0.855) {
        // Band 3: Main hair body midtone!
        const t = clamp01((lum - 0.735) / 0.12);
        // Base midtone: warm sakura-strawberry (#FAACBE .. #FCC2D0)
        nr = 250 + 3 * t;
        ng = 172 + 22 * t;
        nb = 189 + 20 * t;
        // Blend toward luminous milk-sakura (#FEDCE6) on upper crown!
        if (wCrown > 0.01) {
          nr = nr * (1 - wCrown * 0.82) + 254 * (wCrown * 0.82);
          ng = ng * (1 - wCrown * 0.82) + (216 + 14 * t) * (wCrown * 0.82);
          nb = nb * (1 - wCrown * 0.82) + (227 + 11 * t) * (wCrown * 0.82);
        }
        // Blend toward vibrant official strawberry-rose coral (#EC7189 .. #F3879D) on ponytail & lower hair!
        if (wPonytail > 0.01) {
          const k = wPonytail * 0.82;
          nr = nr * (1 - k) + (236 + 8 * t) * k;
          ng = ng * (1 - k) + (115 + 22 * t) * k;
          nb = nb * (1 - k) + (139 + 20 * t) * k;
        }
        // Blend toward signature warm sunset peach-apricot (#FCA995 .. #FDD1B4) on forehead bang tips!
        if (wApricot > 0.01) {
          nr = nr * (1 - wApricot) + (252 + 2 * t) * wApricot;
          ng = ng * (1 - wApricot) + (168 + 38 * t) * wApricot;
          nb = nb * (1 - wApricot) + (148 + 32 * t) * wApricot;
        }
        return [nr, ng, nb];
      }
      // Band 4: Glossy specular highlight ribbons -> snowy sakura-white (#FFF2F6 .. #FFF9FB)
      const t = clamp01((lum - 0.855) / 0.11);
      return [255, 241 + 10 * t, 246 + 7 * t];
    };

    // Pure pink hair donor in F (INCLUDING solid forehead bangs over faceMask where dE > 26!)
    // for inpainting underneath wing accessories & subpixel unmixing along the 3.5px skin border!
    const isAmberEye = (i) => faceMask[i] && F.r[i] > 175 && F.g[i] > 105 && F.b[i] < 100 && ((i / w) | 0) > 535;
    const eyeGuard = dilate(mapMask(n, isAmberEye), w, h, 5);
    const isBlushPx = (i) => faceMask[i] && ((i / w) | 0) > 635 && PF.L[i] > 82 && F.r[i] > F.g[i] + 10 && L.dE(PF, i, skinLab) < 26;
    const isChinLine = (i) => ((i / w) | 0) > aeChinY - 18 && (i % w) > 348 && (i % w) < 646 && PF.L[i] < 65;

    const hairRawA = mapMask(n, i => {
      if (F.a[i] < 0.35 || eyeGuard[i] || feMask[i] || haloTopMask[i] || isBlushPx(i) || isChinLine(i)) return false;
      if (faceMask[i]) return isPinkStroke(i) && L.dE(PF, i, skinLab) > 8;
      return isPinkStroke(i);
    });
    const purePinkDonor = erode(mapMask(n, i => hairRawA[i] && F.a[i] > 0.98 && L.dE(PF, i, skinLab) > 26), w, h, 2);
    const { near: nearPink, d2: d2Pink } = edt(purePinkDonor, w, h);

    // Build front hair (hair.png) directly from F: ahoge + front crown + FULL forehead bangs + left & right front spiral locks,
    // tapering smoothly at the ponytail crease (x ≈ 725..775) so the high ponytail lives cleanly in back.png!
    const pureVisSkinA = mapMask(n, i => F.a[i] > 0.98 && faceMask[i] && L.dE(PF, i, skinLab) < 7 && !eyeGuard[i]);
    const { d2: d2SkinA } = edt(pureVisSkinA, w, h);

    const hairUrl = OPT.toPng(w, h, i => {
      if (eyeGuard[i] || haloTopMask[i] || isChinLine(i)) return [0, 0, 0, 0];
      const x = i % w, y = (i / w) | 0;
      // Exclude high ponytail crest (x > 610, y < 238) and right ponytail body (smooth taper x = 728..775)
      if (x > 605 && y < 238) return [0, 0, 0, 0];
      const rightTaper = y < 525 ? (1 - smoothstep(722, 770, x)) : (1 - smoothstep(742, 774, x));
      if (rightTaper <= 0.01) return [0, 0, 0, 0];

      if (faceMask[i]) {
        if (isBlushPx(i)) return [0, 0, 0, 0];
        if (d2Pink[i] > 18 * 18 || F.a[i] < 0.1) return [0, 0, 0, 0];
        if (!pureVisSkinA[i] && d2SkinA[i] > 14 && L.dE(PF, i, skinLab) > 14) {
          const src = feMask[i] ? nearPink[i] : i;
          const [gr, gg, gb] = gradeOfficialAemeath(F.r[src], F.g[src], F.b[src], x, y, true);
          return [gr, gg, gb, F.a[i] * rightTaper];
        }
        const j = nearPink[i];
        const cr = F.r[j], cg = F.g[j], cb = F.b[j];
        const dr = cr - skin[0], dg = cg - skin[1], db = cb - skin[2];
        const len2 = dr * dr + dg * dg + db * db;
        if (len2 < 100) return [0, 0, 0, 0];
        const a = clamp01(((F.r[i] - skin[0]) * dr + (F.g[i] - skin[1]) * dg + (F.b[i] - skin[2]) * db) / len2);
        if (a < 0.08) return [0, 0, 0, 0];
        const [gr, gg, gb] = gradeOfficialAemeath(cr, cg, cb, x, y, true);
        return [gr, gg, gb, a * F.a[i] * rightTaper];
      }

      // Outside faceMask: inpaint clean pink cushion under smallClipMask, otherwise take pink hair directly from F!
      if (smallClipMask[i] && backSil0[i]) {
        const j = nearPink[i];
        const [gr, gg, gb] = gradeOfficialAemeath(F.r[j], F.g[j], F.b[j], x, y, true);
        return [gr, gg, gb, rightTaper];
      }
      if (F.a[i] < 0.1 || feMask[i] || !isPinkStroke(i)) return [0, 0, 0, 0];
      const [gr, gg, gb] = gradeOfficialAemeath(F.r[i], F.g[i], F.b[i], x, y, true);
      return [gr, gg, gb, F.a[i] * rightTaper];
    });

    // Build back.png directly from F + backSil0 (inpainting rich strawberry-coral ponytail under the feather wing!)
    const backSoft = blur(Float32Array.from(backSil0), w, h, 1.8);
    const gradedBackUrl = OPT.toPng(w, h, i => {
      const a = smoothstep(0.25, 0.75, backSoft[i]);
      if (a <= 0.01) return [0, 0, 0, 0];
      const x = i % w, y = (i / w) | 0;
      if (faceMask[i] && y > 475) return [214, 118, 142, a];
      const useF = F.a[i] > 0.9 && !faceMask[i] && !feMask[i] && !haloTopMask[i] && isPinkStroke(i);
      const src = useF ? i : nearPink[i];
      const [gr, gg, gb] = gradeOfficialAemeath(F.r[src], F.g[src], F.b[src], x, y, false);
      return [gr, gg, gb, useF ? Math.min(a, F.a[i]) : a];
    });

    window.__aeOut = {
      faceUrl: faceRes.url,
      hairUrl,
      backUrl: gradedBackUrl,
      backExtraUrl,
      frontExtraUrl,
    };
    return true;
  })()`);

  for (const [k, f] of [['faceUrl', 'face.png'], ['hairUrl', 'hair.png'], ['backUrl', 'back.png'], ['backExtraUrl', 'backExtra.png'], ['frontExtraUrl', 'frontExtra.png']]) {
    saveDataUrl(join(REPO_ROOT, 'tools/wuwa-pipeline/work/aemeath', f), await evaluate(`window.__aeOut.${k}`));
  }
  console.log('[5/7] Aemeath rebuilt cleanly');

  // =========================================================================
  // 6. ROVER-FEMALE & 7. ROVER-MALE — Spotless face + island cleanup + hairpin cushion
  // =========================================================================
  const rfOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/rover-female/flat.png');
    const B0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/rover-female/back.png'), 200);
    const FC0 = await OPT.load('/tools/wuwa-pipeline/work/rover-female/face.png');
    const H0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/rover-female/hair.png'), 160);
    const FE0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/rover-female/frontExtra.png'), 60);
    const { w, h } = F, n = w * h;

    const outerInset = erode(mapMask(n, i => B0.a[i] > 0.5), w, h, 20);
    const faceRes = OPT.buildSpotlessFace(F, mapMask(n, i => FC0.a[i] > 0.5), {
      outerInset,
      blushColor: [249, 198, 196],
    });
    // 6. ROVER-FEMALE & 7. ROVER-MALE — Spotless face + Moonlight Slate-Jade Anisotropic Angel-Ring Hair Sheen (100% idempotent from immutable F!)
    const pureDarkF_rf = erode(mapMask(n, i => F.a[i] > 0.98 && !faceRes.cleanMask[i] && FE0.a[i] < 0.2 && F.r[i] < 95 && F.b[i] < 105), w, h, 1);
    const { near: nearDarkF_rf } = edt(pureDarkF_rf, w, h);
    const silEroded_rf = erode(mapMask(n, k => F.a[k] > 0.5), w, h, 12);
    const outerRim_rf = mapMask(n, i => F.a[i] > 0.5 && !silEroded_rf[i]);
    const pinCushion = dilate(mapMask(n, i => FE0.a[i] > 0.3 && ((i / w) | 0) < 540), w, h, 8);

    const sheenRover = (r, g, b, x, y, cxArc, cyArc, isRim) => {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      // Leave crisp near-black cel outlines (lum < 0.12) and bright platinum-silver streaks (lum > 0.48) untouched!
      if (lum < 0.12 || lum > 0.48) return [r, g, b];
      const yArc = cyArc + 0.00115 * (x - cxArc) * (x - cxArc);
      const band = Math.exp(-0.5 * ((y - yArc) / 22) ** 2) * (1 - L.smoothstep(175, 265, Math.abs(x - cxArc)));
      const strandWave = 0.58 + 0.42 * Math.cos((x - cxArc) * 0.085);
      const rimLift = isRim && y < 520 ? 0.22 * (1 - L.smoothstep(200, 520, y)) : 0;
      const k = Math.min(0.62, band * strandWave * 0.52 + rimLift);
      if (k <= 0.004) return [r, g, b];
      // Cool Kuro-style moonlight slate-jade highlight (#788896) so dark hair pops vividly on dark desktops!
      return [r * (1 - k) + 122 * k, g * (1 - k) + 136 * k, b * (1 - k) + 148 * k];
    };

    return {
      faceUrl: faceRes.url,
      backUrl: OPT.toPng(w, h, i => {
        if (B0.a[i] <= 0.01) return [0, 0, 0, 0];
        const x = i % w, y = (i / w) | 0;
        const useF = F.a[i] > 0.9 && !faceRes.cleanMask[i] && FE0.a[i] < 0.2;
        const src = useF ? [F.r[i], F.g[i], F.b[i]] : [F.r[nearDarkF_rf[i]], F.g[nearDarkF_rf[i]], F.b[nearDarkF_rf[i]]];
        const [sr, sg, sb] = faceRes.cleanMask[i] ? [34, 37, 42] : sheenRover(src[0], src[1], src[2], x, y, 502, 342, outerRim_rf[i]);
        return [sr, sg, sb, B0.a[i]];
      }),
      hairUrl: OPT.toPng(w, h, i => {
        const x = i % w, y = (i / w) | 0;
        if (pinCushion[i] && B0.a[i] > 0.5) {
          const j = nearDarkF_rf[i];
          const [sr, sg, sb] = sheenRover(F.r[j], F.g[j], F.b[j], x, y, 502, 342, false);
          return [sr, sg, sb, 1];
        }
        if (H0.a[i] <= 0.01) return [0, 0, 0, 0];
        const useF = F.a[i] > 0.9 && (!faceRes.cleanMask[i] || H0.a[i] > 0.88) && FE0.a[i] < 0.2;
        const base = useF ? [F.r[i], F.g[i], F.b[i]] : [F.r[nearDarkF_rf[i]], F.g[nearDarkF_rf[i]], F.b[nearDarkF_rf[i]]];
        const [sr, sg, sb] = sheenRover(base[0], base[1], base[2], x, y, 502, 342, outerRim_rf[i]);
        return [sr, sg, sb, H0.a[i]];
      }),
      frontExtraUrl: OPT.toPng(w, h, i => [FE0.r[i], FE0.g[i], FE0.b[i], FE0.a[i]]),
    };
  })()`);

  for (const [k, f] of [['faceUrl', 'face.png'], ['backUrl', 'back.png'], ['hairUrl', 'hair.png'], ['frontExtraUrl', 'frontExtra.png']]) {
    saveDataUrl(join(REPO_ROOT, 'tools/wuwa-pipeline/work/rover-female', f), rfOut[k]);
  }
  console.log('[6/7] Rover-Female rebuilt cleanly');

  const rmOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { mapMask, erode } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/rover-male/flat.png');
    const B0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/rover-male/back.png'), 200);
    const FC0 = await OPT.load('/tools/wuwa-pipeline/work/rover-male/face.png');
    const H0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/rover-male/hair.png'), 120);
    const { w, h } = F, n = w * h;

    const outerInset = erode(mapMask(n, i => B0.a[i] > 0.5), w, h, 24);
    const faceRes = OPT.buildSpotlessFace(F, mapMask(n, i => FC0.a[i] > 0.5), {
      outerInset,
      foreheadAspect: 0.75,
      foreheadWidthScale: 0.87,
      blushColor: [249, 198, 196],
    });
    // Also widen rover-male bangs 18px sideways into B0's dark temple hair so turning ±18°, -12° never uncovers upper face corner!
    const pureH = erode(mapMask(n, i => H0.a[i] > 0.9), w, h, 1);
    const { near: nearH, d2: d2H } = L.edt(pureH, w, h);
    const PF_rm = L.labPlanes(F);
    const wideHair = mapMask(n, i => {
      if (H0.a[i] > 0.05) return true;
      const y = (i / w) | 0;
      return y >= 430 && y <= 650 && !faceRes.cleanMask[i] && B0.a[i] > 0.85 && PF_rm.L[i] < 40 && d2H[i] <= 24 * 24;
    });
    const wideSoft = L.blur(Float32Array.from(wideHair), w, h, 2.0);

    const pureDarkF_rm = erode(mapMask(n, i => F.a[i] > 0.98 && !faceRes.cleanMask[i] && F.r[i] < 95 && F.b[i] < 105), w, h, 1);
    const { near: nearDarkF_rm } = L.edt(pureDarkF_rm, w, h);
    const silEroded_rm = erode(mapMask(n, k => F.a[k] > 0.5), w, h, 12);
    const outerRim_rm = mapMask(n, i => F.a[i] > 0.5 && !silEroded_rm[i]);
    const sheenRoverM = (r, g, b, x, y, isRim) => {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum < 0.12 || lum > 0.48) return [r, g, b];
      const yArc = 334 + 0.0011 * (x - 510) * (x - 510);
      const band = Math.exp(-0.5 * ((y - yArc) / 23) ** 2) * (1 - L.smoothstep(185, 280, Math.abs(x - 510)));
      const strandWave = 0.58 + 0.42 * Math.cos((x - 510) * 0.082);
      const rimLift = isRim && y < 530 ? 0.22 * (1 - L.smoothstep(190, 530, y)) : 0;
      const k = Math.min(0.62, band * strandWave * 0.52 + rimLift);
      if (k <= 0.004) return [r, g, b];
      return [r * (1 - k) + 122 * k, g * (1 - k) + 136 * k, b * (1 - k) + 148 * k];
    };

    return {
      faceUrl: faceRes.url,
      backUrl: OPT.toPng(w, h, i => {
        if (B0.a[i] <= 0.01) return [0, 0, 0, 0];
        const x = i % w, y = (i / w) | 0;
        const useF = F.a[i] > 0.9 && !faceRes.cleanMask[i];
        const src = useF ? [F.r[i], F.g[i], F.b[i]] : [F.r[nearDarkF_rm[i]], F.g[nearDarkF_rm[i]], F.b[nearDarkF_rm[i]]];
        const [sr, sg, sb] = faceRes.cleanMask[i] ? [34, 37, 42] : sheenRoverM(src[0], src[1], src[2], x, y, outerRim_rm[i]);
        return [sr, sg, sb, B0.a[i]];
      }),
      hairUrl: OPT.toPng(w, h, i => {
        const x = i % w, y = (i / w) | 0;
        if (H0.a[i] > 0.05) {
          const useF = F.a[i] > 0.9 && (!faceRes.cleanMask[i] || H0.a[i] > 0.88);
          const base = useF ? [F.r[i], F.g[i], F.b[i]] : [F.r[nearDarkF_rm[i]], F.g[nearDarkF_rm[i]], F.b[nearDarkF_rm[i]]];
          const [sr, sg, sb] = sheenRoverM(base[0], base[1], base[2], x, y, outerRim_rm[i]);
          return [sr, sg, sb, H0.a[i]];
        }
        if (wideHair[i]) {
          const j = nearDarkF_rm[i];
          const [sr, sg, sb] = sheenRoverM(F.r[j], F.g[j], F.b[j], x, y, false);
          return [sr, sg, sb, L.clamp01(wideSoft[i])];
        }
        return [0, 0, 0, 0];
      }),
    };
  })()`);

  for (const [k, f] of [['faceUrl', 'face.png'], ['backUrl', 'back.png'], ['hairUrl', 'hair.png']]) {
    saveDataUrl(join(REPO_ROOT, 'tools/wuwa-pipeline/work/rover-male', f), rmOut[k]);
  }
  console.log('[7/7] Rover-Male rebuilt cleanly');
});

console.log('=== Compiling all 7 AvatarPack v2 JSONs & running 9-grid QA ===');
for (const id of WUWA_CHARACTER_IDS) {
  const layersDir = join(REPO_ROOT, 'tools/wuwa-pipeline/work', id);
  const outPath = join(REPO_ROOT, 'avatars/wuwa', `${id}.json`);
  const qaPng = join(REPO_ROOT, 'tools/wuwa-pipeline/qa', `${id}-qa.png`);
  await compileCharacterPack({ charId: id, layersDir, outPath });
  const report = await runPackQa(outPath, qaPng);
  console.log(id, JSON.stringify(report));
}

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
        const c = canvas(w, h);
        const id = new ImageData(w, h);
        const n = w * h;
        for (let i = 0; i < n; i++) {
          const [r, g, b, a] = getRgba(i);
          if (a <= 0.002) continue;
          id.data[i * 4] = Math.max(0, Math.min(255, Math.round(r)));
          id.data[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
          id.data[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
          id.data[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(clamp01(a) * 255)));
        }
        c.getContext('2d').putImageData(id, 0, 0);
        return c.toDataURL('image/png');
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

        // Smooth anti-aliased alpha contour via Gaussian blur + sharp smoothstep (eliminates all 1px staircase steps!)
        const blurred = blur(Float32Array.from(cleanMask), w, h, 1.8);
        const alpha = new Float32Array(n);
        for (let i = 0; i < n; i++) alpha[i] = smoothstep(0.38, 0.62, blurred[i]);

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

        // Composite smooth anti-aliased vector oval blushes (clipped cleanly inside face alpha via source-atop)
        cx.save();
        cx.globalCompositeOperation = 'source-atop';
        cx.fillStyle = 'rgb(' + blushCol.join(',') + ')';
        for (const sgn of [-1, 1]) {
          cx.beginPath();
          cx.ellipse(fcx + sgn * blushDx, blushY, blushRx, blushRy, 0, 0, Math.PI * 2);
          cx.fill();
        }

        // Optional clean vector forehead diamond mark (for Qingxiao!)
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

    // Reconstruct Qingxiao's REAL sky-blue hair silhouette directly from F (no wide mushroom oval!),
    // smoothly closing across the two horn bases and inpainting pure sky-blue hair over ALL horn swirls!
    const isMintCyan0 = (i) => F.a[i] > 0.15 && !rawFaceMask[i] && F.g[i] >= F.b[i] - 15 && F.g[i] > F.r[i] + 13;
    const hornSwirlZone0 = fillHoles(close(mapMask(n, i => isMintCyan0(i) && ((i / w) | 0) < 405), w, h, 4), w, h);
    const hornBlock0 = dilate(hornSwirlZone0, w, h, 3);
    const realBlueHair = mapMask(n, i => F.a[i] > 0.35 && !isMintCyan0(i) && (rawFaceMask[i] || (F.b[i] > F.r[i] + 16)));
    const closedDome = fillHoles(close(realBlueHair, w, h, 16), w, h);
    const { lab: lbDome, comps: compsDome } = label(closedDome, w, h);
    const mainDome = compsDome.reduce((a, b) => b.area > a.area ? b : a);
    const domeMask = mapMask(n, i => lbDome[i] === mainDome.id);
    const pureBlueDonor0 = mapMask(n, i => F.a[i] > 0.98 && !rawFaceMask[i] && !hornBlock0[i] && F.b[i] > F.g[i] + 24 && F.b[i] > F.r[i] + 44);
    const { near: nearBlue0 } = edt(pureBlueDonor0, w, h);
    const B0 = { w, h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
    const domeSoft = blur(Float32Array.from(domeMask), w, h, 1.5);
    for (let i = 0; i < n; i++) {
      const a = smoothstep(0.3, 0.7, domeSoft[i]);
      if (a <= 0.01) continue;
      const y = (i / w) | 0;
      if (rawFaceMask[i] && y > 470) {
        B0.r[i] = 71; B0.g[i] = 120; B0.b[i] = 174; B0.a[i] = a;
      } else if (F.a[i] > 0.85 && !hornBlock0[i] && !rawFaceMask[i]) {
        B0.r[i] = F.r[i]; B0.g[i] = F.g[i]; B0.b[i] = F.b[i]; B0.a[i] = a;
      } else {
        const j = nearBlue0[i];
        B0.r[i] = F.r[j]; B0.g[i] = F.g[j]; B0.b[i] = F.b[j]; B0.a[i] = a;
      }
    }
    const backSil = mapMask(n, i => B0.a[i] > 0.5);
    const outerInset = erode(backSil, w, h, 20);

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
      const x = i % w, y = (i / w) | 0;
      if (y < 274) return false;
      // Outside the blue hair dome below y = 274 (or below y = 410 anywhere) mint-cyan pixels are the outer ribbon loop, never horns!
      if (B0.a[i] < 0.25 && (x < 228 || x > 775 || y > 380)) return true;
      return y > 410 && isMintCyan(i);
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

    const hairRaw0 = mapMask(n, i => {
      if (F.a[i] < 0.45 || hornRegion[i] || inRibbonZone(i) || featureGuard[i]) return false;
      const x = i % w, y = (i / w) | 0;
      if (faceMask[i]) {
        if (y > 655 && PF.L[i] > 82) return false; // blush
        // Exclude tiny faint specks right above the forehead diamond mark (x ∈ [485, 526], y ∈ [418, 452])
        if (x > 484 && x < 527 && y > 416 && y < 452) return false;
        return F.b[i] > F.r[i] + 12 && dE(PF, i, skinLab) > 6;
      }
      return y >= 290 && F.b[i] > F.r[i] + 18 && !isMintCyan(i);
    });
    const { lab: lbHQ, comps: compsHQ } = label(open(hairRaw0, w, h, 1), w, h);
    const keepHQ = new Set(compsHQ.filter(c => c.area >= 300).map(c => c.id));
    const hairRaw = dilate(mapMask(n, i => keepHQ.has(lbHQ[i])), w, h, 1);
    const pureHairDonor = erode(mapMask(n, i => hairRaw[i] && F.a[i] > 0.98 && dE(PF, i, skinLab) > 28), w, h, 2);
    const { near: nearDonor, d2: d2Donor } = edt(pureHairDonor, w, h);

    // Grow upper root smoothly 52px into crown dome with soft vertical feathering (no flat y=290 horizontal cut!)
    const rootGrow = mapMask(n, i => {
      if (hairRaw[i]) return true;
      const y = (i / w) | 0;
      if (faceMask[i] || featureGuard[i] || d2Donor[i] > 52 * 52 || y < 175) return false;
      return B0.a[i] > 0.5;
    });
    const rootFeather = blur(Float32Array.from(rootGrow, (g, i) => (g || faceMask[i] || B0.a[i] < 0.25 ? 1 : 0)), w, h, 5.5);

    const pureVisSkinQ = mapMask(n, i => F.a[i] > 0.98 && faceMask[i] && dE(PF, i, skinLab) < 7 && !featureGuard[i]);
    const { d2: d2SkinQ } = edt(pureVisSkinQ, w, h);

    const hairUrl = OPT.toPng(w, h, i => {
      if (featureGuard[i]) return [0, 0, 0, 0];
      const y = (i / w) | 0;
      if (faceMask[i]) {
        if (y > 655 && PF.L[i] > 82) return [0, 0, 0, 0];
        if (d2Donor[i] > 18 * 18 || F.a[i] < 0.1) return [0, 0, 0, 0];
        // Deep inside solid hair (> 3.5px away from visible skin): keep 100% opaque original hair RGB + cel shading!
        if (!pureVisSkinQ[i] && d2SkinQ[i] > 14 && dE(PF, i, skinLab) > 14) {
          if (hornRegion[i] || inRibbonZone(i)) {
            const j = nearDonor[i];
            return [F.r[j], F.g[j], F.b[j], 1];
          }
          return [F.r[i], F.g[i], F.b[i], F.a[i]];
        }
        // Only within the 3.5px anti-aliased skin border: exact continuous linear unmixing!
        const j = nearDonor[i];
        const cr = F.r[j], cg = F.g[j], cb = F.b[j];
        const dr = cr - skin[0], dg = cg - skin[1], db = cb - skin[2];
        const len2 = dr * dr + dg * dg + db * db;
        if (len2 < 100) return [0, 0, 0, 0];
        const a = clamp01(((F.r[i] - skin[0]) * dr + (F.g[i] - skin[1]) * dg + (F.b[i] - skin[2]) * db) / len2);
        if (a < 0.03) return [0, 0, 0, 0];
        return [cr, cg, cb, a * F.a[i]];
      }
      // Outside face: hanging cheek locks + upper root blend (inpainting clean blue hair under horn bases!)
      if (!rootGrow[i]) return [0, 0, 0, 0];
      if (hornRegion[i] || inRibbonZone(i)) {
        const j = nearDonor[i];
        return [F.r[j], F.g[j], F.b[j], B0.a[i] * clamp01(rootFeather[i] * 2 - 0.5)];
      }
      return [F.r[i], F.g[i], F.b[i], F.a[i] * clamp01(rootFeather[i] * 2 - 0.5)];
    });

    // 5. Clean back.png: taper lower hanging cheek-lock duplicates below y = 620 outside face cavity so swinging locks don't leave ghost tips!
    const cavNear = dilate(rawFaceMask, w, h, 10);
    const backMask = mapMask(n, i => {
      if (B0.a[i] <= 0.05) return false;
      const y = (i / w) | 0;
      if (!cavNear[i] && y > 625) return false;
      return true;
    });
    const backSoft = blur(Float32Array.from(backMask), w, h, 1.5);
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

    // frontExtra.png: 100% opaque (alpha = 1.0) on white lily blossoms, soft sheer (alpha = 0.85) ONLY on black lace veil!
    const frontExtraUrl = OPT.toPng(w, h, i => {
      if (flowerMask[i]) return [F.r[i], F.g[i], F.b[i], F.a[i]];
      if (veilMask[i]) return [F.r[i], F.g[i], F.b[i], F.a[i] * 0.85];
      return [0, 0, 0, 0];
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
    const hairRegion = mapMask(n, i => lbHR[i] === mainHR.id);
    const pureHairDonor = erode(mapMask(n, i => hairRegion[i] && F.a[i] > 0.98 && dE(PF, i, skinLab) > 22), w, h, 2);
    const { near: nearDonor, d2: d2Donor } = edt(pureHairDonor, w, h);
    // Inpaint lavender hair smoothly underneath the lily flower wreath where flowers overlap hair (not outside head)
    const hairCushion = dilate(hairRegion, w, h, 26);
    const headInner = erode(mapMask(n, i => F.a[i] > 0.5), w, h, 14);

    const pureVisSkinL = mapMask(n, i => F.a[i] > 0.98 && faceMask[i] && dE(PF, i, skinLab) < 7 && !eyeGuard[i]);
    const { d2: d2SkinL } = edt(pureVisSkinL, w, h);

    const hairUrl = OPT.toPng(w, h, i => {
      if (eyeGuard[i]) return [0, 0, 0, 0];
      const y = (i / w) | 0;
      if (faceMask[i]) {
        if (y > 595 && PF.L[i] > 82 && F.r[i] > F.g[i] + 10 && dE(PF, i, skinLab) < 26) return [0, 0, 0, 0];
        if (d2Donor[i] > 18 * 18 || F.a[i] < 0.1) return [0, 0, 0, 0];
        if (!pureVisSkinL[i] && d2SkinL[i] > 14 && dE(PF, i, skinLab) > 14) {
          if (flowerMask[i] || veilMask[i]) {
            const j = nearDonor[i];
            return [F.r[j], F.g[j], F.b[j], 1];
          }
          return [F.r[i], F.g[i], F.b[i], F.a[i]];
        }
        const j = nearDonor[i];
        const cr = F.r[j], cg = F.g[j], cb = F.b[j];
        const dr = cr - skin[0], dg = cg - skin[1], db = cb - skin[2];
        const len2 = dr * dr + dg * dg + db * db;
        if (len2 < 80) return [0, 0, 0, 0];
        const a = clamp01(((F.r[i] - skin[0]) * dr + (F.g[i] - skin[1]) * dg + (F.b[i] - skin[2]) * db) / len2);
        if (a < 0.03) return [0, 0, 0, 0];
        return [cr, cg, cb, a * F.a[i]];
      }
      if (hairRegion[i]) return [F.r[i], F.g[i], F.b[i], F.a[i]];
      if (flowerMask[i] && hairCushion[i] && headInner[i]) {
        const j = nearDonor[i];
        return [F.r[j], F.g[j], F.b[j], 1];
      }
      return [0, 0, 0, 0];
    });

    // 5. Smooth lavender back.png reaching up under the top black lace veil (y >= 175, inset 14px inside veil outer border so purple hair shows cleanly between flowers & veil!)
    const veilInner = erode(mapMask(n, i => F.a[i] > 0.5), w, h, 14);
    const backMask = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      if (y > chinY - 12 && x > 345 && x < 679 && !faceMask[i]) return false;
      if (faceMask[i]) return true;
      // Keep inside inner left boundary x >= 215 so big left lily flower petals protruding left never have back hair behind their outer tips
      return veilInner[i] && y >= 175 && y < 650 && x >= 215 && x <= 810;
    });
    const backSoft = blur(Float32Array.from(backMask), w, h, 2.0);
    const backUrl = OPT.toPng(w, h, i => {
      const a = smoothstep(0.25, 0.75, backSoft[i]);
      if (a <= 0.01) return [0, 0, 0, 0];
      const y = (i / w) | 0;
      if (faceMask[i] && y > 480) return [138, 115, 178, a];
      return [196, 176, 234, a];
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
    const frontExtraUrl = OPT.toPng(w, h, i => feMask[i] ? [F.r[i], F.g[i], F.b[i], F.a[i]] : [0, 0, 0, 0]);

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

    const hairUrl = OPT.toPng(w, h, i => {
      if (wingBowMask[i] && !H0.a[i]) return [0, 0, 0, 0];
      if ((gemCushion[i] || hbCushion[i]) && h0Dil[i]) {
        const j = nearPinkH[i];
        return [H0.r[j], H0.g[j], H0.b[j], Math.max(H0.a[i], headbandMask[i] || gemMask[i] ? 1 : H0.a[i])];
      }
      if (H0.a[i] <= 0.01) return [0, 0, 0, 0];
      // Clean any pale skin bleed on thin bangs tips over faceMask
      if (faceMask[i] && H0.a[i] < 0.85) {
        const j = nearPinkH[i];
        return [H0.r[j], H0.g[j], H0.b[j], H0.a[i]];
      }
      return [H0.r[i], H0.g[i], H0.b[i], H0.a[i]];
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
  // 5. AEMEATH (爱弥斯) — Spotless face + soft ponytail-crease bangs taper (no vertical cut!) + complete holographic halo ring
  // =========================================================================
  const aeOut = await evaluate(`(async () => {
    const L = window.AvatarMaker._lib;
    const { edt, mapMask, dilate, erode, blur, canvas, clamp01, smoothstep } = L;
    const OPT = window.__OPT;

    const F = await OPT.load('/tools/wuwa-pipeline/work/aemeath/flat.png');
    const B0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/aemeath/back.png'), 200);
    const FC0 = await OPT.load('/tools/wuwa-pipeline/work/aemeath/face.png');
    const H0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/aemeath/hair.png'), 160);
    const BE0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/aemeath/backExtra.png'), 140);
    const FE0 = OPT.cleanIslands(await OPT.load('/tools/wuwa-pipeline/work/aemeath/frontExtra.png'), 100);
    const { w, h } = F, n = w * h;

    // Derive Aemeath's clean symmetrical mochi face directly from immutable flat.png (never reading stale face.png!)
    const PF = L.labPlanes(F);
    const aeSkinDom = L.dominantColor(F, i => {
      const x = i % w, y = (i / w) | 0;
      return F.a[i] > 0.99 && x > 420 && x < 570 && y > 680 && y < 780 && PF.L[i] > 88;
    });
    const aeSkin = aeSkinDom.color.map(Math.round);
    const aeSkinLab = L.lab(...aeSkin);
    const aeVisFace = L.fillHoles(L.close(mapMask(n, i => {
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
    const aeFrx = 192, aeFry = 164, aeFcy = aeChinY - aeFry;
    const aeRawFace = mapMask(n, i => {
      const x = i % w, y = (i / w) | 0;
      const inEll = ((x - aeFcx) / aeFrx) ** 2 + ((y - aeFcy) / aeFry) ** 2 <= 1;
      if (y > aeFcy + 0.15 * aeFry) return aeVisFace[i] || (inEll && y <= aeChinY - 2 && F.a[i] > 0.7);
      return inEll;
    });
    const outerInset = erode(mapMask(n, i => B0.a[i] > 0.5), w, h, 20);
    const faceRes = OPT.buildSpotlessFace(F, aeRawFace, {
      skin: aeSkin,
      fcx: aeFcx,
      outerInset,
      blushColor: [250, 198, 200],
    });
    const { cleanMask: faceMask, skin } = faceRes;

    // Smoothly feather the upper-right edge of hair.png (x ∈ [725, 776], y < 480) into back.png's pink hair so there is ZERO vertical cut step!
    const purePinkH = erode(mapMask(n, i => H0.a[i] > 0.95 && H0.r[i] > H0.b[i] + 18), w, h, 1);
    const { near: nearH } = edt(purePinkH, w, h);
    const clipCushion = dilate(mapMask(n, i => FE0.a[i] > 0.3), w, h, 10);

    const hairUrl = OPT.toPng(w, h, i => {
      const x = i % w, y = (i / w) | 0;
      const rightTaper = y < 520 ? (1 - smoothstep(725, 774, x)) : (1 - smoothstep(750, 785, x));
      if (clipCushion[i] && B0.a[i] > 0.5) {
        const j = nearH[i];
        return [H0.r[j], H0.g[j], H0.b[j], rightTaper];
      }
      if (H0.a[i] <= 0.01 || rightTaper <= 0.01) return [0, 0, 0, 0];
      if (faceMask[i] && H0.a[i] < 0.88) {
        const j = nearH[i];
        return [H0.r[j], H0.g[j], H0.b[j], H0.a[i] * rightTaper];
      }
      return [H0.r[i], H0.g[i], H0.b[i], H0.a[i] * rightTaper];
    });

    // Complete a soft glowing cyan holographic inner arc behind Aemeath's ponytail on backExtra.png so turning left never reveals a broken ring end!
    const beCv = canvas(w, h);
    const beCx = beCv.getContext('2d');
    beCx.save();
    beCx.strokeStyle = 'rgba(145, 240, 255, 0.82)';
    beCx.lineWidth = 14;
    beCx.beginPath();
    beCx.ellipse(690, 340, 200, 195, -0.25, 0, Math.PI * 2);
    beCx.stroke();
    beCx.strokeStyle = 'rgba(235, 252, 255, 0.9)';
    beCx.lineWidth = 5;
    beCx.beginPath();
    beCx.ellipse(690, 340, 200, 195, -0.25, 0, Math.PI * 2);
    beCx.stroke();
    beCx.restore();
    const beData = beCx.getImageData(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      if (BE0.a[i] > 0.05) {
        const aTop = BE0.a[i], aBot = beData.data[i * 4 + 3] / 255;
        const aOut = aTop + aBot * (1 - aTop);
        beData.data[i * 4] = Math.round((BE0.r[i] * aTop + beData.data[i * 4] * aBot * (1 - aTop)) / aOut);
        beData.data[i * 4 + 1] = Math.round((BE0.g[i] * aTop + beData.data[i * 4 + 1] * aBot * (1 - aTop)) / aOut);
        beData.data[i * 4 + 2] = Math.round((BE0.b[i] * aTop + beData.data[i * 4 + 2] * aBot * (1 - aTop)) / aOut);
        beData.data[i * 4 + 3] = Math.round(aOut * 255);
      }
    }
    beCx.putImageData(beData, 0, 0);

    window.__aeOut = {
      faceUrl: faceRes.url,
      hairUrl,
      backUrl: OPT.toPng(w, h, i => [B0.r[i], B0.g[i], B0.b[i], B0.a[i]]),
      backExtraUrl: beCv.toDataURL('image/png'),
      frontExtraUrl: OPT.toPng(w, h, i => [FE0.r[i], FE0.g[i], FE0.b[i], FE0.a[i]]),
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
    const pureDarkH = erode(mapMask(n, i => H0.a[i] > 0.95), w, h, 1);
    const { near: nearH } = edt(pureDarkH, w, h);
    // Inpaint dark hair cushion under the two upper gold bar hairpins (y < 540)
    const pinCushion = dilate(mapMask(n, i => FE0.a[i] > 0.3 && ((i / w) | 0) < 540), w, h, 8);

    return {
      faceUrl: faceRes.url,
      backUrl: OPT.toPng(w, h, i => [B0.r[i], B0.g[i], B0.b[i], B0.a[i]]),
      hairUrl: OPT.toPng(w, h, i => {
        if (pinCushion[i] && B0.a[i] > 0.5) {
          const j = nearH[i];
          return [H0.r[j], H0.g[j], H0.b[j], 1];
        }
        return [H0.r[i], H0.g[i], H0.b[i], H0.a[i]];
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

    return {
      faceUrl: faceRes.url,
      backUrl: OPT.toPng(w, h, i => [B0.r[i], B0.g[i], B0.b[i], B0.a[i]]),
      hairUrl: OPT.toPng(w, h, i => {
        if (H0.a[i] > 0.05) return [H0.r[i], H0.g[i], H0.b[i], H0.a[i]];
        if (wideHair[i]) {
          const j = nearH[i];
          return [H0.r[j], H0.g[j], H0.b[j], L.clamp01(wideSoft[i])];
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

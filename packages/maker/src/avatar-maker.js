/*
 * avatar-maker.js — turn two generated pictures of a character into a <bot-avatar> pack.
 *
 *   F  front view of the character's head (chibi, flat colors, solid background)
 *   A  the same picture with the front hair (bangs, locks in front of the face) removed
 *   R  optional: F with the front hair recolored (magenta, its strokes dark purple). It only
 *      settles, next to a lock, what belongs to the lock: what it recolored (shadow-colored
 *      strokes, hair A kept), not what it left alone (which A may have removed with the lock).
 *      (see avatar-prompts.js for how all three are asked for)
 *
 *   const pack = await AvatarMaker.build(fileF, fileA, { name: 'Mika', recolor: fileR });
 *   BotAvatar.define('mika', pack);            // <bot-avatar rig="mika">
 *
 * pack = { format: 'bot-avatar-pack', version: 1, name, rig, layers: { back, face, hair, eyes, flat } }
 *   back  the whole head silhouette from A; the face area painted with the dark hair tone,
 *         turning into shaded skin toward the chin (only its rim ever shows, when the face
 *         slides over it)
 *   face  face + ears from A, with the eyes painted out
 *   hair  the front hair from F: what A removed, grown into the hair around it so a sliding
 *         layer never uncovers an edge
 *   eyes  the eyes alone; the renderer moves them around inside the face
 *   flat  F as is (fallback without WebGL)
 * The rig (skull ellipse, bumps, side-lock range, eye limits…) is fitted to the pictures.
 *
 * Everything runs locally on typed arrays (no network, no dependencies). Hair vs skin is
 * decided by color distance to the skin tone, which works for the flat sticker style the
 * prompts ask for; the skin tone can be overridden (options.skin) if it's picked wrong.
 */
(() => {
  'use strict';

  const WORK = 1024; // working resolution (long side)
  const OUT = 1024; // texture size
  const FILL = 0.84; // content size inside the texture (leaves room for turning)
  const FACE_TARGET = 0.523; // face width / box width the drawing is zoomed to (Rin's, measured the same way)
  const EYE_TARGET = 0.195; // eye size √(w·h) / face width the eyes are grown to (Rin: 0.192)

  // ---------------------------------------------------------------------------
  // Small image toolkit: planes are Float32Array / Uint8Array of w*h
  // ---------------------------------------------------------------------------
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smoothstep = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const BIG = 1e10;

  // 1D squared distance transform (Felzenszwalb & Huttenlocher), carrying the source index.
  function dt1d(f, fi, n, d, di, v, z) {
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let p = v[k];
      let s = (f[q] + q * q - (f[p] + p * p)) / (2 * (q - p));
      while (s <= z[k]) {
        k--;
        p = v[k];
        s = (f[q] + q * q - (f[p] + p * p)) / (2 * (q - p));
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const p = v[k];
      d[q] = (q - p) * (q - p) + f[p];
      di[q] = fi[p];
    }
  }

  // Exact Euclidean distance transform: squared distance to the nearest set pixel + its index.
  function edt(mask, w, h) {
    const n = w * h;
    const m = Math.max(w, h);
    const f = new Float64Array(m);
    const fi = new Int32Array(m);
    const d = new Float64Array(m);
    const di = new Int32Array(m);
    const v = new Int32Array(m);
    const z = new Float64Array(m + 1);
    const cD = new Float32Array(n);
    const cI = new Int32Array(n);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        const k = y * w + x;
        f[y] = mask[k] ? 0 : BIG;
        fi[y] = k;
      }
      dt1d(f, fi, h, d, di, v, z);
      for (let y = 0; y < h; y++) {
        cD[y * w + x] = d[y];
        cI[y * w + x] = di[y];
      }
    }
    const d2 = new Float32Array(n);
    const near = new Int32Array(n);
    for (let y = 0; y < h; y++) {
      const o = y * w;
      for (let x = 0; x < w; x++) {
        f[x] = cD[o + x];
        fi[x] = cI[o + x];
      }
      dt1d(f, fi, w, d, di, v, z);
      for (let x = 0; x < w; x++) {
        d2[o + x] = d[x];
        near[o + x] = di[x];
      }
    }
    return { d2, near };
  }

  const mapMask = (n, fn) => {
    const o = new Uint8Array(n);
    for (let i = 0; i < n; i++) o[i] = fn(i) ? 1 : 0;
    return o;
  };
  function dilate(m, w, h, r) {
    const { d2 } = edt(m, w, h);
    return mapMask(m.length, (i) => d2[i] <= r * r);
  }
  function erode(m, w, h, r) {
    const { d2 } = edt(mapMask(m.length, (i) => !m[i]), w, h);
    return mapMask(m.length, (i) => d2[i] > r * r);
  }
  const open = (m, w, h, r) => dilate(erode(m, w, h, r), w, h, r);
  const close = (m, w, h, r) => erode(dilate(m, w, h, r), w, h, r);

  function blur(src, w, h, sigma) {
    const r = Math.ceil(sigma * 3);
    const k = new Float32Array(2 * r + 1);
    let s = 0;
    for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
    for (let i = 0; i < k.length; i++) k[i] /= s;
    const tmp = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      const o = y * w;
      for (let x = 0; x < w; x++) {
        let a = 0;
        for (let i = -r; i <= r; i++) a += k[i + r] * src[o + Math.min(w - 1, Math.max(0, x + i))];
        tmp[o + x] = a;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let a = 0;
        for (let i = -r; i <= r; i++) a += k[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x];
        out[y * w + x] = a;
      }
    }
    return out;
  }

  // 8-connected components with area, centroid and bounding box.
  function label(m, w, h) {
    const lab = new Int32Array(m.length);
    const comps = [];
    const stack = new Int32Array(m.length);
    for (let i = 0; i < m.length; i++) {
      if (!m[i] || lab[i]) continue;
      const id = comps.length + 1;
      let sp = 0;
      stack[sp++] = i;
      lab[i] = id;
      let area = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (sp) {
        const p = stack[--sp];
        const x = p % w;
        const y = (p / w) | 0;
        area++;
        sx += x;
        sy += y;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx;
            if (m[q] && !lab[q]) {
              lab[q] = id;
              stack[sp++] = q;
            }
          }
        }
      }
      comps.push({ id, area, cx: sx / area, cy: sy / area, x0, x1: x1 + 1, y0, y1: y1 + 1 });
    }
    return { lab, comps };
  }

  // Set pixels plus every hole they enclose (background not reachable from the border).
  function fillHoles(m, w, h) {
    const out = new Uint8Array(m.length).fill(1);
    const stack = new Int32Array(m.length);
    let sp = 0;
    const push = (q) => {
      if (!m[q] && out[q]) {
        out[q] = 0;
        stack[sp++] = q;
      }
    };
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }
    while (sp) {
      const p = stack[--sp];
      const x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < (h - 1) * w) push(p + w);
    }
    return out;
  }

  // sRGB (0..255) → CIE Lab
  const LIN = new Float32Array(256).map((_, i) => {
    const c = i / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const fLab = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  function lab(r, g, b) {
    const R = LIN[Math.max(0, Math.min(255, Math.round(r)))];
    const G = LIN[Math.max(0, Math.min(255, Math.round(g)))];
    const B = LIN[Math.max(0, Math.min(255, Math.round(b)))];
    const x = fLab((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
    const y = fLab(0.2126 * R + 0.7152 * G + 0.0722 * B);
    const z = fLab((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  function labPlanes(img) {
    const n = img.w * img.h;
    const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (img.a[i] <= 0) continue;
      const c = lab(img.r[i], img.g[i], img.b[i]);
      L[i] = c[0];
      A[i] = c[1];
      B[i] = c[2];
    }
    return { L, A, B };
  }
  const dE = (P, i, c) => Math.hypot(P.L[i] - c[0], P.A[i] - c[1], P.B[i] - c[2]);

  const median = (arr) => {
    const s = Float64Array.from(arr).sort();
    return s.length ? s[s.length >> 1] : 0;
  };

  // ---------------------------------------------------------------------------
  // Loading & background keying
  // ---------------------------------------------------------------------------
  const canvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };

  async function toDrawable(src) {
    if (src instanceof Blob) return createImageBitmap(src);
    if (typeof src === 'string') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = src;
      await img.decode();
      return img;
    }
    return src; // HTMLImageElement / ImageBitmap / canvas
  }

  // Draw into a WORK×WORK square (long side fits), padding with the picture's own border
  // color so a non-square image doesn't grow a fake edge.
  async function rasterize(src) {
    const img = await toDrawable(src);
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const s = WORK / Math.max(iw, ih);
    const w = Math.round(iw * s);
    const h = Math.round(ih * s);
    const probe = canvas(w, h);
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(img, 0, 0, w, h);
    const pd = pctx.getImageData(0, 0, w, h).data;
    const rs = [], gs = [], bs = [], as = [];
    const take = (x, y) => {
      const k = (y * w + x) * 4;
      rs.push(pd[k]);
      gs.push(pd[k + 1]);
      bs.push(pd[k + 2]);
      as.push(pd[k + 3]);
    };
    for (let x = 0; x < w; x += 2) take(x, 1), take(x, h - 2);
    for (let y = 0; y < h; y += 2) take(1, y), take(w - 2, y);
    const c = canvas(WORK, WORK);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (median(as) > 128) {
      ctx.fillStyle = `rgb(${median(rs)},${median(gs)},${median(bs)})`;
      ctx.fillRect(0, 0, WORK, WORK);
    }
    ctx.drawImage(img, (WORK - w) / 2, (WORK - h) / 2, w, h);
    return ctx.getImageData(0, 0, WORK, WORK);
  }

  // Image data → straight-color planes + alpha. Uses the PNG's alpha if the background is
  // transparent, otherwise keys out the (solid) background color found along the border.
  function key(id) {
    const { width: w, height: h, data: d } = id;
    const n = w * h;
    const img = { w, h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
    for (let i = 0; i < n; i++) {
      img.r[i] = d[i * 4];
      img.g[i] = d[i * 4 + 1];
      img.b[i] = d[i * 4 + 2];
    }
    const border = [];
    for (let x = 0; x < w; x++) border.push(x + w, (h - 2) * w + x);
    for (let y = 0; y < h; y++) border.push(y * w + 1, y * w + w - 2);
    const transparent = border.filter((i) => d[i * 4 + 3] < 128).length > border.length / 2;
    if (transparent) {
      for (let i = 0; i < n; i++) img.a[i] = d[i * 4 + 3] / 255;
      img.bg = null;
    } else {
      const bg = [0, 1, 2].map((c) => median(border.map((i) => d[i * 4 + c])));
      img.bg = bg;
      const dist = new Float32Array(n);
      for (let i = 0; i < n; i++) dist[i] = Math.hypot(img.r[i] - bg[0], img.g[i] - bg[1], img.b[i] - bg[2]);
      const bd = Float32Array.from(border.map((i) => dist[i])).sort();
      const lo = bd[Math.floor(bd.length * 0.97)] + 12; // JPEG noise in the background
      const hi = lo + 90;
      const a0 = new Float32Array(n);
      for (let i = 0; i < n; i++) a0[i] = clamp01((dist[i] - lo) / (hi - lo));
      // Edge pixels are a mix of the background and the nearest solid color: P = a·C + (1−a)·bg.
      // That includes the outer rim of what the distance ramp calls solid: a colour far from
      // the background (skin vs green) is still 85% skin + 15% green at its anti-aliased edge,
      // and keeping that pixel opaque leaves a green line (under the chin, where the face
      // meets the background).
      const deep = erode(mapMask(n, (i) => a0[i] >= 1), w, h, 2);
      const { d2, near } = edt(deep, w, h);
      for (let i = 0; i < n; i++) {
        let a = a0[i];
        if (a > 0 && !deep[i] && d2[i] <= 100) {
          const j = near[i];
          const vx = img.r[j] - bg[0], vy = img.g[j] - bg[1], vz = img.b[j] - bg[2];
          const den = vx * vx + vy * vy + vz * vz;
          if (den > 1) {
            const px = img.r[i] - bg[0], py = img.g[i] - bg[1], pz = img.b[i] - bg[2];
            const ap = clamp01((px * vx + py * vy + pz * vz) / den);
            const err = Math.hypot(px - ap * vx, py - ap * vy, pz - ap * vz);
            if (err < 40) a = ap;
          }
        }
        const x = i % w, y = (i / w) | 0;
        if (a < 0.04 || x < 3 || y < 3 || x >= w - 3 || y >= h - 3) a = 0;
        img.a[i] = a;
        if (a > 0.01 && a < 1) {
          img.r[i] = Math.min(255, Math.max(0, (img.r[i] - (1 - a) * bg[0]) / a));
          img.g[i] = Math.min(255, Math.max(0, (img.g[i] - (1 - a) * bg[1]) / a));
          img.b[i] = Math.min(255, Math.max(0, (img.b[i] - (1 - a) * bg[2]) / a));
        }
      }
    }
    // Stray marks (a watermark in a corner, specks): keep the head and whatever is big.
    // For already-transparent PNG inputs (such as translucent veils or floating halos), use a
    // low alpha threshold so semi-transparent regions (e.g. alpha 0.4–0.86) are preserved intact.
    const solid = mapMask(n, (i) => img.a[i] > (transparent ? 0.05 : 0.5));
    const { lab: lb, comps } = label(solid, w, h);
    if (!comps.length) throw new Error('图里没有找到角色（整张都是背景？）');
    const big = Math.max(...comps.map((c) => c.area));
    const minShare = transparent ? 0.001 : 0.02;
    const keepIds = new Set(comps.filter((c) => c.area >= minShare * big).map((c) => c.id));
    const keep = dilate(mapMask(n, (i) => keepIds.has(lb[i])), w, h, 3);
    for (let i = 0; i < n; i++) if (!keep[i]) img.a[i] = 0;
    return img;
  }

  // Spill: near the background (its outline, and specks of it left in narrow gaps that the key
  // took for solid because JPEG darkened them) colors carry the background's tint, a green or
  // magenta line or dot. The background's strong channels are pulled down to the others there
  // (green: G to max(R, B); magenta: R and B to G).
  function despill(img, reach = 6) {
    if (!img.bg) return img;
    const { w, h } = img, n = w * h;
    const hi = [0, 1, 2].filter((c) => img.bg[c] >= 128), lo = [0, 1, 2].filter((c) => img.bg[c] < 128);
    if (!hi.length || !lo.length) return img;
    const P = [img.r, img.g, img.b];
    const zone = dilate(mapMask(n, (i) => img.a[i] < 0.99), w, h, reach);
    for (let i = 0; i < n; i++) {
      if (!zone[i] || img.a[i] <= 0) continue;
      const spill = Math.min(...hi.map((c) => P[c][i])) - Math.max(...lo.map((c) => P[c][i]));
      if (spill > 0) for (const c of hi) P[c][i] -= spill;
    }
    return img;
  }

  function bbox(a, w, h, t = 0.5) {
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (a[y * w + x] > t) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return { x0, x1: x1 + 1, y0, y1: y1 + 1, w: x1 + 1 - x0, h: y1 + 1 - y0 };
  }

  // ---------------------------------------------------------------------------
  // Aligning A to F (image models sometimes shift or rescale an edit a little)
  // ---------------------------------------------------------------------------
  function downAlpha(a, w, S) {
    const k = w / S;
    const o = new Float32Array(S * S);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        let s = 0;
        for (let yy = 0; yy < k; yy++) for (let xx = 0; xx < k; xx++) s += a[(y * k + yy) * w + x * k + xx];
        o[y * S + x] = s / (k * k);
      }
    return o;
  }
  // soft IoU of f and a warped by (scale s about the center, shift dx, dy), nearest sampling
  function overlap(f, a, S, s, dx, dy) {
    const c = S / 2;
    let inter = 0, uni = 0;
    for (let y = 0; y < S; y++) {
      const sy = Math.round((y - c - dy) / s + c);
      for (let x = 0; x < S; x++) {
        const sx = Math.round((x - c - dx) / s + c);
        const av = sx >= 0 && sy >= 0 && sx < S && sy < S ? a[sy * S + sx] : 0;
        const fv = f[y * S + x];
        inter += Math.min(fv, av);
        uni += Math.max(fv, av);
      }
    }
    return inter / Math.max(uni, 1e-6);
  }
  function findAlignment(F, A) {
    const w = F.w;
    let best = { s: 1, dx: 0, dy: 0, iou: -1 };
    const f1 = downAlpha(F.a, w, 128), a1 = downAlpha(A.a, w, 128);
    for (let s = 0.94; s <= 1.0601; s += 0.01)
      for (let dy = -6; dy <= 6; dy++)
        for (let dx = -6; dx <= 6; dx++) {
          const iou = overlap(f1, a1, 128, s, dx, dy);
          if (iou > best.iou) best = { s, dx: dx * 8, dy: dy * 8, iou };
        }
    const f2 = downAlpha(F.a, w, 512), a2 = downAlpha(A.a, w, 512);
    const c = { ...best };
    best.iou = -1;
    for (let s = c.s - 0.01; s <= c.s + 0.01001; s += 0.0025)
      for (let dy = -5; dy <= 5; dy++)
        for (let dx = -5; dx <= 5; dx++) {
          const ddx = c.dx / 2 + dx, ddy = c.dy / 2 + dy;
          const iou = overlap(f2, a2, 512, s, ddx, ddy);
          if (iou > best.iou) best = { s, dx: ddx * 2, dy: ddy * 2, iou };
        }
    return best;
  }
  // Bilinear warp of all planes (colors interpolated premultiplied).
  function warp(img, { s, dx, dy }) {
    const { w, h } = img;
    const n = w * h;
    const out = { w, h, bg: img.bg, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) };
    const cx = w / 2, cy = h / 2;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = (x - cx - dx) / s + cx, sy = (y - cy - dy) / s + cy;
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        const fx = sx - x0, fy = sy - y0;
        let r = 0, g = 0, b = 0, a = 0;
        for (const [xx, yy, wt] of [[x0, y0, (1 - fx) * (1 - fy)], [x0 + 1, y0, fx * (1 - fy)], [x0, y0 + 1, (1 - fx) * fy], [x0 + 1, y0 + 1, fx * fy]]) {
          if (xx < 0 || yy < 0 || xx >= w || yy >= h || !wt) continue;
          const k = yy * w + xx, ak = img.a[k] * wt;
          r += img.r[k] * ak;
          g += img.g[k] * ak;
          b += img.b[k] * ak;
          a += ak;
        }
        const i = y * w + x;
        out.a[i] = a;
        if (a > 1e-4) {
          out.r[i] = r / a;
          out.g[i] = g / a;
          out.b[i] = b / a;
        }
      }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Skin vs. everything else
  // ---------------------------------------------------------------------------
  // The most common color in a region (4-bit buckets, then averaged around the winner).
  function dominantColor(img, inRegion) {
    const n = img.w * img.h;
    const count = new Map();
    for (let i = 0; i < n; i++) {
      if (!inRegion(i)) continue;
      const k = ((img.r[i] >> 4) << 8) | ((img.g[i] >> 4) << 4) | (img.b[i] >> 4);
      count.set(k, (count.get(k) || 0) + 1);
    }
    let bestK = -1, bestC = 0;
    for (const [k, c] of count) if (c > bestC) (bestK = k), (bestC = c);
    if (bestK < 0) return null;
    const c0 = [((bestK >> 8) & 15) * 16 + 8, ((bestK >> 4) & 15) * 16 + 8, (bestK & 15) * 16 + 8];
    let sr = 0, sg = 0, sb = 0, m = 0;
    for (let i = 0; i < n; i++) {
      if (!inRegion(i)) continue;
      if (Math.abs(img.r[i] - c0[0]) < 14 && Math.abs(img.g[i] - c0[1]) < 14 && Math.abs(img.b[i] - c0[2]) < 14) {
        sr += img.r[i];
        sg += img.g[i];
        sb += img.b[i];
        m++;
      }
    }
    return { color: [sr / m, sg / m, sb / m], share: bestC };
  }

  // How much of each pixel is NOT skin (0 = skin, 1 = hair/eyes/anything else). At the
  // anti-aliased border between skin and something else, it's the actual mixing ratio
  // (projection onto the line between the two neighbouring pure colors), so edges unmix cleanly.
  function nonSkin(img, P, skinLab, tol) {
    const { w, h } = img;
    const n = w * h;
    const lo = tol * 0.5, hi = tol;
    const de = new Float32Array(n);
    for (let i = 0; i < n; i++) de[i] = img.a[i] > 0 ? dE(P, i, skinLab) : 0;
    const pureSkin = mapMask(n, (i) => img.a[i] > 0.5 && de[i] < lo);
    const pureOther = mapMask(n, (i) => img.a[i] > 0.5 && de[i] > hi * 1.6);
    const S = edt(pureSkin, w, h), O = edt(pureOther, w, h);
    const t = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (img.a[i] <= 0) continue;
      const base = smoothstep(lo, hi, de[i]);
      if (pureSkin[i] || pureOther[i] || S.d2[i] > 25 || O.d2[i] > 25) {
        t[i] = pureSkin[i] ? 0 : pureOther[i] ? 1 : base;
        continue;
      }
      const s = S.near[i], o = O.near[i];
      const vx = img.r[o] - img.r[s], vy = img.g[o] - img.g[s], vz = img.b[o] - img.b[s];
      const den = vx * vx + vy * vy + vz * vz;
      t[i] = den > 1 ? clamp01(((img.r[i] - img.r[s]) * vx + (img.g[i] - img.g[s]) * vy + (img.b[i] - img.b[s]) * vz) / den) : base;
    }
    return t;
  }

  // ---------------------------------------------------------------------------
  // Skull fit: the largest ellipse that the silhouette (seen from the face center) mostly
  // contains. Protrusions (bun, tails, ears, accessories) are ignored: being inside the
  // silhouette is cheap, poking out of it is expensive.
  // ---------------------------------------------------------------------------
  function fitSkull(alpha, w, fcx, fcy, faceW) {
    const safeFaceW = Math.max(Number.isFinite(faceW) && faceW > 0 ? faceW : w * 0.35, 4);
    const S = 256, k = w / S;
    const sil = downAlpha(alpha, w, S);
    const ox = fcx / k, oy = fcy / k, fw = safeFaceW / k;
    const N = 180;
    const R = new Float32Array(N), dxs = new Float32Array(N), dys = new Float32Array(N);
    for (let j = 0; j < N; j++) {
      const t = (j / N) * 2 * Math.PI;
      dxs[j] = Math.cos(t);
      dys[j] = Math.sin(t);
      let r = 0;
      for (;;) {
        const x = Math.floor(ox + dxs[j] * r), y = Math.floor(oy + dys[j] * r);
        if (x < 0 || y < 0 || x >= S || y >= S || sil[y * S + x] < 0.5) break;
        r += 0.5;
      }
      R[j] = r;
    }
    const cap = 0.06 * fw;
    let best = null;
    for (let rx = 0.45 * fw; rx <= 1.0 * fw; rx += 0.01 * fw)
      for (let q = 0.65; q <= 1.25; q += 0.01) {
        const ry = rx * q;
        for (let cy = oy - 0.55 * fw; cy <= oy + 0.1 * fw; cy += 0.01 * fw) {
          const ex = ox - ox, ey = oy - cy; // ray origin relative to the ellipse center (cx = face center)
          let loss = 0;
          for (let j = 0; j < N; j++) {
            const a = (dxs[j] / rx) ** 2 + (dys[j] / ry) ** 2;
            const b = 2 * ((ex * dxs[j]) / (rx * rx) + (ey * dys[j]) / (ry * ry));
            const c = (ex / rx) ** 2 + (ey / ry) ** 2 - 1;
            const disc = b * b - 4 * a * c;
            if (disc < 0) {
              loss = Infinity;
              break;
            }
            const re = (-b + Math.sqrt(disc)) / (2 * a);
            const res = R[j] - re;
            loss += res < 0 ? 6 * res * res : Math.min(res, cap) ** 2;
            if (best && loss >= best.loss) break;
          }
          if (!best || loss < best.loss) best = { loss, cx: ox, cy, rx, ry };
        }
      }
    if (!best || !Number.isFinite(best.rx) || best.rx <= 0) {
      return { cx: fcx, cy: fcy, rx: safeFaceW * 0.55, ry: safeFaceW * 0.5 };
    }
    return { cx: best.cx * k, cy: best.cy * k, rx: best.rx * k, ry: best.ry * k };
  }

  // ---------------------------------------------------------------------------
  // WuWa 6-layer edge decontamination, multi-tone root fusion & rig presets
  // ---------------------------------------------------------------------------
  function edtBleed(img, opts = {}) {
    const { w, h } = img, n = w * h;
    const rimPx = opts.rimPx ?? 3;
    const solidAlpha = opts.solidAlpha ?? 0.98;
    const hasAny = (m) => {
      for (let i = 0; i < m.length; i++) if (m[i]) return true;
      return false;
    };
    let donor;
    if (opts.preserveTranslucentInterior) {
      const nonZero = mapMask(n, (i) => img.a[i] > 0.05);
      if (!hasAny(nonZero)) return img;
      donor = erode(nonZero, w, h, rimPx);
      if (!hasAny(donor)) donor = erode(nonZero, w, h, 1);
      if (!hasAny(donor)) donor = nonZero;
    } else {
      donor = erode(mapMask(n, (i) => img.a[i] >= solidAlpha), w, h, Math.max(1, rimPx - 1));
      if (!hasAny(donor)) donor = mapMask(n, (i) => img.a[i] >= 0.5);
    }
    if (!hasAny(donor)) return img;
    const { d2, near } = edt(donor, w, h);
    const maxD2 = (rimPx + 3) * (rimPx + 3);
    for (let i = 0; i < n; i++) {
      if (img.a[i] > 0 && !donor[i] && d2[i] <= maxD2) {
        const j = near[i];
        img.r[i] = img.r[j];
        img.g[i] = img.g[j];
        img.b[i] = img.b[j];
      }
    }
    return img;
  }

  function multiToneGrow(F, BG, faceL, seed, eyeGuard, opts = {}) {
    const { w, h } = F, n = w * h;
    if (!seed.some(Boolean)) return new Uint8Array(seed);
    const reach = opts.reachPx ?? Math.round(24 * (w / 1024));
    const seedDeMax = opts.seedDeMax ?? 18;
    const bgDeMax = opts.bgDeMax ?? 22;
    const PF = labPlanes(F);
    const PBG = BG ? labPlanes(BG) : null;
    const { d2, near } = edt(seed, w, h);
    const reach2 = reach * reach;
    const candG = mapMask(n, (i) => {
      if (seed[i]) return true;
      if (d2[i] > reach2 || F.a[i] < 0.3) return false;
      if (faceL && faceL.a[i] > 0.5) return false;
      if (eyeGuard && eyeGuard[i]) return false;
      const j = near[i];
      const c = [PF.L[j], PF.A[j], PF.B[j]];
      return dE(PF, i, c) < seedDeMax && (!BG || BG.a[i] < 0.5 || dE(PBG, i, c) < bgDeMax);
    });
    const { lab: lbG } = label(candG, w, h);
    const okG = new Set();
    for (let i = 0; i < n; i++) if (seed[i] && lbG[i]) okG.add(lbG[i]);
    return mapMask(n, (i) => okG.has(lbG[i]));
  }

  function applyWuwaPreset(rig, preset, ctx = {}) {
    if (!rig || typeof rig !== 'object') return rig;
    const round4 = (v) => +(v.toFixed(4));
    const rx = rig.head?.rx ?? 0.25;
    if (ctx.extraExtent && round4(ctx.extraExtent) > 0.5) {
      rig.extraExtent = round4(ctx.extraExtent);
    }
    if (!preset) {
      if (ctx.eyeStyle && rig.eyes) rig.eyes.style = ctx.eyeStyle;
      if (ctx.frontExtraMode || ctx.frontExtraOpacity != null) {
        rig.frontExtra = {
          ...(rig.frontExtra || {}),
          mode: ctx.frontExtraMode ?? rig.frontExtra?.mode ?? 'crown',
          opacity: round4(ctx.frontExtraOpacity ?? rig.frontExtra?.opacity ?? 1),
        };
      }
      return rig;
    }

    rig.hairSide = [0.26, 0.38];
    rig.supersample = 2;
    rig.smoothShade = true;
    rig.faceShade = 0.08;
    if (rig.backShell) {
      rig.backShell.taper = [
        round4(rig.head.y - 0.05 * rig.head.ry),
        round4(rig.head.y + 0.45 * rig.head.ry),
      ];
      rig.backShell.minDepth = 0;
      rig.backShell.chinInset = 0.3;
      rig.backShell.rimFeather = 0.075;
    }
    if (rig.eyes) rig.eyes.style = ctx.eyeStyle ?? rig.eyes.style ?? 'wuwa';

    switch (preset) {
      case 'veil-drape':
        rig.frontExtraDepth = round4(0.23 * rx);
        rig.frontExtra = {
          mode: ctx.frontExtraMode ?? 'veil',
          opacity: round4(ctx.frontExtraOpacity ?? 0.86),
          swingScale: 0.65,
        };
        break;
      case 'short-no-locks':
        if (rig.locks) {
          rig.locks.swing = 0;
          rig.locks.maxSwing = 0;
          if (Array.isArray(rig.locks.width)) rig.locks.width[0] = 1;
        }
        if (ctx.frontExtraMode || ctx.frontExtraOpacity != null) {
          rig.frontExtra = {
            mode: ctx.frontExtraMode ?? 'crown',
            opacity: round4(ctx.frontExtraOpacity ?? 1),
          };
        }
        break;
      case 'spiral-locks':
        if (rig.locks) {
          rig.locks.swing = 0.38;
          rig.locks.maxSwing = 0.15;
        }
        rig.frontExtraDepth = round4(0.178 * rx);
        rig.frontExtra = {
          mode: ctx.frontExtraMode ?? 'crown',
          opacity: round4(ctx.frontExtraOpacity ?? 1),
        };
        break;
      case 'tall-ponytail':
        rig.backExtraDepth = round4(-0.41 * rx);
        rig.backExtra = { lag: 0.14, unlit: true };
        rig.frontExtraDepth = round4(0.178 * rx);
        rig.frontExtra = {
          mode: ctx.frontExtraMode ?? 'crown',
          opacity: round4(ctx.frontExtraOpacity ?? 1),
        };
        break;
      case 'tall-bun':
        rig.backExtraDepth = round4(-0.38 * rx);
        rig.backExtra = { lag: 0.08, unlit: true };
        rig.frontExtraDepth = round4(0.178 * rx);
        rig.frontExtra = {
          mode: ctx.frontExtraMode ?? 'crown',
          opacity: round4(ctx.frontExtraOpacity ?? 1),
        };
        if (rig.locks) rig.locks.swing = 0.25;
        break;
    }
    return rig;
  }

  // ---------------------------------------------------------------------------
  // The pipeline
  // ---------------------------------------------------------------------------
  async function build(srcF, srcA, opts = {}) {
    const progress = opts.onProgress || (() => {});
    const step = async (msg) => {
      progress(msg);
      await new Promise((r) => setTimeout(r, 0));
    };
    const notes = []; // things the user may want to know about
    const debug = {};

    await step('读取图片');
    const F = key(await rasterize(srcF));
    let A = key(await rasterize(srcA));
    const w = WORK, h = WORK, n = w * h;

    await step('对齐两张图');
    const al = findAlignment(F, A);
    if (al.iou < 0.8) notes.push(`两张图的轮廓差别很大（重合度 ${(al.iou * 100).toFixed(0)}%），第二张可能不是在第一张上编辑出来的。`);
    if (Math.abs(al.s - 1) > 0.001 || al.dx || al.dy) {
      A = warp(A, al);
      notes.push(`第二张图有偏移，已自动对齐（平移 ${al.dx}, ${al.dy} px，缩放 ${al.s.toFixed(3)}）。`);
    }
    // picture ③ (optional), aligned the same way
    let R = null, alR = null;
    if (opts.recolor) {
      R = key(await rasterize(opts.recolor));
      alR = findAlignment(F, R);
      if (alR.iou < 0.8) {
        notes.push(`第三张图（改色）和第一张的轮廓差别很大（重合度 ${(alR.iou * 100).toFixed(0)}%），可能不是在第一张上改的颜色，没有用它。`);
        R = null;
      } else if (Math.abs(alR.s - 1) > 0.001 || alR.dx || alR.dy) {
        R = warp(R, alR);
        notes.push(`第三张图有偏移，已自动对齐（平移 ${alR.dx}, ${alR.dy} px，缩放 ${alR.s.toFixed(3)}）。`);
      }
    }

    await step('找肤色');
    const PF = labPlanes(F), PA = labPlanes(A);
    const diff = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (F.a[i] > 0.5 && A.a[i] > 0.5) diff[i] = Math.max(Math.abs(F.r[i] - A.r[i]), Math.abs(F.g[i] - A.g[i]), Math.abs(F.b[i] - A.b[i]));
      else if (F.a[i] > 0.5 || A.a[i] > 0.5) diff[i] = 255;
    }
    const silA = bbox(A.a, w, h);
    let skin = opts.skin;
    if (!skin) {
      // Where the bangs were removed, A shows the forehead: the most common color there is skin.
      const midX0 = silA.x0 + silA.w * 0.25, midX1 = silA.x1 - silA.w * 0.25;
      const revealed = (i) => diff[i] > 30 && diff[i] < 255 && A.a[i] > 0.9 && i % w > midX0 && i % w < midX1;
      let dom = dominantColor(A, revealed);
      if (!dom || dom.share < n * 0.002) {
        const wy0 = silA.y0 + silA.h * 0.55, wy1 = silA.y0 + silA.h * 0.8;
        const cx = (silA.x0 + silA.x1) / 2;
        dom = dominantColor(A, (i) => A.a[i] > 0.9 && Math.abs((i % w) - cx) < silA.w * 0.12 && i / w > wy0 && i / w < wy1);
        notes.push('没找到被刘海挡住的额头，肤色是从脸中间估的；不对的话可以手动选肤色。');
      }
      if (!dom) throw new Error('找不到脸（肤色）');
      skin = dom.color;
    }
    const skinLabA = lab(...skin);
    // How far is the nearest other big color from the skin? A tight palette (blonde hair
    // shadow next to peach skin) needs a tight tolerance, a contrasty one can be loose.
    let tol = opts.skinTolerance;
    if (!tol) {
      const palette = (X, minShare = 0.01) => {
        const groups = new Map();
        let total = 0;
        for (let i = 0; i < n; i++) {
          if (X.a[i] < 0.99) continue;
          const k = ((X.r[i] >> 4) << 8) | ((X.g[i] >> 4) << 4) | (X.b[i] >> 4);
          const g = groups.get(k) || [0, 0, 0, 0];
          g[0]++, (g[1] += X.r[i]), (g[2] += X.g[i]), (g[3] += X.b[i]);
          groups.set(k, g);
          total++;
        }
        return [...groups.values()].filter(([c]) => c >= total * minShare).map(([c, r, g, b]) => lab(r / c, g / c, b / c));
      };
      const dist = (c, o) => Math.hypot(c[0] - o[0], c[1] - o[1], c[2] - o[2]);
      const palA = palette(A);
      // ① may have a color ② doesn't (a white fringe over dark hair, next to pale skin): it counts
      // too, or it would be taken for skin in ①.
      // (Only light ones: darker ones in ① are the shade of the skin under the bangs, not hair.)
      const seenA = palette(A, 0.001); // (anything that's really in ②, even a little of it: an accessory)
      const palF = palette(F).filter((c) => c[0] > skinLabA[0] - 2 && !seenA.some((o) => dist(c, o) < 8));
      let dmin = Infinity;
      for (const c of palA.concat(palF)) {
        const d = dist(c, skinLabA);
        if (d >= 6 && d < dmin) dmin = d;
      }
      tol = Math.min(22, Math.max(9, 0.6 * dmin));
    }
    const tA = nonSkin(A, PA, skinLabA, tol);

    await step('找脸、耳朵和眼睛');
    const skinMaskA = mapMask(n, (i) => A.a[i] > 0.5 && tA[i] < 0.5);
    const { lab: lbS, comps: compsS } = label(skinMaskA, w, h);
    if (!compsS.length) throw new Error('图里没有肤色区域');
    // the face: the skin region the removed bangs uncovered (else the biggest one)
    const votes = new Float64Array(compsS.length + 1);
    for (let i = 0; i < n; i++) if (lbS[i] && diff[i] > 30 && diff[i] < 255) votes[lbS[i]]++;
    let faceId = 0;
    for (const c of compsS) if (!faceId || votes[c.id] > votes[faceId] || (votes[c.id] === votes[faceId] && c.area > compsS[faceId - 1].area)) faceId = c.id;
    const faceComp = compsS[faceId - 1];
    if (faceComp.area < n * 0.02) notes.push('脸的面积很小，识别可能不准；试试调整肤色。');
    const face = fillHoles(close(mapMask(n, (i) => lbS[i] === faceId), w, h, 6), w, h);
    const fb = bbox(face, w, h);
    const fcx = (fb.x0 + fb.x1) / 2;
    let fcy = 0, fmx = 0, fArea = 0;
    for (let i = 0; i < n; i++) if (face[i]) (fcy += (i / w) | 0), (fmx += i % w), fArea++;
    fcy /= fArea;
    fmx /= fArea;
    // ears: compact, plainly skin-colored blobs right beside the face (not hair strands that
    // happen to be close to the skin tone)
    const compDE = new Float64Array(compsS.length + 1);
    for (let i = 0; i < n; i++) if (lbS[i]) compDE[lbS[i]] += dE(PA, i, skinLabA);
    const ears = [];
    for (const c of compsS) {
      if (c.id === faceId || c.area < n * 0.0004 || c.area > n * 0.03) continue;
      const beside = c.cx < fb.x0 + 0.15 * fb.w || c.cx > fb.x1 - 0.15 * fb.w;
      const level = c.cy > fb.y0 + 0.3 * fb.h && c.cy < fb.y1;
      const gap = Math.max(fb.x0 - c.x1, c.x0 - fb.x1);
      const compact = c.area / ((c.x1 - c.x0) * (c.y1 - c.y0)) > 0.35;
      const plain = compDE[c.id] / c.area < 0.7 * tol; // (an ear may have some inner shading)
      if (beside && level && gap < 0.15 * fb.w && compact && plain) ears.push(c);
    }
    const earMask = mapMask(n, (i) => lbS[i] && ears.some((e) => e.id === lbS[i]));
    // An ear that ② uncovered right against the face is skin too and merges into the face mask.
    // It sticks out of the face's round outline: what an opening about an ear wide (0.1 × the
    // face width) takes off the side of the face, level with the ears, is such an ear.
    const earInMask = (() => {
      const round = open(face, w, h, Math.round(0.1 * fb.w));
      const { lab: lb, comps } = label(mapMask(n, (i) => face[i] && !round[i]), w, h);
      const keep = new Set();
      for (const c of comps) {
        const beside = c.cx < fb.x0 + 0.15 * fb.w || c.cx > fb.x1 - 0.15 * fb.w;
        const level = c.cy > fb.y0 + 0.3 * fb.h && c.cy < fb.y0 + 0.85 * fb.h;
        const compact = c.area / ((c.x1 - c.x0) * (c.y1 - c.y0)) > 0.35;
        if (c.area > n * 0.002 && beside && level && compact) keep.add(c.id);
      }
      return mapMask(n, (i) => keep.has(lb[i]));
    })();

    // eyes: a symmetric pair of non-skin blobs inside the face, as big and as dark as possible,
    // centered on the face (on cx)
    const findEyes = (feat, cx = fcx) => {
      const { lab: lbF, comps: compsF } = label(feat, w, h);
      const fde = new Float64Array(compsF.length + 1);
      for (let i = 0; i < n; i++) if (lbF[i]) fde[lbF[i]] += dE(PA, i, skinLabA);
      const cand = compsF.filter((c) => c.area > n * 0.0002 && c.cy < fb.y0 + 0.85 * fb.h);
      let pair = null;
      for (let i = 0; i < cand.length; i++)
        for (let j = i + 1; j < cand.length; j++) {
          const [p, q] = cand[i].cx < cand[j].cx ? [cand[i], cand[j]] : [cand[j], cand[i]];
          const ratio = Math.max(p.area, q.area) / Math.min(p.area, q.area);
          if (ratio > 2.2 || Math.abs(p.cy - q.cy) > 0.06 * fb.w) continue;
          if (Math.abs((p.cx + q.cx) / 2 - cx) > 0.08 * fb.w || q.cx - p.cx < 0.2 * fb.w) continue;
          const score = (p.area + q.area) * (fde[p.id] / p.area + fde[q.id] / q.area);
          if (!pair || score > pair.score) pair = { score, eyes: [p, q] };
        }
      return { pair, lbF };
    };
    const featLoose = () => mapMask(n, (i) => face[i] && !skinMaskA[i] && A.a[i] > 0.5);
    // Picture ② sometimes keeps faint see-through traces of the removed bangs; one that
    // touches an eye merges with it into one odd blob. Retry with clearly-not-skin pixels
    // only and thin bits opened away (the eye's soft rim comes back with eyeZone below).
    const featStrict = () => open(mapMask(n, (i) => face[i] && tA[i] > 0.9 && A.a[i] > 0.5), w, h, 1);
    let { pair, lbF } = findEyes(featLoose());
    if (!pair) ({ pair, lbF } = findEyes(featStrict()));
    // An ear that ② uncovered right against the face is skin too and merges into the face mask:
    // its bounding box then reaches out to the ear and its middle (fcx) is off to that side, so
    // the eyes look off-center. Retry around the face's center of mass, which an ear barely moves.
    if (!pair) ({ pair, lbF } = findEyes(featLoose(), fmx));
    if (!pair) ({ pair, lbF } = findEyes(featStrict(), fmx));
    if (!pair) notes.push('没认出眼睛，头像只会转头、眼睛不会单独动。');

    // eye sprites, and where to paint them out of the face
    let eyeCore = new Uint8Array(n);
    if (pair) {
      const ids = new Set(pair.eyes.map((e) => e.id));
      for (const e of pair.eyes) {
        // the blob + the highlights inside it
        const one = fillHoles(mapMask(n, (i) => lbF[i] === e.id), w, h);
        for (let i = 0; i < n; i++) if (one[i]) eyeCore[i] = 1;
      }
      void ids;
    }
    const eyeZone = dilate(eyeCore, w, h, 3); // includes the anti-aliased rim
    const eraseZone = dilate(eyeCore, w, h, 6);

    // A blush that touches hair picture ② left over the face edge falls out of the face mask
    // (it isn't skin and it isn't enclosed). It would stay in the back layer and leave a dark
    // hole beside it once the face slides on turning. Its partner on the other cheek, inside
    // the face, gives color and place: a blob of that color at the mirrored spot joins the face.
    if (pair) {
      const mx = (pair.eyes[0].cx + pair.eyes[1].cx) / 2;
      const my = (pair.eyes[0].cy + pair.eyes[1].cy) / 2;
      const blob = (c) => c.area > n * 0.0005 && c.area > 0.45 * (c.x1 - c.x0) * (c.y1 - c.y0);
      const inner = label(mapMask(n, (i) => face[i] && tA[i] > 0.5 && !eraseZone[i] && i / w > my), w, h);
      const marks = inner.comps.filter((c) => blob(c) && c.area < fArea * 0.03);
      const near = dilate(face, w, h, 2);
      for (const m of marks) {
        const col = dominantColor(A, (i) => inner.lab[i] === m.id);
        if (!col) continue;
        const mLab = lab(...col.color);
        const out = label(mapMask(n, (i) => !face[i] && A.a[i] > 0.99 && dE(PA, i, mLab) < 6), w, h);
        const touching = new Set();
        for (let i = 0; i < n; i++) if (out.lab[i] && near[i]) touching.add(out.lab[i]);
        for (const c of out.comps) {
          if (!touching.has(c.id) || !blob(c) || c.area > 2 * m.area || c.area < 0.25 * m.area) continue;
          if (Math.abs(c.cx - mx + (m.cx - mx)) > 0.06 * fb.w || Math.abs(c.cy - m.cy) > 0.06 * fb.w) continue;
          const add = dilate(mapMask(n, (i) => out.lab[i] === c.id), w, h, 2);
          for (let i = 0; i < n; i++) if (add[i] && A.a[i] > 0.5) face[i] = 1;
        }
      }
    }

    await step('拆出前发');
    const tF = nonSkin(F, PF, lab(...skin), tol);
    // hair colors: what A has around the face that isn't skin
    const hairPal = [];
    {
      const cnt = new Map();
      let total = 0;
      for (let i = 0; i < n; i++) {
        if (!(A.a[i] > 0.99 && tA[i] > 0.95 && !face[i] && !earMask[i])) continue;
        const k = ((A.r[i] >> 4) << 8) | ((A.g[i] >> 4) << 4) | (A.b[i] >> 4);
        cnt.set(k, (cnt.get(k) || 0) + 1);
        total++;
      }
      for (const [k, c] of cnt) if (c > total * 0.01) hairPal.push(lab(((k >> 8) & 15) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8));
    }
    const seenAHair = [];
    {
      const cnt = new Map();
      let total = 0;
      for (let i = 0; i < n; i++) {
        if (!(A.a[i] > 0.99 && tA[i] > 0.95 && !face[i] && !earMask[i])) continue;
        const k = ((A.r[i] >> 4) << 8) | ((A.g[i] >> 4) << 4) | (A.b[i] >> 4);
        cnt.set(k, (cnt.get(k) || 0) + 1);
        total++;
      }
      for (const [k, c] of cnt) if (c > total * 0.001) seenAHair.push(lab(((k >> 8) & 15) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8));
    }
    // ...and the hair colors only ① has (a white fringe over dark hair: ② shows the dark hair
    // under it, so A alone never has the white)
    {
      const cnt = new Map();
      let total = 0;
      for (let i = 0; i < n; i++) {
        if (!(F.a[i] > 0.99 && tF[i] > 0.95 && !face[i] && !earMask[i])) continue;
        const k = ((F.r[i] >> 4) << 8) | ((F.g[i] >> 4) << 4) | (F.b[i] >> 4);
        cnt.set(k, (cnt.get(k) || 0) + 1);
        total++;
      }
      for (const [k, c] of cnt) {
        if (c <= total * 0.01) continue;
        const l = lab(((k >> 8) & 15) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8);
        if (!hairPal.some((q) => Math.hypot(q[0] - l[0], q[1] - l[1], q[2] - l[2]) < 8) && !seenAHair.some((q) => Math.hypot(q[0] - l[0], q[1] - l[1], q[2] - l[2]) < 8)) hairPal.push(l);
      }
    }
    const hairLike = mapMask(n, (i) => F.a[i] > 0.5 && hairPal.some((c) => dE(PF, i, c) < 16));
    const nearHair = dilate(hairLike, w, h, 2);
    // Hair of F lying on A's face above the bottom of the eyes (and between their outer edges,
    // clear of the ears) is bangs even where A failed to remove it (a strand tip left nearly
    // as it was): otherwise that bit stays painted on the face and slides with it, cut off
    // from the rest of the strand.
    const ghostY = pair ? Math.max(pair.eyes[0].y1, pair.eyes[1].y1) : fb.y0 + 0.55 * fb.h;
    const onFace = (i) => pair && face[i] && i / w < ghostY && hairLike[i] && i % w >= pair.eyes[0].x0 && i % w < pair.eyes[1].x1;
    let front = mapMask(
      n,
      (i) =>
        tF[i] > 0.6 && F.a[i] > 0.5 && nearHair[i] &&
        (A.a[i] < 0.5 || tA[i] < 0.5 || diff[i] > 30 || onFace(i)) &&
        // around the eyes only hair itself: F's hair/eye antialiasing would leave a dark arc
        (eyeZone[i] ? hairLike[i] && diff[i] > 30 : true),
    );
    let front0 = front;
    front = close(open(front, w, h, 2), w, h, 3);
    {
      const { lab: lb, comps } = label(front, w, h);
      const ok = new Set(comps.filter((c) => c.area > n * 0.0012).map((c) => c.id));
      front = mapMask(n, (i) => ok.has(lb[i]));
    }
    // the darkest hair tone, painted under the face in the back layer
    let hairIdx = [];
    for (let i = 0; i < n; i++) if (A.a[i] > 0.99 && tA[i] > 0.95 && !face[i] && !earMask[i]) hairIdx.push(i);
    let dark;
    const mainHair = hairIdx.length > 100 ? dominantColor(A, (i) => A.a[i] > 0.99 && tA[i] > 0.95 && !face[i] && !earMask[i]) : null;
    if (mainHair) {
      const ml = lab(...mainHair.color);
      const own = hairIdx.filter((i) => dE(PA, i, ml) < 30); // that hair color and its shades
      if (own.length > 100) hairIdx = own;
    }
    if (hairIdx.length > 100) {
      const lum = (i) => 0.299 * A.r[i] + 0.587 * A.g[i] + 0.114 * A.b[i];
      hairIdx.sort((p, q) => lum(p) - lum(q));
      const sel = hairIdx.slice(0, Math.max(1, Math.floor(hairIdx.length * 0.15)));
      dark = [0, 1, 2].map((c) => median(sel.map((i) => [A.r, A.g, A.b][c][i])));
    } else dark = skin.map((c) => c * 0.35);
    // The darkest tone is shadow hair behind the rest (the head behind a lock, under the
    // jaw): it belongs to the back layer even where it lies next to a lock. Growing the hair
    // layer into it would make it swing along with the lock, with a copy left behind.
    const darkLab = lab(...dark);
    // (Only when the shadow tone is clearly apart from the main hair color: in dark hair the
    // two blur together and the rule would take half the hair out of the front layer.)
    const mainLab = mainHair ? lab(...mainHair.color) : null;
    const hasShadow = mainLab && Math.hypot(mainLab[0] - darkLab[0], mainLab[1] - darkLab[1], mainLab[2] - darkLab[2]) > 18;
    // Shadow hair under the jaw (below the face, between the locks) is the head's back hair:
    // image model ②'s edit often drops it along with the locks, which makes it look "changed"
    // = front hair, and it would swing with the locks. It stays in the back layer, which then
    // keeps F's pixels there.
    const underJaw = new Uint8Array(n);
    if (hasShadow) {
      const bottom = new Int32Array(w).fill(-1);
      let fx0 = w, fx1 = -1;
      for (let i = 0; i < n; i++)
        if (face[i]) {
          const x = i % w;
          bottom[x] = Math.max(bottom[x], (i / w) | 0);
          fx0 = Math.min(fx0, x), fx1 = Math.max(fx1, x);
        }
      const m = 0.12 * (fx1 - fx0); // the side locks hang outside this
      // below the face's lowest pixel in the column (nearest column outside the face's width)
      let chinY = 0, topY = h;
      for (let x = 0; x < w; x++) if (bottom[x] >= 0) chinY = Math.max(chinY, bottom[x]);
      for (let i = 0; i < n; i++) if (face[i]) { topY = (i / w) | 0; break; }
      // (also near the chin's lowest point: the dark edge along a lock beside the cheek is not it)
      const nearChin = chinY - 0.1 * (chinY - topY);
      const below = (i) => {
        const x = Math.min(fx1, Math.max(fx0, i % w));
        return bottom[x] >= 0 && i / w > bottom[x] && i / w > nearChin;
      };
      // Thick dark pieces only: the shading along a lock is a thin strip, and a curl's own dark
      // crescent is small; the pieces under the jaw are fat wedges. Opened to find them, then
      // grown back over the dark pixels attached to them (their tapering tips).
      const dark0 = mapMask(n, (i) => front0[i] && below(i) && dE(PF, i, darkLab) < 14);
      const r = Math.max(2, Math.round(4 * (w / 1024)));
      const { lab: lb, comps } = label(open(dark0, w, h, r), w, h);
      const take = new Set(comps.filter((c) => c.area > n * 0.0006 && c.cx > fx0 + m && c.cx < fx1 - m && c.x1 - c.x0 > 1.6 * (c.y1 - c.y0)).map((c) => c.id));
      if (take.size) {
        const fat = mapMask(n, (i) => take.has(lb[i]));
        const fatG = dilate(fat, w, h, r + 2);
        const core = mapMask(n, (i) => dark0[i] && fatG[i]);
        const grow = dilate(core, w, h, Math.max(2, Math.round(2 * (w / 1024))));
        // + its anti-aliased rim, but not the lock hair next to it
        for (let i = 0; i < n; i++) if (core[i] || (grow[i] && F.a[i] > 0.3 && dE(PF, i, mainLab) > 6)) underJaw[i] = 1;
      }
      if (underJaw.some((v) => v)) {
        front = mapMask(n, (i) => front[i] && !underJaw[i]);
        front0 = mapMask(n, (i) => front0[i] && !underJaw[i]);
      }
    }
    // Picture ③ recolored the front hair: whatever it changed (ΔE > 25) counts as recolored. It
    // has to cover most of the front hair, or it isn't the picture prompt ③ asks for.
    let recolored = null, recolorInfo = null;
    if (R) {
      const PR = labPlanes(R);
      const rec = mapMask(n, (i) => R.a[i] > 0.5 && F.a[i] > 0.5 && Math.hypot(PR.L[i] - PF.L[i], PR.A[i] - PF.A[i], PR.B[i] - PF.B[i]) > 25);
      let inF = 0, hit = 0;
      for (let i = 0; i < n; i++) if (front0[i] && F.a[i] > 0.99) inF++, (hit += rec[i]);
      const cover = inF ? hit / inF : 0;
      recolorInfo = { iou: Math.round(alR.iou * 1000) / 1000, cover: Math.round(cover * 1000) / 1000, added: 0, kept: 0, removed: 0 };
      if (cover < 0.6) notes.push('第三张图里的前发没有改色，没有用它（提示词 ③ 要在第一张图上把前发改成品红）。');
      else recolored = rec;
    }
    // Shading strokes on a lock: ② fills the place of a removed lock with the shadow tone (as
    // the prompt asks), so a stroke of that same tone on the lock looks unchanged and isn't
    // front hair: the lock is full of gaps, and the strokes stay behind when it swings. The two
    // pictures can't tell such a stroke from the head showing behind the lock; the shape can:
    // shadow the lock closes in around (a hole in it, or a crack narrower than about 20 px
    // with lock on both sides) is the lock's own. Wider shadow beside a lock is left alone,
    // unless picture ③ recolored it along with the lock: then it's the lock's too (touching
    // the lock, and below the top of the face: above it ③ tends to recolor the whole top of
    // the head, which ② keeps). Where ③ left a stroke in its own color, the next step takes
    // it out again.
    if (hasShadow) {
      const shade = (i) => F.a[i] > 0.99 && !front[i] && !underJaw[i] && !face[i] && !eyeZone[i] && dE(PF, i, darkLab) < 14;
      const closed = close(front, w, h, Math.round(10 * (w / 1024)));
      const filled = fillHoles(front, w, h);
      const { lab: lb, comps } = label(mapMask(n, (i) => filled[i] && !front[i]), w, h);
      const small = new Set(comps.filter((c) => c.area < n * 0.003).map((c) => c.id));
      const byShape = (i) => closed[i] || small.has(lb[i]);
      const byR = new Uint8Array(n);
      if (recolored) {
        const nextTo = dilate(front, w, h, 2);
        const { lab: lr, comps: cr } = label(mapMask(n, (i) => shade(i) && recolored[i] && i / w >= fb.y0), w, h);
        const touch = new Uint8Array(cr.length + 1);
        for (let i = 0; i < n; i++) if (lr[i] && nextTo[i]) touch[lr[i]] = 1;
        for (let i = 0; i < n; i++) if (lr[i] && touch[lr[i]]) byR[i] = 1;
      }
      const strokes = mapMask(n, (i) => shade(i) && (byShape(i) || byR[i]));
      if (recolorInfo) for (let i = 0; i < n; i++) if (strokes[i] && byR[i] && !byShape(i)) recolorInfo.added++;
      front = mapMask(n, (i) => front[i] || strokes[i]);
    }
    // ③ also shows lock hair that ② kept: beside the face, ② sometimes takes the outer part of a
    // lock for the head's outline and leaves it, so only the rest of the lock swings and the bangs
    // layer has a piece missing. Hair ③ recolored, touching the lock, below the top of the face
    // and beside it, joins the lock (solid pieces only, as below). Behind it the back layer gets
    // what ② should have drawn there, the hair's shadow tone; with the hair left in the back
    // layer, a copy of it would stay behind when the lock swings. Not above the face (face
    // further down the same column): that's the hairline, which doesn't move apart from the back
    // hair when turning, and taking it would only cut the hair layer off along the top of the face.
    const keptLock = new Uint8Array(n);
    if (recolored) {
      const faceLow = new Int32Array(w).fill(-1);
      for (let i = 0; i < n; i++) if (face[i]) faceLow[i % w] = Math.max(faceLow[i % w], (i / w) | 0);
      const cand = mapMask(n, (i) => recolored[i] && !front[i] && F.a[i] > 0.99 && A.a[i] > 0.5 && tF[i] > 0.5 && !face[i] && !underJaw[i] && !eyeZone[i] && i / w >= fb.y0 && (i / w | 0) > faceLow[i % w]);
      const r = Math.max(2, Math.round(2 * (w / 1024)));
      const { lab: lb, comps } = label(open(cand, w, h, r), w, h);
      const nextTo = dilate(front, w, h, r + 2);
      const touch = new Uint8Array(comps.length + 1);
      for (let i = 0; i < n; i++) if (lb[i] && nextTo[i]) touch[lb[i]] = 1;
      const keep = new Set(comps.filter((c) => c.area > n * 0.0003 && touch[c.id]).map((c) => c.id));
      if (keep.size) {
        // (grown back over the thin tips the opening shaved off)
        const near = dilate(mapMask(n, (i) => keep.has(lb[i])), w, h, Math.round(10 * (w / 1024)));
        for (let i = 0; i < n; i++) if (cand[i] && near[i]) keptLock[i] = 1;
        for (let i = 0; i < n; i++) if (keptLock[i]) recolorInfo.kept++;
        front = mapMask(n, (i) => front[i] || keptLock[i]);
      }
    }
    // ③ also says which hair next to a lock is NOT front hair: what it left in its own color. ②
    // often takes a strand of the back hair along with a lock (it's then "changed" = front);
    // such a strand goes back to the back layer, from F, and the hair layer doesn't grow into
    // back hair ③ left alone either (it would swing with the lock and leave its copy behind).
    // Below the top of the face only (see above), and only solid pieces: ③'s recolor doesn't
    // follow F's edges pixel for pixel.
    const backR = new Uint8Array(n), notLock = new Uint8Array(n);
    if (recolored) {
      for (let i = 0; i < n; i++) backR[i] = R.a[i] > 0.5 && !recolored[i] && F.a[i] > 0.99 && tF[i] > 0.5 && !face[i] && i / w >= fb.y0 ? 1 : 0;
      const cand = mapMask(n, (i) => backR[i] && front[i]);
      const r = Math.max(2, Math.round(2 * (w / 1024)));
      const { lab: lb, comps } = label(open(cand, w, h, r), w, h);
      const keep = new Set(comps.filter((c) => c.area > n * 0.0003).map((c) => c.id));
      if (keep.size) {
        // (grown back over the thin tips the opening shaved off)
        const near = dilate(mapMask(n, (i) => keep.has(lb[i])), w, h, Math.round(10 * (w / 1024)));
        for (let i = 0; i < n; i++) if (cand[i] && near[i]) notLock[i] = 1;
        // + its antialiased outline (left in the hair layer, it's a thin line that swings away)
        const rim = dilate(notLock, w, h, 3);
        for (let i = 0; i < n; i++) if (rim[i] && !notLock[i] && F.a[i] > 0.02 && !recolored[i] && !face[i]) notLock[i] = backR[i] = 1;
        for (let i = 0; i < n; i++) if (notLock[i] && front[i]) recolorInfo.removed++;
        front = mapMask(n, (i) => front[i] && !notLock[i]);
        front0 = mapMask(n, (i) => front0[i] && !notLock[i]);
      }
      // The hair ③ left alone includes its antialiased outline against the background: the ring
      // below would otherwise crawl along that 1-2 px edge and leave a thin line in the hair layer
      // that swings away with the lock.
      const nearB = dilate(backR, w, h, 3);
      for (let i = 0; i < n; i++)
        if (nearB[i] && !backR[i] && F.a[i] > 0.02 && F.a[i] <= 0.99 && !recolored[i] && !front[i] && !face[i] && i / w >= fb.y0) backR[i] = 1;
    }
    const shadowHair = mapMask(n, (i) => hasShadow && F.a[i] > 0.5 && !front[i] && dE(PF, i, darkLab) < 14);
    // grow into the hair around it (identical in F and A, so invisible at rest)
    const reach = Math.round(30 * (w / 1024));
    let grown = mapMask(n, (i) => F.a[i] > 0.3 && tF[i] > 0.02 && !shadowHair[i] && !underJaw[i] && !backR[i] && (eyeZone[i] ? hairLike[i] : nearHair[i]));
    {
      const near = dilate(front, w, h, reach);
      grown = mapMask(n, (i) => grown[i] && near[i]);
      const { lab: lb } = label(grown, w, h);
      const ok = new Set();
      for (let i = 0; i < n; i++) if (front[i] && lb[i]) ok.add(lb[i]);
      grown = mapMask(n, (i) => ok.has(lb[i]));
    }
    // Soften the edge where the grown region cuts through hair, but not where the hair ends
    // against the background (F's own antialiasing is already there): feathering that too
    // would fade thin lock tips out of this layer, leaving them behind in the back layer.
    // (Nor where ③ draws the line: the back layer has F's hair right there, see below.)
    const feather = blur(Float32Array.from(grown, (g, i) => (g || F.a[i] < 0.3 || backR[i] ? 1 : 0)), w, h, 2);
    const frontA = new Float32Array(n);
    for (let i = 0; i < n; i++) frontA[i] = grown[i] ? tF[i] * clamp01(feather[i] * 2 - 0.5) * F.a[i] : 0;
    // The strip of hair outside each ear is head silhouette, not lock: keep it in the back
    // layer, or it would slide across the ear when the locks move.
    // (Not for an ear merged into the face: ② removed the hair over such an ear along with the
    // locks, so the back layer has the ear there, and the cut hair would be gone even at rest.)
    if (ears.length) {
      const cut = new Float32Array(n);
      for (const e of ears) {
        const cx = Math.round((e.x0 + e.x1) / 2);
        for (let y = Math.max(0, e.y0 - 6); y < Math.min(h, e.y1 + 6); y++)
          for (let x = 0; x < w; x++) if (e.cx < fcx ? x < cx : x >= cx) cut[y * w + x] = 1;
      }
      const soft = blur(cut, w, h, 2);
      for (let i = 0; i < n; i++) frontA[i] *= 1 - soft[i];
    }
    let frontPx = 0;
    for (let i = 0; i < n; i++) {
      if (frontA[i] < 0.08) frontA[i] = 0;
      else frontPx++;
    }
    if (frontPx < n * 0.005) notes.push('几乎没找到前发（刘海）：第二张图可能没把刘海去掉，转头时就没有刘海的层次感。');

    await step('拆出后发、脸和眼睛');

    // Outline decontamination: the last pixels before the background carry its tint; take
    // the color of the nearest solid pixel of the same material instead (flat-colored art).
    const decontaminate = (img, t) => {
      const solid = erode(mapMask(n, (i) => img.a[i] >= 0.99), w, h, 6);
      const band = mapMask(n, (i) => img.a[i] > 0 && !solid[i]);
      const nearSoft = dilate(mapMask(n, (i) => img.a[i] < 0.99), w, h, 7);
      for (const [cls, pure] of [
        [(i) => t[i] > 0.5, (i) => t[i] > 0.95],
        [(i) => t[i] <= 0.5, (i) => t[i] < 0.05],
      ]) {
        const src = mapMask(n, (i) => solid[i] && pure(i));
        const { d2, near } = edt(src, w, h);
        for (let i = 0; i < n; i++) {
          if (!band[i] || !nearSoft[i] || !cls(i) || d2[i] > 400) continue;
          const j = near[i];
          img.r[i] = img.r[j];
          img.g[i] = img.g[j];
          img.b[i] = img.b[j];
        }
      }
    };
    if (A.bg) decontaminate(A, tA);
    if (F.bg) decontaminate(F, tF);

    // The back layer copies F everywhere except under the front hair (+ its soft rim): what
    // the edit changed elsewhere (it often touches up the whole picture a little) must not
    // change the rest pose. Under the front hair it needs A: that's what turning uncovers.
    // "Front hair" here includes the thin tips the cleanup (open) shaved off the mask but the
    // hair layer still has: left in the back layer they show as dots and outlines when the
    // locks swing away.
    const lockCore = mapMask(n, (i) => front[i] || (front0[i] && grown[i]));
    const wA = blur(Float32Array.from(dilate(lockCore, w, h, 3)), w, h, 1);
    // And wherever A is background near the hair layer (its soft rim, the faint ends of lock
    // tips too green-tinted to pass as hair), the back layer has nothing either: what F has
    // there and A doesn't is front hair by definition. At rest the hair layer covers it.
    {
      const hairNear = dilate(mapMask(n, (i) => frontA[i] > 0), w, h, Math.round(16 * (w / 1024)));
      for (let i = 0; i < n; i++) if (hairNear[i] && A.a[i] < 0.5 && !underJaw[i] && !notLock[i]) wA[i] = 1;
      for (let i = 0; i < n; i++) if (underJaw[i]) wA[i] = 0;
    }
    // What ③ gave back to the back hair is F's, right up to the lock's edge.
    for (let i = 0; i < n; i++) if (notLock[i]) wA[i] = 0;
    // Likewise the face: F's own pixels wherever F shows plain skin, A's under the bangs.
    const skinF = dominantColor(F, (i) => face[i] && F.a[i] > 0.99 && tF[i] < 0.05);
    const sameSkin = skinF && Math.hypot(...lab(...skinF.color).map((v, j) => v - skinLabA[j])) < 4;
    // "same" can still be a couple of ΔE apart: shift A's skin onto F's so the parts taken
    // from A (under the bangs, where the eyes were) don't show as a faint patch
    const skinShift = sameSkin ? skinF.color.map((c, k) => c - skin[k]) : [0, 0, 0];
    // Hair clips and other small accessories pinned on the bangs: ② keeps them (they aren't
    // hair), now partly over the uncovered forehead, so they aren't front hair and the back
    // layer would carry them: turning, they'd slide under the face and get cut off. In ① they
    // sit on top of the bangs, so they go into the front hair layer; the face goes on as skin
    // under them and the back layer gets the hair around them.
    const clip = new Uint8Array(n);
    {
      const nearFace = dilate(mapMask(n, (i) => face[i] || earMask[i]), w, h, 3);
      const onBangs = dilate(front, w, h, 3);
      const cand = mapMask(n, (i) => F.a[i] > 0.99 && A.a[i] > 0.99 && diff[i] < 30 && tF[i] > 0.5 && tA[i] > 0.5 && !hairLike[i] && !face[i]);
      const { lab: lb, comps } = label(cand, w, h);
      const byFace = new Uint8Array(comps.length + 1), byBangs = new Uint8Array(comps.length + 1);
      for (let i = 0; i < n; i++) if (lb[i]) (byFace[lb[i]] |= nearFace[i]), (byBangs[lb[i]] |= onBangs[i]);
      // small, above the bottom of the eyes (not an earring), touching both the face and the bangs
      const keep = new Set(comps.filter((c) => c.area > n * 0.0003 && c.area < n * 0.01 && c.cy < ghostY && byFace[c.id] && byBangs[c.id]).map((c) => c.id));
      if (keep.size) {
        // with what it encloses (a star's inside may be close to the hair color) and its soft edge
        const m = dilate(fillHoles(mapMask(n, (i) => keep.has(lb[i])), w, h), w, h, 1);
        for (let i = 0; i < n; i++) clip[i] = m[i] && F.a[i] > 0.02 ? 1 : 0;
      }
    }
    // the part of it over the face: where the face's outline, rounded over the clip, runs
    const faceRound = close(mapMask(n, (i) => face[i] || earMask[i]), w, h, Math.round(0.06 * fb.w));
    const clipFace = mapMask(n, (i) => clip[i] && faceRound[i]);
    const faceAll = mapMask(n, (i) => face[i] || earMask[i] || clipFace[i]);
    const faceIn = erode(faceAll, w, h, 1);
    const faceNear = dilate(faceAll, w, h, 2);
    // Under the removed bangs (F has hair there) and above the bottom of the eyes, A should be
    // plain skin; image models sometimes leave faint see-through strands there instead (and
    // their darker edge lines), or a strand tip left as it was. Painted over with skin where
    // A differs or the front hair layer has the strand; the eyes stay, and so do eyebrows
    // (bangs hide them in F): solid, wider than tall and mirrored across the face, which
    // leftover strands are not.
    const brows = new Uint8Array(n);
    if (pair) {
      const mx = (pair.eyes[0].cx + pair.eyes[1].cx) / 2;
      const { lab: lb, comps } = label(open(mapMask(n, (i) => faceIn[i] && tA[i] > 0.5 && !eraseZone[i] && i / w < ghostY), w, h, 1), w, h);
      const solid = new Float64Array(comps.length + 1);
      for (let i = 0; i < n; i++) if (lb[i]) solid[lb[i]] += tA[i];
      const cand = comps.filter((c) => c.area > n * 0.0003 && solid[c.id] > 0.7 * c.area && c.x1 - c.x0 > 1.3 * (c.y1 - c.y0));
      const ok = new Set();
      for (const p of cand)
        for (const q of cand)
          if (p.cx < mx && q.cx > mx && Math.abs(p.cx + q.cx - 2 * mx) < 0.06 * fb.w && Math.abs(p.cy - q.cy) < 0.04 * fb.w && Math.max(p.area, q.area) < 2 * Math.min(p.area, q.area))
            ok.add(p.id), ok.add(q.id);
      if (ok.size) {
        const grow = dilate(mapMask(n, (i) => ok.has(lb[i])), w, h, 3);
        for (let i = 0; i < n; i++) brows[i] = grow[i];
      }
    }
    const ghost = mapMask(
      n,
      (i) => faceIn[i] && !eraseZone[i] && !brows[i] && i / w < ghostY && diff[i] < 255 && ((tF[i] > 0.5 && diff[i] > 20) || frontA[i] > 0),
    );
    let ghostArea = 0;
    for (let i = 0; i < n; i++) if (ghost[i] && tA[i] > 0.12) ghostArea++;
    if (ghostArea > fArea * 0.01) notes.push('第二张图的额头上还留着半透明的刘海痕迹，已经抹成肤色；效果不好的话让 AI 重画第二张。');
    // The outer rim of the face that the bangs hid in ① takes the hair's color: when the bangs
    // slide off it on turning, a hair-colored rim shows instead of a thin line of skin.
    // Not on the ears: ② shows the whole ear, and a lock in front of it in ① would otherwise
    // leave a patch of hair color stuck on the ear once it slides off. Nor right next to them,
    // where the rim along the face would end in a hook over the top of the ear.
    const inner = erode(faceAll, w, h, Math.round(14 * (w / 1024)));
    const earZone = dilate(mapMask(n, (i) => earMask[i] || earInMask[i]), w, h, Math.round(16 * (w / 1024)));
    const rim = mapMask(n, (i) => faceNear[i] && !inner[i] && frontA[i] > 0.5 && hairLike[i] && F.a[i] > 0.99 && !eraseZone[i] && !earZone[i]);
    const layer = () => ({ r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) });
    const back = layer(), faceL = layer(), hair = layer(), eyes = layer();
    // Behind the face the back layer is hair (dark tone) up top, but toward the chin it turns
    // into shaded skin: looking up shows the underside of the jaw / the neck there, not hair.
    const neck = skin.map((c) => c * 0.72);
    const behind = (y) => {
      const k = smoothstep(fb.y0 + 0.6 * fb.h, fb.y0 + 0.9 * fb.h, y);
      return [0, 1, 2].map((c) => dark[c] * (1 - k) + neck[c] * k);
    };
    for (let i = 0; i < n; i++) {
      const t = tA[i];
      // back: the whole head; skin (and the face with its features) becomes dark hair
      const wa = wA[i], wf = 1 - wa;
      back.a[i] = wf * F.a[i] + wa * A.a[i];
      if (faceIn[i]) {
        const c = behind((i / w) | 0);
        back.r[i] = c[0];
        back.g[i] = c[1];
        back.b[i] = c[2];
      } else if (back.a[i] > 0) {
        // premultiplied mix of F and A, each with its skin turned into the tone behind it
        const c = behind((i / w) | 0);
        const pf = wf * F.a[i], pa = wa * A.a[i], sf = 1 - tF[i];
        back.r[i] = (pf * (F.r[i] + sf * (c[0] - skin[0])) + pa * (A.r[i] + (1 - t) * (c[0] - skin[0]))) / back.a[i];
        back.g[i] = (pf * (F.g[i] + sf * (c[1] - skin[1])) + pa * (A.g[i] + (1 - t) * (c[1] - skin[1]))) / back.a[i];
        back.b[i] = (pf * (F.b[i] + sf * (c[2] - skin[2])) + pa * (A.b[i] + (1 - t) * (c[2] - skin[2]))) / back.a[i];
      }
      // behind the lock hair ② kept (keptLock above): the shadow tone ② should have drawn there
      if (keptLock[i]) {
        back.r[i] = dark[0];
        back.g[i] = dark[1];
        back.b[i] = dark[2];
      }
      // face: face + ears; the soft border unmixed against the dark hair behind it — except
      // where the face meets the background (the chin): the keying already took the
      // background out there, and unmixing again against hair would leave a light rim.
      if (faceNear[i]) {
        const open = !faceIn[i] && A.a[i] < 0.98 && t < 0.5;
        const fa = faceIn[i] || open ? 1 : 1 - t;
        faceL.a[i] = fa * A.a[i] >= 0.04 ? fa * A.a[i] : 0;
        if (faceIn[i]) {
          const useF = sameSkin && F.a[i] > 0.99 && tF[i] < 0.03 && !eraseZone[i];
          const src = useF ? F : A;
          const s = useF ? 0 : 1 - t;
          faceL.r[i] = src.r[i] + s * skinShift[0];
          faceL.g[i] = src.g[i] + s * skinShift[1];
          faceL.b[i] = src.b[i] + s * skinShift[2];
          if (rim[i]) {
            faceL.r[i] = F.r[i];
            faceL.g[i] = F.g[i];
            faceL.b[i] = F.b[i];
          } else if (!useF && ghost[i]) {
            // a see-through trace of the removed bangs that picture ② kept → plain skin
            const k = smoothstep(0.03, 0.12, t);
            faceL.r[i] += k * (skin[0] + skinShift[0] - faceL.r[i]);
            faceL.g[i] += k * (skin[1] + skinShift[1] - faceL.g[i]);
            faceL.b[i] += k * (skin[2] + skinShift[2] - faceL.b[i]);
          }
        } else if (rim[i]) {
          faceL.r[i] = F.r[i];
          faceL.g[i] = F.g[i];
          faceL.b[i] = F.b[i];
        } else if (open) {
          const k = clamp01(t * 2); // a remaining tint pulls toward the plain skin color
          faceL.r[i] = A.r[i] * (1 - k) + skin[0] * k;
          faceL.g[i] = A.g[i] * (1 - k) + skin[1] * k;
          faceL.b[i] = A.b[i] * (1 - k) + skin[2] * k;
        } else {
          const tt = Math.min(t, 0.95);
          faceL.r[i] = (A.r[i] - tt * dark[0]) / (1 - tt);
          faceL.g[i] = (A.g[i] - tt * dark[1]) / (1 - tt);
          faceL.b[i] = (A.b[i] - tt * dark[2]) / (1 - tt);
        }
      }
      // front hair: unmixed against the skin under it
      if (frontA[i] > 0) {
        const tt = Math.max(tF[i], 0.05);
        hair.a[i] = frontA[i];
        hair.r[i] = (F.r[i] - (1 - tt) * skin[0]) / tt;
        hair.g[i] = (F.g[i] - (1 - tt) * skin[1]) / tt;
        hair.b[i] = (F.b[i] - (1 - tt) * skin[2]) / tt;
      }
      // eyes: the blob is solid, its rim is a mix with the skin around it
      if (eyeZone[i] && face[i]) {
        const ea = eyeCore[i] ? 1 : t;
        if (ea > 0.02) {
          eyes.a[i] = ea;
          const tt = Math.max(ea, 0.05);
          eyes.r[i] = (A.r[i] - (1 - tt) * skin[0]) / tt;
          eyes.g[i] = (A.g[i] - (1 - tt) * skin[1]) / tt;
          eyes.b[i] = (A.b[i] - (1 - tt) * skin[2]) / tt;
        }
      }
    }
    // paint the eyes out of the face with the colors around them (big chibi eyes can be
    // 100+ px across, so the fill has to reach their middle)
    if (pair) {
      const ring = mapMask(n, (i) => face[i] && !eraseZone[i] && skinMaskA[i]);
      const { near, d2 } = edt(ring, w, h);
      const far = (0.2 * w) ** 2;
      for (let i = 0; i < n; i++)
        if (eraseZone[i] && face[i] && d2[i] < far) {
          const j = near[i]; // (the face layer's own color there, i.e. after the skin shift)
          faceL.r[i] = faceL.r[j];
          faceL.g[i] = faceL.g[j];
          faceL.b[i] = faceL.b[j];
        }
      // nearest-pixel fill leaves radial streaks (the ring isn't perfectly flat): soften it,
      // weighting by the face so nothing from outside bleeds in. Only around the eyes.
      const zb = bbox(eraseZone, w, h);
      const pad = 20;
      const bx0 = Math.max(0, zb.x0 - pad), by0 = Math.max(0, zb.y0 - pad);
      const bw = Math.min(w, zb.x1 + pad) - bx0, bh = Math.min(h, zb.y1 + pad) - by0;
      const crop = (get) => {
        const out = new Float32Array(bw * bh);
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) out[y * bw + x] = get((by0 + y) * w + bx0 + x);
        return out;
      };
      const wt = crop((i) => (faceIn[i] ? 1 : 0));
      const bwt = blur(wt, bw, bh, 5);
      const chans = ['r', 'g', 'b'].map((c) => blur(crop((i) => (faceIn[i] ? faceL[c][i] : 0)), bw, bh, 5));
      for (let y = 0; y < bh; y++)
        for (let x = 0; x < bw; x++) {
          const i = (by0 + y) * w + bx0 + x, k = y * bw + x;
          if (!(eraseZone[i] && faceIn[i]) || bwt[k] < 1e-3) continue;
          faceL.r[i] = chans[0][k] / bwt[k];
          faceL.g[i] = chans[1][k] / bwt[k];
          faceL.b[i] = chans[2][k] / bwt[k];
        }
    }
    // the clips (see above): on top, exactly as in ①; skin under them on the face; the hair
    // around them in the back layer
    if (clip.some((v) => v)) {
      const { near } = edt(mapMask(n, (i) => !clip[i] && !faceIn[i] && back.a[i] > 0.5), w, h);
      for (let i = 0; i < n; i++) {
        if (!clip[i]) continue;
        hair.a[i] = F.a[i];
        hair.r[i] = F.r[i];
        hair.g[i] = F.g[i];
        hair.b[i] = F.b[i];
        if (clipFace[i]) {
          faceL.a[i] = 1;
          faceL.r[i] = skin[0] + skinShift[0];
          faceL.g[i] = skin[1] + skinShift[1];
          faceL.b[i] = skin[2] + skinShift[2];
        }
        if (!faceIn[i]) {
          const j = near[i];
          back.r[i] = back.r[j];
          back.g[i] = back.g[j];
          back.b[i] = back.b[j];
        }
      }
    }

    await step('生成贴图');
    const all = mapMask(n, (i) => F.a[i] > 0.5 || A.a[i] > 0.5);
    const cb = bbox(all, w, h);
    const side = Math.max(cb.w, cb.h) / FILL;
    const x0 = (cb.x0 + cb.x1) / 2 - side / 2;
    const y0 = (cb.y0 + cb.y1) / 2 - side / 2;
    const encode = (L, quality = 0.92) => {
      const id = new ImageData(w, h);
      for (let i = 0; i < n; i++) {
        id.data[i * 4] = L.r[i];
        id.data[i * 4 + 1] = L.g[i];
        id.data[i * 4 + 2] = L.b[i];
        id.data[i * 4 + 3] = Math.round(clamp01(L.a[i]) * 255);
      }
      const src = canvas(w, h);
      src.getContext('2d').putImageData(id, 0, 0);
      const out = canvas(OUT, OUT);
      const ctx = out.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      const k = OUT / side;
      ctx.drawImage(src, -x0 * k, -y0 * k, w * k, h * k);
      const url = out.toDataURL('image/webp', quality);
      return url.startsWith('data:image/webp') ? url : out.toDataURL('image/png');
    };
    const layers = {
      back: encode(back),
      face: encode(faceL),
      hair: encode(hair),
      eyes: pair ? encode(eyes, 0.95) : null,
      flat: encode(F, 0.9),
    };

    await step('计算头型参数');
    const U = (x) => (x - x0) / side; // working px → UV
    const V = (y) => (y - y0) / side;
    const D = (d) => d / side;
    const sk = fitSkull(A.a, w, fcx, fcy, fb.w);
    const head = { x: U(sk.cx), y: V(sk.cy), rx: D(sk.rx), ry: D(sk.ry) };
    head.depth = +(0.87 * head.rx).toFixed(4);
    head.profile = 0.8;
    const fUV = { x0: U(fb.x0), x1: U(fb.x1), y0: V(fb.y0), y1: V(fb.y1), cx: U(fcx) };
    const bumps = [
      // the face sits on the front of the head like a mask, so the jaw turns with it
      { x: fUV.cx, y: head.y + 0.23 * head.ry, rx: 1.09 * head.rx, ry: 1.17 * head.ry, depth: 1.03 * head.depth, power: 1, mode: 'max' },
      { x: fUV.cx, y: fUV.y1 - 0.49 * head.ry, r: 0.82 * head.rx, depth: 0.082 * head.rx, mode: 'add' }, // mochi cheeks
    ];
    // protrusions (bun, tails, ears of a hat…) get a lump of their own
    {
      const out = mapMask(n, (i) => {
        if (A.a[i] < 0.5) return false;
        const ex = ((i % w) - sk.cx) / (sk.rx * 1.04), ey = ((i / w) | 0) - sk.cy;
        return ex * ex + (ey / (sk.ry * 1.04)) ** 2 > 1;
      });
      const { comps } = label(out, w, h);
      const ell = Math.PI * sk.rx * sk.ry;
      for (const c of comps.filter((c) => c.area > ell * 0.03).sort((p, q) => q.area - p.area).slice(0, 4)) {
        const r = 1.6 * Math.sqrt(c.area / Math.PI);
        bumps.push({ x: U(c.cx), y: V(c.cy), r: D(r), depth: D(0.4 * r), mode: 'max' });
      }
    }
    // The face width, measured low on the cheeks (~0.94 of the full width) because the bbox may
    // include ears that touch the face.
    let fw = fb.w;
    {
      const y = Math.round(fb.y0 + 0.8 * fb.h);
      let a = w, b = -1;
      for (let x = 0; x < w; x++) if (face[y * w + x]) (a = Math.min(a, x)), (b = x);
      if (b >= a) fw = Math.min(fb.w, (b - a + 1) / 0.94);
    }
    // Size in the box: the texture is fitted to the larger side of the whole drawing (FILL), so
    // wide or tall hair leaves a smaller face than Rin's, and side by side in a list the faces
    // don't match. Zoom the drawing (rig.zoom, done in the renderer) to Rin's face width; leave
    // it within 4%, and never past the box (the drawing's larger side at most the box's width).
    const faceUV = D(fw);
    const want = FACE_TARGET / Math.max(faceUV, 1e-4);
    const zoom = Math.abs(want - 1) < 0.04 ? 1 : Math.min(Math.max(want, 0.8), 1.35);
    // eyes
    let eyeRig = null, eyeY = null, eyeH = null, eyeL = null, eyeR = null, eyeMeta = null;
    if (pair) {
      const [p, q] = pair.eyes;
      const ew = D((p.x1 - p.x0 + q.x1 - q.x0) / 2);
      eyeH = D((p.y1 - p.y0 + q.y1 - q.y0) / 2);
      eyeY = V((p.cy + q.cy) / 2);
      eyeL = U(p.cx);
      eyeR = U(q.cx);
      // How far the eyes may wander inside the face: about Rin's range (±0.0175 UV on a face
      // ~0.6 wide; twice that ran the far eye under the side hair when looking far left /
      // right). Small bot eyes still get to move that much; big detailed eyes are held to a
      // quarter of their width beyond that.
      const xr = Math.min(Math.max(0.225 * ew, 0.0275 * D(fb.w)), 0.035 * D(fb.w));
      // Size: image models tend to draw the eyes smaller than asked. Grow them (about their
      // centers, in the renderer) to Rin's proportions: eye √(width·height) ≈ 0.19 of the face
      // width (fw, above). Never shrink, at most 1.4×, and leave eyes within 5% of that alone.
      const ewF = (p.x1 - p.x0 + q.x1 - q.x0) / 2 / fw, ehF = (p.y1 - p.y0 + q.y1 - q.y0) / 2 / fw;
      const grow = EYE_TARGET / Math.sqrt(ewF * ehF);
      const scale = grow < 1.05 ? 1 : Math.min(grow, 1.4);
      const r3 = (v) => Math.round(v * 1e3) / 1e3;
      eyeMeta = { w: r3(ewF), h: r3(ehF), gap: r3((q.cx - p.cx) / fw), scale: r3(scale) };
      // Color: for one and the same prompt the model drew the eyes anywhere from L* 48 to 64
      // (pastel), and on tan skin a "keep the hue" amber nearly vanished. Like Rin's (L* 41 on
      // skin of 96) they should read clearly on the skin: eyes lighter than min(52, skin L* − 35)
      // are darkened to it by scaling the color (rig.eyes.light, done in the renderer). Never
      // lightened automatically: scaling a dark color up turns it muddy (dark brown → red-brown)
      // and dark eyes can be the character's; the maker's slider does that by hand. Only for
      // solid eyes: detailed ones (whites, highlights) are left alone.
      // Eyes of two colors (heterochromia) are measured, darkened and recolorable each on its
      // own: then meta.eyes.color / L / light and rig.eyes.light are pairs [left, right].
      let light = 1;
      {
        const all = [[], [], []], side = [[[], [], []], [[], [], []]];
        const mid = (p.cx + q.cx) / 2;
        for (let i = 0; i < n; i++)
          if (eyeCore[i] && A.a[i] > 0.99)
            for (const [k, v] of [A.r[i], A.g[i], A.b[i]].entries()) all[k].push(v), side[i % w < mid ? 0 : 1][k].push(v);
        // the median color, and whether the eye is one solid color (> 80% within ΔE 12 of it)
        const measure = ([rs, gs, bs]) => {
          const rgb = [median(rs), median(gs), median(bs)];
          const c = lab(...rgb);
          let same = 0;
          for (let k = 0; k < rs.length; k++) if (Math.hypot(...lab(rs[k], gs[k], bs[k]).map((v, j) => v - c[j])) < 12) same++;
          return { rgb, c, solid: rs.length > 0 && same / rs.length > 0.8 };
        };
        const hi = Math.min(52, skinLabA[0] - 35);
        const darken = ({ rgb, c, solid }) => {
          if (!solid || c[0] <= hi + 2) return 1;
          const L = (k) => lab(...rgb.map((v) => v * k))[0];
          let a = 0.2, b = 1;
          for (let it = 0; it < 30; it++) {
            const m = (a + b) / 2;
            if (L(m) < hi) a = m;
            else b = m;
          }
          return (a + b) / 2;
        };
        const both = measure(all);
        const each = both.solid ? null : side.map(measure);
        // two colors: each eye solid, but not both together, and the two clearly apart
        if (each && each.every((e) => e.solid) && Math.hypot(...each[0].c.map((v, j) => v - each[1].c[j])) > 12) {
          const ls = each.map(darken);
          if (ls.some((l) => l !== 1)) light = ls;
          eyeMeta.color = each.map((e) => e.rgb.map(Math.round));
          eyeMeta.L = each.map((e) => Math.round(e.c[0]));
          eyeMeta.light = ls.map(r3);
          eyeMeta.solid = true;
        } else {
          light = darken(both);
          eyeMeta.color = both.rgb.map(Math.round);
          eyeMeta.L = Math.round(both.c[0]);
          eyeMeta.light = r3(light);
          eyeMeta.solid = both.solid; // false: whites / highlights, so a single replacement color would flatten them
        }
      }
      eyeRig = {
        mode: 'sprite', perDeg: xr / 29, x: [-xr, xr], y: [-0.72 * xr, 0.63 * xr],
        at: [eyeL, eyeR, eyeY], scale,
        ...(light !== 1 ? { light } : {}),
      };
    }
    // side locks: front hair outside the eyes hangs from about the top of the eyes down
    const fH = fUV.y1 - fUV.y0, fW = fUV.x1 - fUV.x0;
    const root = eyeY != null ? eyeY - 0.82 * eyeH : fUV.y0 + 0.33 * fH;
    const full = eyeY != null ? eyeY + 0.2 * eyeH : fUV.y0 + 0.58 * fH;
    let lx0 = eyeL != null ? eyeL - 0.1 * (eyeR - eyeL) : fUV.cx - 0.25 * fW;
    let lx1 = eyeR != null ? eyeR + 0.1 * (eyeR - eyeL) : fUV.cx + 0.25 * fW;
    // ...but never through a lock: tips often curl in toward the chin (bobs), and where the
    // boundary (± its 0.03 blend) crosses a lock, the hanging part swings away from the part
    // that stays on the head and the lock looks cut off. Keep it inward of all front hair
    // below `full`.
    {
      let inL = -Infinity, inR = Infinity;
      for (let y = Math.max(0, Math.round(full * side + y0)); y < h; y++)
        for (let x = 0; x < w; x++) {
          if (frontA[y * w + x] < 0.3) continue;
          const u = U(x);
          if (u < fUV.cx) inL = Math.max(inL, u);
          else inR = Math.min(inR, u);
        }
      if (inL > -Infinity) lx0 = Math.min(Math.max(lx0, inL + 0.035), fUV.cx - 0.04);
      if (inR < Infinity) lx1 = Math.max(Math.min(lx1, inR - 0.035), fUV.cx + 0.04);
    }
    let center = 0.55 * fW;
    {
      let sl = 0, nl = 0, sr = 0, nr = 0;
      for (let y = Math.round(full * side + y0); y < Math.round((full + 0.15) * side + y0); y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (y < 0 || y >= h || frontA[i] < 0.5) continue;
          const u = U(x);
          if (u < lx0) (sl += u), nl++;
          else if (u > lx1) (sr += u), nr++;
        }
      const c = [];
      if (nl > 50) c.push(fUV.cx - sl / nl);
      if (nr > 50) c.push(sr / nr - fUV.cx);
      if (c.length) center = c.reduce((a, b) => a + b) / c.length;
    }
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    const round = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? r4(v) : v)));
    const rig = round({
      head,
      bumps,
      outlineFill: 0,
      hairDepth: 0.163 * head.rx,
      backDepth: -0.19 * head.rx,
      // the crown and hairband are one mass of hair with the back layer: only the lower part
      // of the bangs floats in front of the face (else the seam shows when turning)
      hairRamp: [(fb.y0 + 0.42 * fb.h) / h, (fb.y0 + 0.75 * fb.h) / h],
      backShell: { depth: 0.93 * head.rx, taper: [head.y + 0.1 * head.ry, head.y + 0.9 * head.ry], uv: 0.92 },
      locks: {
        root, full, x: [lx0, lx1], center, rootBlur: 0.06, swing: 0.35, maxSwing: 0.14,
        straighten: [0.72, 0.9, 0], width: [1, full - 0.04, full + 0.06], length: 1,
      },
      shade: 0.45,
      camera: 3.2,
      rest: { yaw: 0, pitch: 0 },
      idle: { yaw: 12, pitch: -9 },
      headYaw: [-18, 18],
      headPitch: [-12, 8],
      gazeYaw: [-40, 40],
      gazePitch: [-28, 28],
      eyes: eyeRig,
      reach: 1.4,
      overflow: 0.1,
      zoom,
    });
    if (!rig.eyes) delete rig.eyes;
    if (rig.zoom === 1) delete rig.zoom;
    if (opts.preset || opts.eyeStyle || opts.frontExtraMode || opts.frontExtraOpacity != null) {
      applyWuwaPreset(rig, opts.preset || null, {
        eyeStyle: opts.eyeStyle,
        frontExtraMode: opts.frontExtraMode,
        frontExtraOpacity: opts.frontExtraOpacity,
      });
    }
    const version = opts.preset || opts.eyeStyle === 'wuwa' ? 2 : 1;

    if (opts.debug) {
      const show = (m, color = [255, 255, 255]) => {
        const c = canvas(w, h);
        const id = new ImageData(w, h);
        for (let i = 0; i < n; i++) {
          const v = typeof m[i] === 'number' ? clamp01(m[i]) : 0;
          id.data[i * 4] = color[0];
          id.data[i * 4 + 1] = color[1];
          id.data[i * 4 + 2] = color[2];
          id.data[i * 4 + 3] = v * 255;
        }
        c.getContext('2d').putImageData(id, 0, 0);
        return c.toDataURL('image/png');
      };
      debug.diff = show(Float32Array.from(diff, (d) => (d >= 255 ? 0 : d / 80)));
      debug.tA = show(tA);
      debug.tF = show(tF);
      debug.front0 = show(front0);
      debug.front = show(front);
      debug.wA = show(wA);
      debug.grown = show(grown);
      debug.face = show(face);
      debug.ears = show(mapMask(n, (i) => earMask[i] || earInMask[i]));
      debug.eyes = show(eyeCore);
      debug.clip = show(clip);
      if (recolored) debug.recolor = show(recolored);
    }

    return {
      format: 'bot-avatar-pack',
      version,
      name: opts.name || '',
      created: new Date().toISOString(),
      rig,
      layers,
      meta: { skin: skin.map(Math.round), dark: dark.map(Math.round), skinTolerance: Math.round(tol * 10) / 10, alignment: al, eyes: eyeMeta, face: { w: Math.round(faceUV * 1e3) / 1e3 }, ...(recolorInfo ? { recolor: recolorInfo } : {}), notes },
      ...(opts.debug ? { debug } : {}),
    };
  }

  /**
   * 针对无嘴 Q 版团子头底图：
   * 1. 从脸部无嘴中心区 (0.50w, 0.62h) 自动采样瓷白肤色种子并泛洪提取脸底掩码
   * 2. 自动识别脸底内部左右对称的两颗竖椭圆豆豆眼，返回眼部中心/尺寸/主色
   * 3. 自动将 face 图层上的豆豆眼洞与微小杂点（< 20px 孤立噪点）用周围肤色平滑填平，保留柔和腮红
   */
  function extractChibiMouthlessFeatures(imgData, opts = {}) {
    const { width: w, height: h, data } = imgData;
    const skinTol = opts.skinTolerance ?? 38;
    const sx = Math.round(w * 0.50);
    const sy = Math.round(h * 0.62);

    // 在中心 11x11 窗口取中位肤色，避开偶然落下的前发发尖（如守岸人额前蓝色挑染发丝）
    const samplesR = [], samplesG = [], samplesB = [];
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        const idx = ((sy + dy) * w + (sx + dx)) * 4;
        if (data[idx + 3] > 200) {
          samplesR.push(data[idx]);
          samplesG.push(data[idx + 1]);
          samplesB.push(data[idx + 2]);
        }
      }
    }
    samplesR.sort((a, b) => a - b);
    samplesG.sort((a, b) => a - b);
    samplesB.sort((a, b) => a - b);
    const mid = Math.floor(samplesR.length / 2);
    const seedR = samplesR[mid] ?? 253;
    const seedG = samplesG[mid] ?? 242;
    const seedB = samplesB[mid] ?? 238;

    const isSkinLike = (idx) => {
      if (data[idx + 3] < 180) return false;
      const dr = data[idx] - seedR;
      const dg = data[idx + 1] - seedG;
      const db = data[idx + 2] - seedB;
      // 对偏暖粉红腮红放宽红通道正向容差，使腮红自然归入团子脸区域而不被误判为杂点
      const blushFriendlyDr = dr > 0 ? dr * 0.45 : dr;
      return Math.hypot(blushFriendlyDr, dg, db) <= skinTol;
    };

    // BFS 泛洪提取主团子脸区域
    const faceMask = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let qHead = 0, qTail = 0;
    const startPos = sy * w + sx;
    faceMask[startPos] = 1;
    queue[qTail++] = startPos;

    let minX = sx, maxX = sx, minY = sy, maxY = sy;
    while (qHead < qTail) {
      const cur = queue[qHead++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      const neighbors = [cur - 1, cur + 1, cur - w, cur + w];
      for (let k = 0; k < 4; k++) {
        const nb = neighbors[k];
        if (nb < 0 || nb >= w * h || faceMask[nb]) continue;
        const nx = nb % w;
        if (Math.abs(nx - cx) > 1) continue;
        if (isSkinLike(nb * 4)) {
          faceMask[nb] = 1;
          queue[qTail++] = nb;
        }
      }
    }

    // 在脸部包围盒内寻找非肤色内洞连通域（即候选豆豆眼与微小噪点）
    const visited = new Uint8Array(w * h);
    const blobs = [];
    for (let y = minY + 2; y <= maxY - 2; y++) {
      for (let x = minX + 2; x <= maxX - 2; x++) {
        const p = y * w + x;
        if (faceMask[p] || visited[p] || data[p * 4 + 3] < 180) continue;
        let bh = 0, bt = 0;
        const bq = [p];
        visited[p] = 1;
        let bx0 = x, bx1 = x, by0 = y, by1 = y;
        let touchesFaceRim = false;
        let sumR = 0, sumG = 0, sumB = 0;

        while (bh < bq.length) {
          const cp = bq[bh++];
          const px = cp % w;
          const py = (cp - px) / w;
          if (px <= minX + 1 || px >= maxX - 1 || py <= minY + 1 || py >= maxY - 1) {
            touchesFaceRim = true;
          }
          if (px < bx0) bx0 = px;
          if (px > bx1) bx1 = px;
          if (py < by0) by0 = py;
          if (py > by1) by1 = py;
          sumR += data[cp * 4];
          sumG += data[cp * 4 + 1];
          sumB += data[cp * 4 + 2];

          const nbs = [cp - 1, cp + 1, cp - w, cp + w];
          for (let k = 0; k < 4; k++) {
            const nb = nbs[k];
            if (nb < 0 || nb >= w * h || visited[nb] || faceMask[nb]) continue;
            if (Math.abs((nb % w) - px) > 1 || data[nb * 4 + 3] < 180) continue;
            visited[nb] = 1;
            bq.push(nb);
          }
          bt++;
        }

        blobs.push({
          pixels: bq,
          area: bt,
          touchesFaceRim,
          cx: (bx0 + bx1) * 0.5,
          cy: (by0 + by1) * 0.5,
          bw: bx1 - bx0 + 1,
          bh: by1 - by0 + 1,
          color: [Math.round(sumR / bt), Math.round(sumG / bt), Math.round(sumB / bt)],
        });
      }
    }

    // 匹配左右对称竖椭圆豆豆眼
    const faceW = Math.max(1, maxX - minX);
    const eyeCandidates = blobs.filter((b) =>
      !b.touchesFaceRim &&
      b.bw >= faceW * 0.04 && b.bw <= faceW * 0.22 &&
      b.bh / Math.max(1, b.bw) >= 1.05 && b.bh / Math.max(1, b.bw) <= 2.8
    );

    let leftEye = null, rightEye = null;
    const faceMidX = (minX + maxX) * 0.5;
    for (let i = 0; i < eyeCandidates.length; i++) {
      for (let j = i + 1; j < eyeCandidates.length; j++) {
        const a = eyeCandidates[i], b = eyeCandidates[j];
        const L = a.cx < b.cx ? a : b;
        const R = a.cx < b.cx ? b : a;
        if (L.cx < faceMidX && R.cx > faceMidX && Math.abs(L.cy - R.cy) < faceW * 0.06) {
          leftEye = L;
          rightEye = R;
          break;
        }
      }
    }

    // 生成 100% 干净的无眼无杂点瓷白团子脸副本（保留腮红）
    const cleanedFace = new Uint8ClampedArray(data);
    const toErase = blobs.filter((b) =>
      b === leftEye || b === rightEye || (!b.touchesFaceRim && b.area < Math.max(24, w * 0.0005 * h))
    );
    for (const blob of toErase) {
      for (const p of blob.pixels) {
        cleanedFace[p * 4] = seedR;
        cleanedFace[p * 4 + 1] = seedG;
        cleanedFace[p * 4 + 2] = seedB;
        cleanedFace[p * 4 + 3] = 255;
      }
    }

    return {
      skinColor: [seedR, seedG, seedB],
      faceBox: { minX, minY, maxX, maxY, width: faceW, height: maxY - minY },
      eyesDetected: Boolean(leftEye && rightEye),
      eyesMeta: (leftEye && rightEye) ? {
        L: [leftEye.cx / w, leftEye.cy / h],
        R: [rightEye.cx / w, rightEye.cy / h],
        gap: (rightEye.cx - leftEye.cx) / w,
        w: ((leftEye.bw + rightEye.bw) * 0.5) / w,
        h: ((leftEye.bh + rightEye.bh) * 0.5) / h,
        color: leftEye.color,
      } : null,
      cleanedFaceData: cleanedFace,
    };
  }

  /**
   * Phase 11: 浏览器端角色包高保真瘦身 — 将内嵌 data:image/png 图层重编码为 data:image/webp
   * （face/eyes 0.96、frontExtra 0.92、flat 0.86、其余 0.90）。仅当浏览器支持 webp 编码且
   * 压缩后确实更小时才替换，否则无损保留原 PNG；100% 兼容 'data:image/' Schema 断言。
   */
  async function compressPackLayersWebp(pack, opts = {}) {
    if (!pack || !pack.layers || typeof document === 'undefined') return pack;
    const LAYER_QUALITY = {
      face: opts.faceQuality ?? 0.96,
      eyes: opts.eyesQuality ?? 0.96,
      hair: opts.defaultQuality ?? 0.90,
      back: opts.defaultQuality ?? 0.90,
      backExtra: opts.defaultQuality ?? 0.90,
      frontExtra: opts.defaultQuality ?? 0.92,
      flat: 0.86,
    };

    const outLayers = { ...pack.layers };
    for (const [key, dataUrl] of Object.entries(outLayers)) {
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png')) continue;
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = dataUrl;
      });
      const cvs = document.createElement('canvas');
      cvs.width = img.naturalWidth || img.width;
      cvs.height = img.naturalHeight || img.height;
      const ctx = cvs.getContext('2d');
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      ctx.drawImage(img, 0, 0);
      const q = LAYER_QUALITY[key] ?? 0.90;
      const webpUrl = cvs.toDataURL('image/webp', q);
      // 仅当浏览器支持 image/webp 编码且压缩后确实更小时替换，否则无损保留原 PNG
      if (webpUrl.startsWith('data:image/webp') && webpUrl.length < dataUrl.length * 0.95) {
        outLayers[key] = webpUrl;
      }
    }
    return { ...pack, layers: outLayers };
  }

  window.AvatarMaker = {
    build,
    edtBleed,
    multiToneGrow,
    applyWuwaPreset,
    extractChibiMouthlessFeatures,
    compressPackLayersWebp,
    prompts: window.AVATAR_PROMPTS,
    // shared image/geometry toolkit used by avatar-layers.js
    _lib: {
      WORK, OUT, FILL, FACE_TARGET, EYE_TARGET,
      clamp01, smoothstep, edt, mapMask, dilate, erode, open, close, blur, label, fillHoles,
      lab, labPlanes, dE, median, canvas, rasterize, key, despill, bbox, downAlpha, findAlignment, warp,
      dominantColor, fitSkull, edtBleed, multiToneGrow, applyWuwaPreset,
    },
  };
})();

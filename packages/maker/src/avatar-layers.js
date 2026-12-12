/*
 * avatar-layers.js — Build a <bot-avatar> pack from per-layer AI pictures (B: pure AI layers),
 * with crisp vector-drawn eyes extracted directly from picture ①'s position, shape, and color.
 *
 * Inputs:
 *   flat   picture ① as is (reference everything is aligned to, and source for eye extraction)
 *   back   ② without face & ears, face oval filled with the darkest hair shadow tone
 *   face   ② (or ①) with only the face left (hair → background, eyes painted over with skin)
 *   hair   only the front hair (bangs + side locks) that ② removed from ①
 *   eyes   optional; omitted in New Maker because eyes are extracted from ① and vector-drawn
 *          with sharp anti-aliased edges (no JPEG/chroma blur from AI keying)
 *
 *   const pack = await AvatarMaker.buildLayers({ flat, back, face, hair }, { name: 'Mika' });
 */
(() => {
  'use strict';
  const {
    WORK, OUT, FILL, FACE_TARGET, EYE_TARGET,
    clamp01, smoothstep, edt, mapMask, dilate, erode, open, close, blur, label, fillHoles,
    lab, labPlanes, dE, median, canvas, rasterize, key, despill, bbox, warp,
    dominantColor, fitSkull, edtBleed, multiToneGrow, applyWuwaPreset,
  } = window.AvatarMaker._lib;

  // Straight colors + alpha averaged down to S×S (premultiplied while averaging).
  function down(img, S) {
    const w = img.w, k = w / S, o = { r: new Float32Array(S * S), g: new Float32Array(S * S), b: new Float32Array(S * S), a: new Float32Array(S * S) };
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let yy = 0; yy < k; yy++)
          for (let xx = 0; xx < k; xx++) {
            const i = (y * k + yy) * w + x * k + xx, ai = img.a[i];
            r += img.r[i] * ai, g += img.g[i] * ai, b += img.b[i] * ai, a += ai;
          }
        const j = y * S + x;
        o.a[j] = a / (k * k);
        if (a > 1e-4) (o.r[j] = r / a), (o.g[j] = g / a), (o.b[j] = b / a);
      }
    return o;
  }

  // Align layers jointly to ①: in turn, each layer's scale (about the center) and shift is the
  // one that makes the stacked composite closest to ①, the others held where they are.
  const ORDER = ['back', 'face', 'eyes', 'hair']; // bottom to top
  function alignAll(F, layers, fixed = []) {
    const ks = ORDER.filter((k) => layers[k]);
    const T = Object.fromEntries(ks.map((k) => [k, { s: 1, dx: 0, dy: 0 }]));
    const premul = (o, S) => {
      const p = new Float32Array(S * S * 4);
      for (let i = 0; i < S * S; i++) {
        const a = o.a[i];
        p[i * 4] = o.r[i] * a;
        p[i * 4 + 1] = o.g[i] * a;
        p[i * 4 + 2] = o.b[i] * a;
        p[i * 4 + 3] = 255 * a;
      }
      return p;
    };
    const place = (src, S, t, out) => {
      const c = S / 2, k = S / F.w, dx = t.dx * k, dy = t.dy * k;
      for (let y = 0; y < S; y++) {
        const sy = Math.round((y - c - dy) / t.s + c);
        for (let x = 0; x < S; x++) {
          const sx = Math.round((x - c - dx) / t.s + c), o = (y * S + x) * 4;
          if (sx < 0 || sy < 0 || sx >= S || sy >= S) {
            out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
            continue;
          }
          const q = (sy * S + sx) * 4;
          out[o] = src[q], out[o + 1] = src[q + 1], out[o + 2] = src[q + 2], out[o + 3] = src[q + 3];
        }
      }
      return out;
    };
    const over = (dst, top) => {
      for (let o = 0; o < dst.length; o += 4) {
        const ia = 1 - top[o + 3] / 255;
        dst[o] = top[o] + dst[o] * ia;
        dst[o + 1] = top[o + 1] + dst[o + 1] * ia;
        dst[o + 2] = top[o + 2] + dst[o + 2] * ia;
        dst[o + 3] = top[o + 3] + dst[o + 3] * ia;
      }
      return dst;
    };
    const level = (S, cands, passes) => {
      const f = premul(down(F, S), S);
      const P = Object.fromEntries(ks.map((k) => [k, premul(down(layers[k], S), S)]));
      for (let pass = 0; pass < passes; pass++)
        for (const k of ks) {
          if (fixed.includes(k)) continue;
          const i = ks.indexOf(k);
          const below = new Float32Array(S * S * 4), above = new Float32Array(S * S * 4), tmp = new Float32Array(S * S * 4);
          for (const b of ks.slice(0, i)) over(below, place(P[b], S, T[b], tmp));
          for (const b of ks.slice(i + 1)) over(above, place(P[b], S, T[b], tmp));
          const c = S / 2, kk = S / F.w;
          let best = null;
          for (const t of cands(T[k])) {
            const dx = t.dx * kk, dy = t.dy * kk;
            let err = 0;
            for (let y = 0; y < S; y++) {
              const sy = Math.round((y - c - dy) / t.s + c);
              for (let x = 0; x < S; x++) {
                const o = (y * S + x) * 4;
                const sx = Math.round((x - c - dx) / t.s + c);
                let r = below[o], g = below[o + 1], b = below[o + 2], a = below[o + 3];
                if (sx >= 0 && sy >= 0 && sx < S && sy < S) {
                  const q = (sy * S + sx) * 4, ia = 1 - P[k][q + 3] / 255;
                  r = P[k][q] + r * ia, g = P[k][q + 1] + g * ia, b = P[k][q + 2] + b * ia, a = P[k][q + 3] + a * ia;
                }
                const ia = 1 - above[o + 3] / 255;
                r = above[o] + r * ia, g = above[o + 1] + g * ia, b = above[o + 2] + b * ia, a = above[o + 3] + a * ia;
                err += Math.min(Math.abs(r - f[o]) + Math.abs(g - f[o + 1]) + Math.abs(b - f[o + 2]) + Math.abs(a - f[o + 3]), 300);
              }
            }
            if (!best || err < best.err - 1e-6) best = { ...t, err };
          }
          T[k] = { s: best.s, dx: best.dx, dy: best.dy };
        }
    };
    const grid = (ss, ds, step) => (t) => {
      const out = [{ ...t }];
      for (const s of ss(t.s)) for (const dy of ds) for (const dx of ds) out.push({ s, dx: t.dx + dx * step, dy: t.dy + dy * step });
      return out;
    };
    const range = (a, b, st) => {
      const o = [];
      for (let v = a; v <= b + 1e-9; v += st) o.push(+v.toFixed(4));
      return o;
    };
    level(128, grid(() => range(0.94, 1.06, 0.02), range(-6, 6, 1), F.w / 128), 1);
    level(256, grid((s) => range(s - 0.01, s + 0.01, 0.005), range(-3, 3, 1), F.w / 256), 2);
    level(512, grid((s) => range(s - 0.0025, s + 0.0025, 0.0025), range(-2, 2, 1), F.w / 512), 1);
    return T;
  }

  function agreement(F, X) {
    let solid = 0, agree = 0;
    for (let i = 0; i < X.a.length; i++) {
      if (X.a[i] < 0.5) continue;
      solid++;
      if (F.a[i] >= 0.5 && Math.max(Math.abs(F.r[i] - X.r[i]), Math.abs(F.g[i] - X.g[i]), Math.abs(F.b[i] - X.b[i])) < 40) agree++;
    }
    return agree / Math.max(solid, 1);
  }

  function decontaminate(img) {
    const { w, h } = img, n = w * h;
    const inner = erode(mapMask(n, (i) => img.a[i] >= 0.99), w, h, 3);
    const { d2, near } = edt(inner, w, h);
    for (let i = 0; i < n; i++) {
      if (img.a[i] <= 0 || inner[i] || d2[i] > 400) continue;
      const j = near[i];
      img.r[i] = img.r[j];
      img.g[i] = img.g[j];
      img.b[i] = img.b[j];
    }
    return img;
  }

  const loadLayer = async (src) => decontaminate(despill(key(await rasterize(src))));
  const loadExtraLayer = async (src) => {
    const img = despill(key(await rasterize(src)));
    return edtBleed(img, { preserveTranslucentInterior: !img.bg });
  };
  const blank = (w, h) => ({ w, h, r: new Float32Array(w * h), g: new Float32Array(w * h), b: new Float32Array(w * h), a: new Float32Array(w * h) });
  const near = (F, X, i) => X.a[i] > 0.5 && Math.max(Math.abs(X.r[i] - F.r[i]), Math.abs(X.g[i] - F.g[i]), Math.abs(X.b[i] - F.b[i])) < 40;
  const areas = (m, w, h, min = 150) => {
    const { lab: lb, comps } = label(m, w, h);
    const big = new Set(comps.filter((c) => c.area > min).map((c) => c.id));
    return dilate(mapMask(m.length, (i) => big.has(lb[i])), w, h, 2);
  };

  function matchColor(F, X, vis) {
    const n = F.w * F.h;
    const region = (i) => vis(i) && X.a[i] > 0.99 && F.a[i] > 0.99;
    let m = 0;
    for (let i = 0; i < n; i++) if (region(i)) m++;
    if (m < n * 0.005) return null;
    const cf = dominantColor(F, region), cx = dominantColor(X, region);
    if (!cf || !cx) return null;
    if (Math.max(...cf.color.map((c, k) => Math.abs(c - cx.color[k]))) > 80) return null;
    const gain = cf.color.map((c, k) => Math.min(1.6, Math.max(0.6, (c + 4) / (cx.color[k] + 4))));
    if (gain.every((g) => Math.abs(g - 1) < 0.02)) return null;
    for (let i = 0; i < n; i++) {
      if (X.a[i] <= 0) continue;
      X.r[i] = Math.min(255, X.r[i] * gain[0]);
      X.g[i] = Math.min(255, X.g[i] * gain[1]);
      X.b[i] = Math.min(255, X.b[i] * gain[2]);
    }
    return gain.map((g) => +g.toFixed(3));
  }

  function peel(F, back, faceL, hair, eyesL) {
    const { w, h } = F, n = w * h;
    const eyeGuard = eyesL ? dilate(mapMask(n, (i) => eyesL.a[i] > 0.5), w, h, 4) : null;
    const zone = areas(mapMask(n, (i) => F.a[i] > 0.5 && faceL.a[i] > 0.5 && hair.a[i] < 0.9 && !(eyeGuard && eyeGuard[i]) && !near(F, faceL, i) && near(F, back, i)), w, h, 8);
    let cut = 0;
    for (let i = 0; i < n; i++) if (zone[i] && faceL.a[i] > 0 && !near(F, faceL, i)) (faceL.a[i] = 0), cut++;
    return cut;
  }

  function fixHair(F, back, faceL, hair, eyesL) {
    const { w, h } = F, n = w * h;
    const front = (i) => (eyesL && near(F, eyesL, i)) || near(F, faceL, i);
    const bad = mapMask(n, (i) => F.a[i] > 0.5 && hair.a[i] > 0.5 && !near(F, hair, i) && (front(i) || near(F, back, i)));
    const { lab: lb, comps } = label(bad, w, h);
    const big = new Set(comps.filter((c) => c.area > 150).map((c) => c.id));
    // Large areas that already exist cleanly in `back` (e.g. a flower crown, gold chains, or a
    // full wig cap drawn over back hair) must be CUT from `hair` so they don't duplicate into
    // both `back` and `hair`. Only small accessories (< 1% of canvas) get pasted into `hair`.
    const smallBack = new Set(comps.filter((c) => c.area > 150 && c.area < n * 0.01).map((c) => c.id));
    const cutZone = dilate(mapMask(n, (i) => big.has(lb[i]) && !smallBack.has(lb[i])), w, h, 2);
    const pasteZone = dilate(mapMask(n, (i) => smallBack.has(lb[i])), w, h, 2);
    let cut = 0, paste = 0;
    for (let i = 0; i < n; i++) {
      if (hair.a[i] <= 0 || near(F, hair, i)) continue;
      if ((cutZone[i] || pasteZone[i]) && front(i)) (hair.a[i] = 0), cut++;
      else if (cutZone[i] && near(F, back, i)) (hair.a[i] = 0), cut++;
      else if (pasteZone[i] && near(F, back, i)) (hair.r[i] = F.r[i]), (hair.g[i] = F.g[i]), (hair.b[i] = F.b[i]), paste++;
    }
    return { cut, paste };
  }

  function closeHairGaps(F, hair) {
    const { w, h } = F, n = w * h;
    const solid = mapMask(n, (i) => hair.a[i] > 0.5);
    const gap = close(solid, w, h, 2);
    const { near: nb } = edt(solid, w, h);
    let filled = 0;
    for (let i = 0; i < n; i++) {
      if (!gap[i] || solid[i] || F.a[i] < 0.5) continue;
      const j = nb[i];
      if (Math.max(Math.abs(F.r[i] - hair.r[j]), Math.abs(F.g[i] - hair.g[j]), Math.abs(F.b[i] - hair.b[j])) >= 40) continue;
      (hair.r[i] = F.r[i]), (hair.g[i] = F.g[i]), (hair.b[i] = F.b[i]), (hair.a[i] = F.a[i]);
      filled++;
    }
    return filled;
  }

  function hairEdges(F, hair) {
    const { w, h } = F, n = w * h;
    const inner = erode(mapMask(n, (i) => hair.a[i] >= 0.99), w, h, 6);
    const band = dilate(mapMask(n, (i) => hair.a[i] < 0.5), w, h, 6);
    const { d2, near: nb } = edt(inner, w, h);
    const d = (i, j, X, Y) => Math.max(Math.abs(X.r[i] - Y.r[j]), Math.abs(X.g[i] - Y.g[j]), Math.abs(X.b[i] - Y.b[j]));
    let fixed = 0;
    for (let i = 0; i < n; i++) {
      if (!band[i] || inner[i] || hair.a[i] < 0.5 || F.a[i] < 0.99 || d2[i] > 400) continue;
      const j = nb[i];
      if (d(i, j, F, hair) >= 40 || d(i, i, F, hair) < 12) continue;
      (hair.r[i] = F.r[i]), (hair.g[i] = F.g[i]), (hair.b[i] = F.b[i]);
      fixed++;
    }
    return fixed;
  }

  function clipFace(F, back, faceL, hair) {
    const { w, h } = F, n = w * h;
    const c = dominantColor(back, (i) => faceL.a[i] > 0.99 && back.a[i] > 0.99);
    if (!c) return 0;
    const fill = c.color;
    const hole = mapMask(n, (i) => back.a[i] > 0.5 && Math.max(Math.abs(back.r[i] - fill[0]), Math.abs(back.g[i] - fill[1]), Math.abs(back.b[i] - fill[2])) < 40);
    let faceArea = 0, inHole = 0;
    for (let i = 0; i < n; i++) if (faceL.a[i] > 0.5) (faceArea++, hole[i] && inHole++);
    if (inHole < faceArea * 0.4) return 0;
    const keep = dilate(hole, w, h, 4);
    let cut = 0;
    for (let i = 0; i < n; i++) if (faceL.a[i] > 0 && !keep[i] && hair.a[i] > 0.5) (faceL.a[i] = 0), cut++;
    return cut;
  }

  function assembleBack(F, back, above) {
    const n = F.w * F.h;
    let missing = 0;
    for (let i = 0; i < n; i++) {
      let cover = 0;
      for (const X of above) if (X && X.a[i] > cover) cover = X.a[i];
      if (cover >= 1) continue;
      if (back.a[i] < 0.5 && F.a[i] > 0.5 && cover < 0.5) missing++;
      const pf = F.a[i] * (1 - cover), pb = back.a[i] * cover, a = pf + pb;
      if (a > 1e-4) {
        back.r[i] = (F.r[i] * pf + back.r[i] * pb) / a;
        back.g[i] = (F.g[i] * pf + back.g[i] * pb) / a;
        back.b[i] = (F.b[i] * pf + back.b[i] * pb) / a;
      }
      back.a[i] = a;
    }
    return missing;
  }

  function neckFill(back, face, faceA, fb, skin, dark) {
    const w = back.w, n = back.w * back.h;
    const neck = skin.map((c) => c * 0.72);
    const faceNear = dilate(face, w, back.h, 2);
    for (let i = 0; i < n; i++) {
      if (!faceNear[i]) continue;
      const y = (i / w) | 0;
      const k = smoothstep(fb.y0 + 0.6 * fb.h, fb.y0 + 0.9 * fb.h, y);
      const had = back.a[i];
      const base = had > 0.5 ? [back.r[i], back.g[i], back.b[i]] : dark;
      back.r[i] = base[0] * (1 - k) + neck[0] * k;
      back.g[i] = base[1] * (1 - k) + neck[1] * k;
      back.b[i] = base[2] * (1 - k) + neck[2] * k;
      back.a[i] = Math.max(had, faceA[i]);
    }
  }

  // For neckless floating 2.5D chibi heads (opts.preset): instead of painting a dark muddy
  // neck-shadow under the lower chin that peeks out when looking up (pitch < 0), recess the
  // internal cavity of `back` 36px upward inside any bare chin column where no rear hair hangs below.
  function recessFloatingChin(back, face, fb) {
    const w = back.w, h = back.h;
    const minX = Math.max(0, fb.x0 - 6);
    const maxX = Math.min(w - 1, fb.x1 + 6);
    for (let x = minX; x <= maxX; x++) {
      let chinY = -1;
      for (let y = fb.y1; y >= fb.y0 + Math.floor(0.45 * fb.h); y--) {
        if (face[y * w + x]) {
          chinY = y;
          break;
        }
      }
      if (chinY < 0) continue;
      // Check if genuine rear hair hangs well below the chin at this x column
      const probeY1 = Math.min(h - 1, chinY + 14);
      const probeY2 = Math.min(h - 1, chinY + 26);
      const hasHangingRearHair = back.a[probeY1 * w + x] > 0.35 || back.a[probeY2 * w + x] > 0.35;
      if (hasHangingRearHair) continue;

      // Bare floating chin column: recess back.a smoothly 36px above chinY so -12° look-up never reveals back!
      const cutStart = chinY - 44;
      const cutFull = chinY - 32;
      for (let y = Math.max(0, cutStart); y <= Math.min(h - 1, chinY + 6); y++) {
        const idx = y * w + x;
        const keep = 1 - smoothstep(cutStart, cutFull, y);
        back.a[idx] *= keep;
      }
    }
  }

  function eyePair(eyesL, fb) {
    const { w, h } = eyesL, n = w * h;
    let pair = null;
    const eyeCore = new Uint8Array(n);
    const { lab: lb, comps } = label(mapMask(n, (i) => eyesL.a[i] > 0.5), w, h);
    const cand = comps.filter((c) => c.area > n * 0.0002).sort((p, q) => q.area - p.area).slice(0, 6);
    for (let i = 0; i < cand.length; i++)
      for (let j = i + 1; j < cand.length; j++) {
        const [p, q] = cand[i].cx < cand[j].cx ? [cand[i], cand[j]] : [cand[j], cand[i]];
        if (Math.max(p.area, q.area) / Math.min(p.area, q.area) > 2.2 || Math.abs(p.cy - q.cy) > 0.08 * fb.w || q.cx - p.cx < 0.2 * fb.w) continue;
        const score = p.area + q.area;
        if (!pair || score > pair.score) pair = { score, eyes: [p, q] };
      }
    if (pair) {
      for (const e of pair.eyes) {
        const one = fillHoles(mapMask(n, (i) => lb[i] === e.id), w, h);
        for (let i = 0; i < n; i++) if (one[i]) eyeCore[i] = 1;
      }
      const keep = dilate(eyeCore, w, h, 4);
      for (let i = 0; i < n; i++) if (!keep[i]) eyesL.a[i] = 0;
    }
    return { pair, eyeCore };
  }

  // Fit a superellipse exponent p ∈ [2.0, 3.6] from measured fill ratio (area / (w * h)):
  // p = 2.0 → pure ellipse (0.785), p ≈ 2.3 → plump bot oval (0.815), p ≈ 3.4 → rounded pill (0.882).
  function fitSuperellipseExp(fillRatio) {
    const TABLE = [
      [0.7854, 2.0],
      [0.8058, 2.2],
      [0.8312, 2.5],
      [0.8634, 3.0],
      [0.8862, 3.5],
      [0.9032, 4.0],
    ];
    if (fillRatio <= TABLE[0][0]) return 2.0;
    for (let k = 1; k < TABLE.length; k++) {
      const [r0, p0] = TABLE[k - 1], [r1, p1] = TABLE[k];
      if (fillRatio <= r1) return Math.min(3.6, p0 + ((fillRatio - r0) / (r1 - r0)) * (p1 - p0));
    }
    return 3.6;
  }

  // Render one razor-sharp anti-aliased superellipse onto `dst` using 4×4 subpixel supersampling.
  function drawSuperellipse(dst, cx, cy, rx, ry, exp, rgb) {
    const { w, h } = dst;
    const x0 = Math.max(0, Math.floor(cx - rx - 2)), x1 = Math.min(w - 1, Math.ceil(cx + rx + 2));
    const y0 = Math.max(0, Math.floor(cy - ry - 2)), y1 = Math.min(h - 1, Math.ceil(cy + ry + 2));
    const invRx = 1 / Math.max(1, rx), invRy = 1 / Math.max(1, ry);
    const SUB = 4, INV = 1 / (SUB * SUB);
    const OFF = [0.125, 0.375, 0.625, 0.875];
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        const dxC = Math.abs(x + 0.5 - cx) * invRx, dyC = Math.abs(y + 0.5 - cy) * invRy;
        if (dxC > 1 + 2 * invRx || dyC > 1 + 2 * invRy) continue;
        let cov = 0;
        if (Math.pow(dxC + invRx, exp) + Math.pow(dyC + invRy, exp) <= 1) {
          cov = 1;
        } else {
          let hits = 0;
          for (let sy = 0; sy < SUB; sy++) {
            const uy = Math.pow(Math.abs(y + OFF[sy] - cy) * invRy, exp);
            if (uy > 1) continue;
            for (let sx = 0; sx < SUB; sx++) {
              const ux = Math.pow(Math.abs(x + OFF[sx] - cx) * invRx, exp);
              if (ux + uy <= 1) hits++;
            }
          }
          cov = hits * INV;
        }
        if (cov <= 0) continue;
        const i = row + x;
        if (cov > dst.a[i]) {
          dst.r[i] = rgb[0];
          dst.g[i] = rgb[1];
          dst.b[i] = rgb[2];
          dst.a[i] = cov;
        }
      }
    }
  }

  // Detect the two eyes directly from ① (F) inside faceL (outside hair), sample each eye's crisp
  // interior color from ① (preserving heterochromia), fit their exact superellipse geometry, and
  // render a sharp vector eye layer (plus return the vector spec so encode() can rasterize
  // directly into OUT×OUT lossless PNG without resampling blur).
  function extractAndDrawEyes(F, faceL, hair, face, fb, fcx, skin, hintEyesL = null) {
    const { w, h } = F, n = w * h;
    const PF = labPlanes(F);
    const PL = labPlanes(faceL);
    const innerFace = erode(face, w, h, Math.max(4, Math.round(0.015 * fb.w)));
    const hairBlock = dilate(mapMask(n, (i) => hair.a[i] > 0.3 && near(F, hair, i)), w, h, 2);
    const skinFC = dominantColor(F, (i) => innerFace[i] && !hairBlock[i] && F.a[i] > 0.95);
    const skinF = skinFC ? skinFC.color : skin;
    const skinLabF = lab(...skinF);

    const findPair = (feat) => {
      const { lab: lbF, comps } = label(feat, w, h);
      const fde = new Float64Array(comps.length + 1);
      for (let i = 0; i < n; i++) if (lbF[i]) fde[lbF[i]] += dE(PF, i, skinLabF);
      const cand = comps.filter((c) => {
        const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
        return c.area > n * 0.0002 && c.area < n * 0.04 && c.cy > fb.y0 + 0.15 * fb.h && c.cy < fb.y0 + 0.85 * fb.h && c.area / (cw * ch) > 0.4;
      });
      let pair = null;
      for (let i = 0; i < cand.length; i++)
        for (let j = i + 1; j < cand.length; j++) {
          const [p, q] = cand[i].cx < cand[j].cx ? [cand[i], cand[j]] : [cand[j], cand[i]];
          if (Math.max(p.area, q.area) / Math.min(p.area, q.area) > 2.2) continue;
          if (Math.abs(p.cy - q.cy) > 0.08 * fb.w || Math.abs((p.cx + q.cx) / 2 - fcx) > 0.1 * fb.w || q.cx - p.cx < 0.2 * fb.w) continue;
          // Prefer upright/plump eye ovals over wide horizontal cheek blush
          const upright = (c) => ((c.y1 - c.y0 + 1) >= 0.85 * (c.x1 - c.x0 + 1) ? 1 : 0.35);
          const score = (p.area + q.area) * (fde[p.id] / p.area + fde[q.id] / q.area) * upright(p) * upright(q);
          if (!pair || score > pair.score) pair = { score, eyes: [p, q] };
        }
      return { pair, lbF };
    };

    let found = { pair: null, lbF: null };
    if (hintEyesL) {
      const hintMask = mapMask(n, (i) => hintEyesL.a[i] > 0.5 && innerFace[i]);
      found = findPair(hintMask);
    }
    if (!found.pair) {
      // Primary: pixels in ① inside face (not hair) that differ from BOTH ①'s skin and faceL (blush cancels out!)
      const featDiff = mapMask(
        n,
        (i) =>
          innerFace[i] &&
          !hairBlock[i] &&
          F.a[i] > 0.5 &&
          faceL.a[i] > 0.5 &&
          dE(PF, i, skinLabF) > 15 &&
          Math.hypot(PF.L[i] - PL.L[i], PF.A[i] - PL.A[i], PF.B[i] - PL.B[i]) > 14,
      );
      found = findPair(featDiff);
      if (!found.pair) found = findPair(open(featDiff, w, h, 2));
    }
    if (!found.pair) {
      // Fallback: non-skin blobs in ① inside face (in case faceL didn't erase the eyes)
      const featSkin = mapMask(n, (i) => innerFace[i] && !hairBlock[i] && F.a[i] > 0.5 && dE(PF, i, skinLabF) > 18);
      found = findPair(featSkin);
      if (!found.pair) found = findPair(open(featSkin, w, h, 2));
    }
    if (!found.pair) return { pair: null, eyeCore: new Uint8Array(n), eyesL: null, spec: null };

    const [p, q] = found.pair.eyes;
    const masks = [p, q].map((e) => fillHoles(mapMask(n, (i) => found.lbF[i] === e.id), w, h));

    // Sample pure interior colors from ① (deeply eroded to avoid edge antialiasing / JPEG ringing)
    const sampleEye = (mask, comp) => {
      const dim = Math.min(comp.x1 - comp.x0 + 1, comp.y1 - comp.y0 + 1);
      const r = Math.max(2, Math.round(dim * 0.18));
      let core = erode(mask, w, h, r);
      const collect = (m) => {
        const rs = [], gs = [], bs = [];
        for (let i = 0; i < n; i++) if (m[i] && F.a[i] > 0.95) rs.push(F.r[i]), gs.push(F.g[i]), bs.push(F.b[i]);
        return [rs, gs, bs];
      };
      let ch = collect(core);
      if (ch[0].length < 16) ch = collect(erode(mask, w, h, 1));
      if (ch[0].length < 4) ch = collect(mask);
      return { rgb: [median(ch[0]), median(ch[1]), median(ch[2])], ch };
    };
    const sL = sampleEye(masks[0], p), sR = sampleEye(masks[1], q);
    const labL = lab(...sL.rgb), labR = lab(...sR.rgb);
    const twoColors = Math.hypot(labL[0] - labR[0], labL[1] - labR[1], labL[2] - labR[2]) > 12;
    let colL = sL.rgb, colR = sR.rgb;
    if (!twoColors) {
      const both = [0, 1, 2].map((k) => median(sL.ch[k].concat(sR.ch[k])));
      colL = colR = both;
    }

    // Refine each eye mask to the exact 50%-coverage boundary between ①'s eye color and skin so
    // anti-aliased edges neither bloat (high contrast) nor shrink (low contrast).
    const refineHalf = (mask, col) => {
      const dr = col[0] - skinF[0], dg = col[1] - skinF[1], db = col[2] - skinF[2];
      const len2 = dr * dr + dg * dg + db * db;
      if (len2 < 100) return mask;
      const roi = dilate(mask, w, h, 3);
      const raw = mapMask(n, (i) => {
        if (!roi[i] || !innerFace[i] || hairBlock[i] || F.a[i] < 0.5) return false;
        const t = ((F.r[i] - skinF[0]) * dr + (F.g[i] - skinF[1]) * dg + (F.b[i] - skinF[2]) * db) / len2;
        return t >= 0.5;
      });
      const { lab: lbR, comps: compsR } = label(raw, w, h);
      if (!compsR.length) return mask;
      // Pick the component with the largest overlap with the initial mask
      const overlap = new Int32Array(compsR.length + 1);
      for (let i = 0; i < n; i++) if (lbR[i] && mask[i]) overlap[lbR[i]]++;
      let bestId = 0, bestOv = 0;
      for (let id = 1; id < overlap.length; id++) if (overlap[id] > bestOv) (bestOv = overlap[id]), (bestId = id);
      if (!bestId || bestOv < 16) return mask;
      return fillHoles(mapMask(n, (i) => lbR[i] === bestId), w, h);
    };
    const refined = [refineHalf(masks[0], colL), refineHalf(masks[1], colR)];

    // Fit crisp symmetric geometry. If one eye's top was slightly grazed by bangs in ①, recover
    // its full height from the unclipped eye aligned at the bottom edge.
    const stats = refined.map((m) => {
      let x0 = w, x1 = -1, y0 = h, y1 = -1, sx = 0, sy = 0, area = 0;
      for (let i = 0; i < n; i++) {
        if (!m[i]) continue;
        const x = i % w, y = (i / w) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        sx += x + 0.5;
        sy += y + 0.5;
        area++;
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      return { x0, x1, y0, y1, w: bw, h: bh, cx: sx / area, cy: sy / area, area, fill: area / (bw * bh) };
    });
    const [a, b] = stats;
    const clipped = Math.abs(a.h - b.h) > 0.06 * Math.max(a.h, b.h) && Math.abs(a.y1 - b.y1) < 0.08 * Math.max(a.h, b.h);
    const taller = a.h >= b.h ? a : b;
    const W = (a.w + b.w) / 2;
    const H = clipped ? taller.h : (a.h + b.h) / 2;
    const cy = clipped ? (a.y1 + b.y1) / 2 + 0.5 - H / 2 : (a.cy + b.cy) / 2;
    const rx = W / 2, ry = H / 2;
    const fillRatio = clipped ? taller.fill : (a.fill + b.fill) / 2;
    const exp = fitSuperellipseExp(fillRatio);

    const spec = {
      exp,
      eyes: [
        { cx: a.cx, cy, rx, ry, rgb: colL },
        { cx: b.cx, cy, rx, ry, rgb: colR },
      ],
    };

    const eyesL = blank(w, h);
    for (const e of spec.eyes) drawSuperellipse(eyesL, e.cx, e.cy, e.rx, e.ry, spec.exp, e.rgb);

    // Build pair & eyeCore matching the exact drawn geometry
    const eyeCore = mapMask(n, (i) => eyesL.a[i] > 0.5);
    const makeComp = (e) => ({
      cx: e.cx,
      cy: e.cy,
      x0: Math.floor(e.cx - e.rx),
      x1: Math.ceil(e.cx + e.rx),
      y0: Math.floor(e.cy - e.ry),
      y1: Math.ceil(e.cy + e.ry),
      area: Math.round(e.rx * e.ry * 4 * fillRatio),
    });
    const pair = { score: found.pair.score, eyes: spec.eyes.map(makeComp) };

    // Safety net: if faceL still has eye pixels left inside eyeCore, paint them out cleanly
    let dirty = 0, total = 0;
    const skinLabFace = lab(...skin);
    for (let i = 0; i < n; i++) {
      if (!eyeCore[i] || faceL.a[i] < 0.5) continue;
      total++;
      if (dE(PL, i, skinLabFace) > 15) dirty++;
    }
    if (total > 0 && dirty / total > 0.1) paintOut(faceL, eyeCore);

    return { pair, eyeCore, eyesL, spec };
  }

  function taperFrontHairAtEars(hairAlpha, grownOnlyMask, face, fb, w, h) {
    const n = w * h;
    if (fb.w <= 0) return;
    const round = open(face, w, h, Math.max(1, Math.round(0.1 * fb.w)));
    const { comps } = label(mapMask(n, (i) => face[i] && !round[i]), w, h);
    const fcx = (fb.x0 + fb.x1) / 2;
    const ears = comps.filter((c) => {
      const beside = c.cx < fb.x0 + 0.15 * fb.w || c.cx > fb.x1 - 0.15 * fb.w;
      const level = c.cy > fb.y0 + 0.25 * fb.h && c.cy < fb.y0 + 0.9 * fb.h;
      const compact = c.area / Math.max(1, (c.x1 - c.x0) * (c.y1 - c.y0)) > 0.3;
      return c.area > n * 0.0004 && c.area < n * 0.03 && beside && level && compact;
    });
    if (!ears.length) return;
    const cut = new Float32Array(n);
    const reachUp = Math.round(110 * (w / 1024));
    for (const ear of ears) {
      const earCx = (ear.x0 + ear.x1) / 2;
      const isLeft = ear.cx < fcx;
      const yStart = Math.max(0, ear.y0 - reachUp);
      const yEnd = Math.min(h - 1, ear.y1 + 6);
      for (let y = yStart; y <= yEnd; y++) {
        const dx = 0.7 * Math.max(0, ear.y0 - y);
        const row = y * w;
        if (isLeft) {
          const lim = earCx - dx;
          for (let x = 0; x < w && x < lim; x++) cut[row + x] = 1;
        } else {
          const lim = Math.max(0, Math.ceil(earCx + dx));
          for (let x = lim; x < w; x++) cut[row + x] = 1;
        }
      }
    }
    const soft = blur(cut, w, h, 2);
    for (let i = 0; i < n; i++) {
      if (grownOnlyMask[i]) hairAlpha[i] *= 1 - soft[i];
    }
  }

  // Extract crisp front hair (bangs + side locks) directly from ① (F) by comparing ① against the
  // composite of `back` + `faceL` (+ `eyesL`), so AI never has to redraw floating front hair.
  // Accessories already present in `back` (flower crowns, gold chains, ribbons, earrings) match ①
  // and stay exclusively in `back` with zero duplication.
  function extractFrontHair(F, back, faceL, eyesL, eyeCore, pair, face, fb, skin, extraBlock = null) {
    const { w, h } = F, n = w * h;
    const BG = blank(w, h);
    for (let i = 0; i < n; i++) {
      const a1 = back.a[i], a2 = faceL.a[i], ia = 1 - a2;
      const a = a2 + a1 * ia;
      BG.a[i] = a;
      if (a > 1e-4) {
        BG.r[i] = (faceL.r[i] * a2 + back.r[i] * a1 * ia) / a;
        BG.g[i] = (faceL.g[i] * a2 + back.g[i] * a1 * ia) / a;
        BG.b[i] = (faceL.b[i] * a2 + back.b[i] * a1 * ia) / a;
      }
    }
    const PF = labPlanes(F), PL = labPlanes(faceL), PBG = labPlanes(BG);
    const skinLab = lab(...skin);
    const dF_BG = (i) => Math.hypot(PF.L[i] - PBG.L[i], PF.A[i] - PBG.A[i], PF.B[i] - PBG.B[i]);
    const eyeGuard = pair ? dilate(eyeCore, w, h, 3) : new Uint8Array(n);
    const innerFace = erode(face, w, h, Math.max(4, Math.round(0.015 * fb.w)));
    const nearFace = dilate(face, w, h, 4);

    // Adaptive face difference threshold from exposed lower-face skin noise so even white/silver
    // bangs over pale skin (ΔE ~8) are captured cleanly without picking up skin/blush noise.
    const chinY = pair ? Math.max(pair.eyes[0].y1, pair.eyes[1].y1) + 4 : fb.y0 + 0.6 * fb.h;
    const chinDiffs = [];
    for (let i = 0; i < n; i++) {
      const y = (i / w) | 0;
      if (y <= chinY || y >= fb.y1 - 0.08 * fb.h) continue;
      if (faceL.a[i] > 0.99 && F.a[i] > 0.99 && !eyeGuard[i] && dE(PF, i, skinLab) < 12) chinDiffs.push(dF_BG(i));
    }
    const chinNoise = chinDiffs.length > 50 ? median(chinDiffs) : 1.5;
    const faceThresh = Math.max(5.5, Math.min(9.5, chinNoise * 2.5 + 3.2));

    const raw = mapMask(n, (i) => {
      if (F.a[i] < 0.5 || eyeGuard[i] || (extraBlock && extraBlock[i])) return false;
      if (BG.a[i] < 0.5) return !(nearFace[i] && dE(PF, i, skinLab) < 5);
      if (faceL.a[i] > 0.5) {
        const d = dF_BG(i);
        if (d <= faceThresh) return false;
        // Cheek blush whose saturation drifted slightly in faceL must stay on the face, not hair
        if (PL.A[i] > skinLab[1] + 3 && PF.A[i] > skinLab[1] + 3 && d < 20) return false;
        return true;
      }
      return dF_BG(i) > 14;
    });

    // Clean 1-2px alignment jitter via open(2) and reject components completely enclosed inside
    // `innerFace` (such as slightly shifted blush cheeks — real bangs always cross the hairline).
    const op = open(raw, w, h, 2);
    const { lab: lbO, comps: compsO } = label(op, w, h);
    const touchesEdge = new Uint8Array(compsO.length + 1);
    for (let i = 0; i < n; i++) if (lbO[i] && !innerFace[i]) touchesEdge[lbO[i]] = 1;
    const bigO = new Set(compsO.filter((c) => c.area > 120 && touchesEdge[c.id]).map((c) => c.id));
    const seedCore = mapMask(n, (i) => bigO.has(lbO[i]));

    // Recover sharp hair tips shaved by open(2) within 10px of seedCore
    const nearCore = dilate(seedCore, w, h, 10);
    const { lab: lbRaw } = label(mapMask(n, (i) => raw[i] && nearCore[i]), w, h);
    const okRaw = new Set();
    for (let i = 0; i < n; i++) if (seedCore[i] && lbRaw[i]) okRaw.add(lbRaw[i]);
    const seed = mapMask(n, (i) => okRaw.has(lbRaw[i]));

    // Multi-tone root fusion: grow ~24px into adjacent matching hair using nearest-seed Lab color
    // so gradients (white→pink→purple) and highlight streaks (white on black) both blend smoothly.
    const grown = multiToneGrow(F, BG, faceL, seed, eyeGuard);
    if (pair && eyesL && seed.some(Boolean)) {
      const { d2: d2Seed, near: nearSeed } = edt(seed, w, h);
      const PE = labPlanes(eyesL);
      for (let i = 0; i < n; i++) {
        if (!eyeGuard[i] || d2Seed[i] > 16 || F.a[i] < 0.5) continue;
        const j = nearSeed[i];
        const seedLab = [PF.L[j], PF.A[j], PF.B[j]];
        const dEye = eyesL.a[i] > 0.5 ? Math.hypot(PF.L[i] - PE.L[i], PF.A[i] - PE.A[i], PF.B[i] - PE.B[i]) : 99;
        if (dE(PF, i, seedLab) < 16 && dEye > 18 && dE(PF, i, skinLab) > 10) grown[i] = 1;
      }
    }

    const hair = blank(w, h);
    // Feather only where grown cuts across same-color back hair (not background or face edges)
    const feather = blur(Float32Array.from(grown, (g, i) => (g || F.a[i] < 0.3 || faceL.a[i] > 0.5 ? 1 : 0)), w, h, 2);
    const solidHair = erode(grown, w, h, 1);
    const { near: nearH, d2: d2H } = edt(solidHair, w, h);
    const faceBand = dilate(grown, w, h, 2);
    for (let i = 0; i < n; i++) {
      if (grown[i]) {
        hair.r[i] = F.r[i];
        hair.g[i] = F.g[i];
        hair.b[i] = F.b[i];
        hair.a[i] = F.a[i] * clamp01(feather[i] * 2 - 0.5);
      } else if (!eyeGuard[i] && faceBand[i] && faceL.a[i] > 0.5 && F.a[i] > 0.5 && d2H[i] <= 16) {
        // Subpixel alpha matting along bang tips over faceL
        const j = nearH[i];
        const dr = F.r[j] - faceL.r[i], dg = F.g[j] - faceL.g[i], db = F.b[j] - faceL.b[i];
        const len2 = dr * dr + dg * dg + db * db;
        if (len2 > 64) {
          const t = clamp01(((F.r[i] - faceL.r[i]) * dr + (F.g[i] - faceL.g[i]) * dg + (F.b[i] - faceL.b[i]) * db) / len2);
          if (t > 0.06) {
            hair.r[i] = F.r[j];
            hair.g[i] = F.g[j];
            hair.b[i] = F.b[j];
            hair.a[i] = t * F.a[i];
          }
        }
      }
    }
    const grownOnly = mapMask(n, (i) => grown[i] && !seed[i]);
    taperFrontHairAtEars(hair.a, grownOnly, face, fb, w, h);
    return hair;
  }

  function paintOut(faceL, eyeCore) {
    const { w, h } = faceL, n = w * h;
    const zone = dilate(eyeCore, w, h, 6);
    const ring = mapMask(n, (i) => faceL.a[i] > 0.99 && !zone[i]);
    const { near: nr, d2 } = edt(ring, w, h);
    const far = (0.2 * w) ** 2;
    for (let i = 0; i < n; i++)
      if (zone[i] && faceL.a[i] > 0.5 && d2[i] < far) {
        const j = nr[i];
        (faceL.r[i] = faceL.r[j]), (faceL.g[i] = faceL.g[j]), (faceL.b[i] = faceL.b[j]);
      }
    const zb = bbox(zone, w, h);
    if (zb.w <= 0) return;
    const pad = 20, bx0 = Math.max(0, zb.x0 - pad), by0 = Math.max(0, zb.y0 - pad);
    const bw = Math.min(w, zb.x1 + pad) - bx0, bh = Math.min(h, zb.y1 + pad) - by0;
    const crop = (get) => {
      const out = new Float32Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) out[y * bw + x] = get((by0 + y) * w + bx0 + x);
      return out;
    };
    const inF = (i) => faceL.a[i] > 0.99;
    const bwt = blur(crop((i) => (inF(i) ? 1 : 0)), bw, bh, 5);
    const ch = ['r', 'g', 'b'].map((c) => blur(crop((i) => (inF(i) ? faceL[c][i] : 0)), bw, bh, 5));
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const i = (by0 + y) * w + bx0 + x, k = y * bw + x;
        if (!zone[i] || !inF(i) || bwt[k] < 1e-3) continue;
        (faceL.r[i] = ch[0][k] / bwt[k]), (faceL.g[i] = ch[1][k] / bwt[k]), (faceL.b[i] = ch[2][k] / bwt[k]);
      }
  }

  function restCheck(F, back, faceL, eyesL, hair, backExtra = null, frontExtra = null) {
    const { w, h } = F, n = w * h;
    let sum = 0, off = 0, cnt = 0;
    const stack = blank(w, h), diff = blank(w, h);
    const TINT = {
      backExtra: [0, 200, 140],
      back: [70, 120, 255],
      face: [255, 220, 0],
      eyes: [0, 230, 230],
      hair: [255, 0, 200],
      frontExtra: [255, 140, 0],
    };
    const over = (dst, Lr, i) => {
      const a = Lr.a[i];
      if (a <= 0) return false;
      dst[0] = Lr.r[i] * a + dst[0] * (1 - a);
      dst[1] = Lr.g[i] * a + dst[1] * (1 - a);
      dst[2] = Lr.b[i] * a + dst[2] * (1 - a);
      dst[3] = a + dst[3] * (1 - a);
      return a > 0.5;
    };
    const order = [
      ['backExtra', backExtra],
      ['back', back],
      ['face', faceL],
      ['eyes', eyesL],
      ['hair', hair],
      ['frontExtra', frontExtra],
    ];
    for (let i = 0; i < n; i++) {
      const c = [0, 0, 0, 0];
      let top = null;
      for (const [k, Lr] of order) if (Lr && over(c, Lr, i)) top = k;
      stack.a[i] = c[3];
      if (c[3] > 0) (stack.r[i] = c[0] / c[3]), (stack.g[i] = c[1] / c[3]), (stack.b[i] = c[2] / c[3]);
      let tint = null;
      if (F.a[i] >= 0.99) {
        const d = c[3] < 0.5 ? 255 : Math.max(Math.abs(c[0] / c[3] - F.r[i]), Math.abs(c[1] / c[3] - F.g[i]), Math.abs(c[2] / c[3] - F.b[i]));
        sum += d;
        cnt++;
        if (d > 40) (off++, (tint = top ? TINT[top] : [255, 40, 40]));
      } else if (F.a[i] < 0.5 && c[3] > 0.5) tint = [255, 255, 255];
      diff.a[i] = Math.max(F.a[i], c[3]);
      const col = tint || [F.r[i] * 0.35, F.g[i] * 0.35, F.b[i] * 0.35];
      (diff.r[i] = col[0]), (diff.g[i] = col[1]), (diff.b[i] = col[2]);
    }
    const denom = Math.max(cnt, 1);
    return { rest: { meanDiff: +(sum / denom).toFixed(2), off: +(off / denom).toFixed(4) }, stack, diff };
  }

  function measureFaceOf(faceL) {
    const { w, h } = faceL, n = w * h;
    const dom = dominantColor(faceL, (i) => faceL.a[i] > 0.99) || dominantColor(faceL, (i) => faceL.a[i] > 0.5);
    if (!dom) throw new Error('脸层里没有不透明的肤色像素');
    const skin = dom.color;
    const face = fillHoles(mapMask(n, (i) => faceL.a[i] > 0.5), w, h);
    let fb = bbox(face, w, h);
    const round = open(face, w, h, Math.max(1, Math.round(0.1 * fb.w)));
    {
      const { lab: lb, comps } = label(round, w, h);
      if (comps.length) {
        const big = comps.reduce((a, b) => (b.area > a.area ? b : a));
        fb = bbox(mapMask(n, (i) => lb[i] === big.id), w, h);
      }
    }
    const fcx = (fb.x0 + fb.x1) / 2;
    let fcy = 0, fArea = 0;
    for (let i = 0; i < n; i++) if (face[i] && (i % w) >= fb.x0 && (i % w) < fb.x1) (fcy += (i / w) | 0), fArea++;
    fcy /= Math.max(fArea, 1);
    return { skin, skinLab: lab(...skin), face, fb, fcx, fcy };
  }

  function hasNonEmptyAlpha(Lr, minA = 0.01) {
    if (!Lr) return false;
    for (let i = 0; i < Lr.a.length; i++) if (Lr.a[i] > minA) return true;
    return false;
  }

  async function assemblePack({ F, backExtra = null, back, faceL, hair, eyesL, frontExtra = null, eyeSpec, pair, eyeCore, skin, skinLab, dark, face, fb, fcx, fcy, opts, step, notes, metaExtra, losslessEyes = false }) {
    const { w, h } = F, n = w * h;

    await step('生成贴图');
    let coreMask = mapMask(n, (i) => back.a[i] > 0.5 || faceL.a[i] > 0.5 || hair.a[i] > 0.5);
    if (!coreMask.some(Boolean)) coreMask = mapMask(n, (i) => F.a[i] > 0.5);
    let cb = bbox(coreMask, w, h);
    if (cb.w <= 0 || cb.h <= 0) cb = { x0: 0, x1: w, y0: 0, y1: h, w, h };
    const side = Math.max(cb.w, cb.h) / FILL;
    const x0 = (cb.x0 + cb.x1) / 2 - side / 2;
    const y0 = (cb.y0 + cb.y1) / 2 - side / 2;
    const kScale = OUT / side;
    const encode = (Lr, quality = 0.92, png = false) => {
      const id = new ImageData(w, h);
      for (let i = 0; i < n; i++) {
        id.data[i * 4] = Lr.r[i];
        id.data[i * 4 + 1] = Lr.g[i];
        id.data[i * 4 + 2] = Lr.b[i];
        id.data[i * 4 + 3] = Math.round(clamp01(Lr.a[i]) * 255);
      }
      const c0 = canvas(w, h);
      c0.getContext('2d').putImageData(id, 0, 0);
      const out = canvas(OUT, OUT);
      const ctx = out.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(c0, -x0 * kScale, -y0 * kScale, w * kScale, h * kScale);
      if (png) return out.toDataURL('image/png');
      const url = out.toDataURL('image/webp', quality);
      return url.startsWith('data:image/webp') ? url : out.toDataURL('image/png');
    };
    const encodeDrawnEyes = (spec) => {
      const dst = blank(OUT, OUT);
      for (const e of spec.eyes)
        drawSuperellipse(dst, (e.cx - x0) * kScale, (e.cy - y0) * kScale, e.rx * kScale, e.ry * kScale, spec.exp, e.rgb);
      const id = new ImageData(OUT, OUT);
      for (let i = 0; i < OUT * OUT; i++) {
        id.data[i * 4] = Math.round(dst.r[i]);
        id.data[i * 4 + 1] = Math.round(dst.g[i]);
        id.data[i * 4 + 2] = Math.round(dst.b[i]);
        id.data[i * 4 + 3] = Math.round(clamp01(dst.a[i]) * 255);
      }
      const out = canvas(OUT, OUT);
      out.getContext('2d').putImageData(id, 0, 0);
      return out.toDataURL('image/png');
    };
    const hasBackExtra = hasNonEmptyAlpha(backExtra, 0.01);
    const hasFrontExtra = hasNonEmptyAlpha(frontExtra, 0.01);
    const layers = {
      ...(hasBackExtra ? { backExtra: encode(backExtra, 0.96) } : {}),
      back: encode(back, 0.94),
      face: encode(faceL, 0.94),
      hair: encode(hair, 0.94),
      eyes: pair ? (eyeSpec ? encodeDrawnEyes(eyeSpec) : encode(eyesL, 0.95, losslessEyes)) : null,
      ...(hasFrontExtra ? { frontExtra: encode(frontExtra, 0.96) } : {}),
      flat: encode(F, 0.9),
    };

    const rc = restCheck(
      F,
      back,
      faceL,
      pair ? eyesL : null,
      hair,
      hasBackExtra ? backExtra : null,
      hasFrontExtra ? frontExtra : null,
    );
    const debug = opts.debug ? { stack: encode(rc.stack), restDiff: encode(rc.diff) } : undefined;

    await step('计算头型参数');
    const U = (x) => (x - x0) / side;
    const V = (y) => (y - y0) / side;
    const D = (d) => d / side;
    const sil = Float32Array.from({ length: n }, (_, i) => Math.max(back.a[i], faceL.a[i], hair.a[i]));
    const sk = fitSkull(sil, w, fcx, fcy, fb.w);
    const head = { x: U(sk.cx), y: V(sk.cy), rx: D(sk.rx), ry: D(sk.ry) };
    head.depth = +(0.87 * head.rx).toFixed(4);
    head.profile = 0.8;
    const fUV = { x0: U(fb.x0), x1: U(fb.x1), y0: V(fb.y0), y1: V(fb.y1), cx: U(fcx) };
    const bumps = [
      { x: fUV.cx, y: head.y + 0.23 * head.ry, rx: 1.09 * head.rx, ry: 1.17 * head.ry, depth: 1.03 * head.depth, power: 1, mode: 'max' },
      { x: fUV.cx, y: fUV.y1 - 0.49 * head.ry, r: 0.82 * head.rx, depth: 0.082 * head.rx, mode: 'add' },
    ];
    {
      const out = mapMask(n, (i) => {
        if (sil[i] < 0.5) return false;
        const ex = ((i % w) - sk.cx) / (sk.rx * 1.04), ey = ((i / w) | 0) - sk.cy;
        return ex * ex + (ey / (sk.ry * 1.04)) ** 2 > 1;
      });
      const { comps } = label(out, w, h);
      const ell = Math.PI * sk.rx * sk.ry;
      // Only add rigid 3D skull protrusion lumps for upper hair buns / high ponytails (above ear/cheek level),
      // and clamp radius so side-hair lumps never spill across the character's smooth porcelain face!
      for (const c of comps.filter((c) => c.area > ell * 0.03 && c.cy < sk.cy + 0.18 * sk.ry).sort((p, q) => q.area - p.area).slice(0, 4)) {
        const rawR = 1.45 * Math.sqrt(c.area / Math.PI);
        const faceClearR = Math.hypot(c.cx - fcx, c.cy - fcy) - 0.52 * fb.w;
        const r = Math.min(rawR, Math.max(0, faceClearR));
        if (r > 0.08 * sk.rx) {
          bumps.push({ x: U(c.cx), y: V(c.cy), r: D(r), depth: D(0.4 * r), mode: 'max' });
        }
      }
    }
    let fw = fb.w;
    {
      const y = Math.round(fb.y0 + 0.8 * fb.h);
      let a = w, b = -1;
      for (let x = fb.x0; x < fb.x1; x++) if (face[y * w + x]) (a = Math.min(a, x)), (b = x);
      if (b >= a) fw = Math.min(fb.w, (b - a + 1) / 0.94);
    }
    const faceUV = D(fw);
    const want = FACE_TARGET / Math.max(faceUV, 1e-4);
    const zoom = Math.abs(want - 1) < 0.04 ? 1 : Math.min(Math.max(want, 0.8), 1.35);

    let eyeRig = null, eyeY = null, eyeH = null, eyeL = null, eyeR = null, eyeMeta = null;
    if (pair) {
      const [p, q] = pair.eyes;
      const ew = D((p.x1 - p.x0 + q.x1 - q.x0) / 2);
      eyeH = D((p.y1 - p.y0 + q.y1 - q.y0) / 2);
      eyeY = V((p.cy + q.cy) / 2);
      eyeL = U(p.cx);
      eyeR = U(q.cx);
      const xr = Math.min(Math.max(0.225 * ew, 0.0275 * D(fb.w)), 0.035 * D(fb.w));
      const ewF = (p.x1 - p.x0 + q.x1 - q.x0) / 2 / fw, ehF = (p.y1 - p.y0 + q.y1 - q.y0) / 2 / fw;
      const grow = EYE_TARGET / Math.sqrt(ewF * ehF);
      const scale = grow < 1.05 ? 1 : Math.min(grow, 1.4);
      const r3 = (v) => Math.round(v * 1e3) / 1e3;
      eyeMeta = { w: r3(ewF), h: r3(ehF), gap: r3((q.cx - p.cx) / fw), scale: r3(scale), ...(eyeSpec ? { drawn: true, exp: r3(eyeSpec.exp) } : {}) };
      let light = 1;
      {
        const all3 = [[], [], []], sides = [[[], [], []], [[], [], []]];
        const mid = (p.cx + q.cx) / 2;
        for (let i = 0; i < n; i++)
          if (eyeCore[i] && eyesL.a[i] > 0.99)
            for (const [k, v] of [eyesL.r[i], eyesL.g[i], eyesL.b[i]].entries()) all3[k].push(v), sides[i % w < mid ? 0 : 1][k].push(v);
        const measure = ([rs, gs, bs]) => {
          const rgb = [median(rs), median(gs), median(bs)];
          const c = lab(...rgb);
          let same = 0;
          for (let k = 0; k < rs.length; k++) if (Math.hypot(...lab(rs[k], gs[k], bs[k]).map((v, j) => v - c[j])) < 12) same++;
          return { rgb, c, solid: rs.length > 0 && same / rs.length > 0.8 };
        };
        const hi = Math.min(52, skinLab[0] - 35);
        const darken = ({ rgb, c, solid }) => {
          if (!solid || c[0] <= hi + 2) return 1;
          const Lf = (k) => lab(...rgb.map((v) => v * k))[0];
          let a = 0.2, b = 1;
          for (let it = 0; it < 30; it++) {
            const m = (a + b) / 2;
            if (Lf(m) < hi) a = m;
            else b = m;
          }
          return (a + b) / 2;
        };
        const both = measure(all3);
        const each = both.solid ? null : sides.map(measure);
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
          eyeMeta.solid = both.solid;
        }
      }
      eyeRig = {
        mode: 'sprite', perDeg: xr / 29, x: [-xr, xr], y: [-0.72 * xr, 0.63 * xr],
        at: [eyeL, eyeR, eyeY], scale,
        ...(light !== 1 ? { light } : {}),
      };
    }

    const frontA = hair.a;
    const fH = fUV.y1 - fUV.y0, fW = fUV.x1 - fUV.x0;
    const root = eyeY != null ? eyeY - 0.82 * eyeH : fUV.y0 + 0.33 * fH;
    const full = eyeY != null ? eyeY + 0.2 * eyeH : fUV.y0 + 0.58 * fH;
    let lx0 = eyeL != null ? eyeL - 0.1 * (eyeR - eyeL) : fUV.cx - 0.25 * fW;
    let lx1 = eyeR != null ? eyeR + 0.1 * (eyeR - eyeL) : fUV.cx + 0.25 * fW;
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
    const roundAll = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? r4(v) : v)));
    const rig = roundAll({
      head,
      bumps,
      outlineFill: 0,
      hairDepth: 0.163 * head.rx,
      backDepth: -0.19 * head.rx,
      hairRamp: [V(fb.y0 + 0.42 * fb.h), V(fb.y0 + 0.75 * fb.h)],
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

    let maxExtent = 0.5;
    for (const extra of [hasBackExtra ? backExtra : null, hasFrontExtra ? frontExtra : null]) {
      if (!extra) continue;
      for (let i = 0; i < n; i++) {
        if (extra.a[i] <= 0.05) continue;
        const u = U(i % w), v = V((i / w) | 0);
        const d = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5));
        if (d > maxExtent) maxExtent = d;
      }
    }
    if (maxExtent > 0.5001) rig.extraExtent = r4(maxExtent);

    if (opts.preset || opts.eyeStyle || opts.frontExtraMode || opts.frontExtraOpacity != null) {
      applyWuwaPreset(rig, opts.preset || null, {
        extraExtent: maxExtent,
        frontExtraMode: opts.frontExtraMode,
        frontExtraOpacity: opts.frontExtraOpacity,
        eyeStyle: opts.eyeStyle,
      });
    }
    if (layers.frontExtra && !rig.frontExtra) {
      rig.frontExtra = {
        mode: opts.frontExtraMode ?? 'crown',
        opacity: r4(opts.frontExtraOpacity ?? 1),
      };
    }
    if (layers.backExtra && rig.backExtraDepth == null) {
      rig.backExtraDepth = r4(-0.38 * head.rx);
    }

    const version = opts.preset || opts.eyeStyle === 'wuwa' || layers.backExtra || layers.frontExtra ? 2 : 1;

    return {
      format: 'bot-avatar-pack',
      version,
      name: opts.name || '',
      created: new Date().toISOString(),
      rig,
      layers,
      meta: {
        skin: skin.map(Math.round), dark: dark.map(Math.round), eyes: eyeMeta,
        face: { w: Math.round(faceUV * 1e3) / 1e3 },
        rest: rc.rest,
        ...metaExtra,
        notes,
      },
      ...(debug ? { debug } : {}),
    };
  }

  async function buildLayers(src, opts = {}) {
    const progress = opts.onProgress || (() => {});
    const step = async (msg) => {
      progress(msg);
      await new Promise((r) => setTimeout(r, 0));
    };
    const notes = [];
    const w = WORK, h = WORK, n = w * h;
    // By default, self-draw sharp vector eyes whenever no eyes image is given OR opts.drawEyes is true.
    const drawEyes = opts.drawEyes ?? !src.eyes;

    await step('读取图片');
    const F = await loadLayer(src.flat);
    const L = {}, extraL = {}, alignment = {};
    for (const k of ORDER) {
      if (!src[k]) continue;
      try {
        L[k] = await loadLayer(src[k]);
      } catch (e) {
        notes.push(`${k} 层是空的（${e.message}），没有用它。`);
      }
    }
    for (const k of ['backExtra', 'frontExtra']) {
      if (!src[k]) continue;
      try {
        extraL[k] = await loadExtraLayer(src[k]);
      } catch (e) {
        notes.push(`${k} 层是空的（${e.message}），没有用它。`);
      }
    }
    if (!L.face) throw new Error('没有脸那一层');
    for (const [k, t] of Object.entries(opts.jitter || {})) {
      if (L[k]) L[k] = warp(L[k], t);
      if (extraL[k]) extraL[k] = warp(extraL[k], t);
    }

    await step('对齐各层');
    const T = alignAll(F, L);
    for (const k of Object.keys(L)) {
      const t = T[k];
      if (Math.abs(t.s - 1) > 0.001 || t.dx || t.dy) L[k] = warp(L[k], t);
      alignment[k] = { s: t.s, dx: +t.dx.toFixed(1), dy: +t.dy.toFixed(1), agree: +agreement(F, L[k]).toFixed(3) };
    }
    const empty = () => ({ w, h, r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n), a: new Float32Array(n) });
    const hasHair = !!L.hair;
    const backExtra = extraL.backExtra || null;
    const frontExtra = extraL.frontExtra || null;
    const back = L.back || empty(), faceL = L.face;
    let hair = L.hair || empty();
    let eyesL = L.eyes || null;

    const colorFix = {};
    if (opts.repair !== false) {
      const solid = (X, i) => X && X.a[i] > 0.5;
      colorFix.face = matchColor(
        F,
        faceL,
        (i) => !solid(hair, i) && !solid(eyesL, i) && Math.max(Math.abs(F.r[i] - faceL.r[i]), Math.abs(F.g[i] - faceL.g[i]), Math.abs(F.b[i] - faceL.b[i])) < 55,
      );
      if (hasHair) colorFix.hair = matchColor(F, hair, () => true);
      for (const k of Object.keys(colorFix)) if (!colorFix[k]) delete colorFix[k];
    }

    const measureFace = () => measureFaceOf(faceL);

    const repairs = { patch: 0, peel: 0, hairCut: 0, hairPaste: 0, faceClip: 0 };
    if (opts.repair !== false) {
      for (let i = 0; i < n; i++) {
        if (hair.a[i] > F.a[i]) hair.a[i] = F.a[i];
        if (eyesL && eyesL.a[i] > F.a[i]) eyesL.a[i] = F.a[i];
        if (faceL.a[i] > F.a[i] && hair.a[i] < 0.5) faceL.a[i] = F.a[i];
      }
      if (hasHair) {
        repairs.faceClip = clipFace(F, back, faceL, hair);
      } else {
        // Without a separate hair layer, trim any bald crown of faceL outside back's dark cavity
        // where ① matches `back` (crown/flowers/top hair), preserving exposed ears & cheeks.
        const c = dominantColor(back, (i) => faceL.a[i] > 0.99 && back.a[i] > 0.99);
        if (c) {
          const fill = c.color;
          const hole = mapMask(n, (i) => back.a[i] > 0.5 && Math.max(Math.abs(back.r[i] - fill[0]), Math.abs(back.g[i] - fill[1]), Math.abs(back.b[i] - fill[2])) < 40);
          let fa = 0, ih = 0;
          for (let i = 0; i < n; i++) if (faceL.a[i] > 0.5) (fa++, hole[i] && ih++);
          if (ih >= fa * 0.4) {
            const keep = dilate(hole, w, h, 4);
            for (let i = 0; i < n; i++) if (faceL.a[i] > 0 && !keep[i] && near(F, back, i)) (faceL.a[i] = 0), repairs.faceClip++;
          }
        }
      }
    }

    // Extract & vector-draw eyes BEFORE peel/fixHair/extractFrontHair so dark eyes whose tone
    // resembles `back` are never mistaken for exposed back-layer holes or front hair.
    let pair = null, eyeCore = new Uint8Array(n), eyeSpec = null;
    const fm0 = measureFace();
    if (drawEyes) {
      await step('提取并绘制眼睛');
      const res = extractAndDrawEyes(F, faceL, hair, fm0.face, fm0.fb, fm0.fcx, fm0.skin, eyesL);
      pair = res.pair;
      eyeCore = res.eyeCore;
      eyesL = res.eyesL;
      eyeSpec = res.spec;
      if (!pair) notes.push('没认出眼睛，头像只会转头、眼睛不会单独动。');
    }

    if (!hasHair) {
      await step('提取前发层');
      const extraBlock =
        backExtra || frontExtra
          ? mapMask(
              n,
              (i) =>
                (backExtra && backExtra.a[i] > 0.5 && back.a[i] < 0.5 && faceL.a[i] < 0.5) ||
                (frontExtra && frontExtra.a[i] > 0.8 && near(F, frontExtra, i)),
            )
          : null;
      hair = extractFrontHair(F, back, faceL, eyesL, eyeCore, pair, fm0.face, fm0.fb, fm0.skin, extraBlock);
    }

    if (opts.repair !== false) {
      if (hasHair) {
        ({ cut: repairs.hairCut, paste: repairs.hairPaste } = fixHair(F, back, faceL, hair, eyesL));
        repairs.hairGaps = closeHairGaps(F, hair);
        repairs.hairEdges = hairEdges(F, hair);
      }
      repairs.peel = peel(F, back, faceL, hair, eyesL);
      if (!hasHair) repairs.faceClip += clipFace(F, back, faceL, hair);
      const covered = (i) =>
        back.a[i] > 0.5 ||
        faceL.a[i] > 0.5 ||
        hair.a[i] > 0.5 ||
        (eyesL && eyesL.a[i] > 0.5) ||
        (backExtra && backExtra.a[i] > 0.1) ||
        (frontExtra && frontExtra.a[i] > 0.1);
      const patchZone = areas(mapMask(n, (i) => F.a[i] > 0.5 && !covered(i)), w, h);
      for (let i = 0; i < n; i++) {
        if (!patchZone[i] || F.a[i] <= 0 || hair.a[i] >= F.a[i]) continue;
        (hair.r[i] = F.r[i]), (hair.g[i] = F.g[i]), (hair.b[i] = F.b[i]), (hair.a[i] = F.a[i]);
        repairs.patch++;
      }
      if (repairs.patch > n * 0.002) notes.push(`有一块 ① 里的东西哪一层都没画（${repairs.patch} 像素），已经从 ① 补进前发层。`);
      if (repairs.peel > n * 0.008) notes.push(`脸层露出了 ① 里不是脸的地方（${repairs.peel} 像素，比如画成了光头），已经挖掉。`);
      if (repairs.hairCut > n * 0.002) notes.push(`前发层有头发画到了脸上（${repairs.hairCut} 像素），已经挖掉。`);
      if (repairs.hairPaste > n * 0.002) notes.push(`前发层把 ① 里头发上的东西画成了头发（${repairs.hairPaste} 像素，比如发饰），已经用 ① 的像素补回前发层。`);
    }

    await step('量脸和眼睛');
    const { skin, skinLab, face, fb, fcx, fcy } = measureFace();
    if (!drawEyes && eyesL) {
      ({ pair, eyeCore } = eyePair(eyesL, fb));
      if (!pair) notes.push('眼睛那一层里没找到左右一对眼睛，头像只会转头、眼睛不会单独动。');
    }

    await step('后发层');
    const darkC = dominantColor(back, (i) => face[i] && back.a[i] > 0.99);
    const dark = darkC ? darkC.color : skin.map((c) => c * 0.5);
    if (opts.repair !== false) repairs.back = assembleBack(F, back, [backExtra, faceL, pair ? eyesL : null, hair, frontExtra]);
    if (opts.preset) recessFloatingChin(back, face, fb);
    else neckFill(back, face, faceL.a, fb, skin, dark);

    for (const [k, a] of Object.entries(alignment))
      if ((k === 'hair' || k === 'eyes') && a.agree < 0.8) notes.push(`${k} 层和第一张对不上（只有 ${(a.agree * 100).toFixed(0)}% 的像素颜色一致），可能被重画了。`);

    return assemblePack({
      F, backExtra, back, faceL, hair, eyesL, frontExtra, eyeSpec, pair, eyeCore, skin, skinLab, dark, face, fb, fcx, fcy, opts, step, notes,
      metaExtra: { alignment, source: 'layers', repairs, colorFix },
    });
  }

  // ---------- Nano Banana 3 Layered SVG support ----------
  function prettifyLayerName(id, fallback) {
    const raw = (id || fallback || '').replace(/^(subject|layer|group)[-_]+/i, '').replace(/[-_]+/g, ' ').trim();
    if (!raw) return fallback || 'Layer';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  function guessSvgRole(id) {
    const s = (id || '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/[-_]+/g, ' ');
    if (/\b(bg|background|backdrop|canvas)\b/.test(s)) return 'ignore';
    if (/\b(eye|eyes|pupil|pupils|iris)\b/.test(s)) return 'eyes';
    if (/\b(halo|back extra|backextra|hairpin|hair pin|kanzashi|back ribbon|back ornament|wing|wings)\b/.test(s)) return 'backExtra';
    if (/\b(veil|front extra|frontextra|horn|horns|headband|head band|hairband|hair band|hairclip|hair clip|crown|flower|floral|lily|tiara|headwear)\b/.test(s)) return 'frontExtra';
    if (/\b(back hair|rear hair|back|behind|tail|ponytail|twintail|bun)\b/.test(s)) return 'back';
    if (/\b(front hair|bangs|bang|fringe|side hair|side lock|locks)\b/.test(s)) return 'hair';
    if (/\b(face|skin|blush|cheek|head)\b/.test(s) && !/\b(hair|hat|ornament|ribbon)\b/.test(s)) return 'face';
    return null;
  }

  function loadImageEl(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('图层图片解码失败'));
      img.src = src;
    });
  }

  function parseTranslate(str) {
    if (!str) return [0, 0];
    const m = str.match(/translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)/);
    return m ? [parseFloat(m[1]) || 0, parseFloat(m[2]) || 0] : [0, 0];
  }

  // Parse a layered SVG (e.g. Nano Banana 3 native layer split) into full-canvas transparent RGBA
  // layers in exact bottom-to-top render order, with automatic role suggestions.
  async function parseSvgLayers(input) {
    const text = typeof input === 'string' ? input : await input.text();
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.querySelector('parsererror') || !doc.documentElement || doc.documentElement.localName !== 'svg')
      throw new Error('这不是有效的 SVG 文件');
    const svg = doc.documentElement;
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const vx = vb.length === 4 && Number.isFinite(vb[0]) ? vb[0] : 0;
    const vy = vb.length === 4 && Number.isFinite(vb[1]) ? vb[1] : 0;
    const vw = vb.length === 4 && vb[2] > 0 ? vb[2] : parseFloat(svg.getAttribute('width') || '') || 1024;
    const vh = vb.length === 4 && vb[3] > 0 ? vb[3] : parseFloat(svg.getAttribute('height') || '') || 1024;

    const byId = new Map();
    for (const el of svg.querySelectorAll('[id]')) byId.set(el.getAttribute('id'), el);

    const serializer = new XMLSerializer();
    const defsXml = Array.from(svg.children)
      .filter((el) => el.localName === 'defs' || el.localName === 'style')
      .map((el) => serializer.serializeToString(el))
      .join('');

    const getHref = (el) => el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
    const isSolidBg = (el, id) => {
      if (/\b(bg|background|backdrop)\b/i.test(id || '') && el.localName !== 'image' && !el.querySelector('image')) return true;
      if (el.localName === 'rect' && !id) return true;
      return false;
    };

    const unwrapTarget = (node) => {
      let target = node;
      let id = node.getAttribute('id') || '';
      let extraTx = 0, extraTy = 0;
      const seen = new Set();
      for (let hop = 0; hop < 16; hop++) {
        if (seen.has(target)) break;
        seen.add(target);
        if (target.localName === 'use') {
          const ref = getHref(target).replace(/^#/, '');
          if (!ref || !byId.has(ref)) return null;
          const [utx, uty] = parseTranslate(target.getAttribute('transform'));
          extraTx += (parseFloat(target.getAttribute('x') || '0') || 0) + utx;
          extraTy += (parseFloat(target.getAttribute('y') || '0') || 0) + uty;
          id = id || ref;
          target = byId.get(ref);
          continue;
        }
        if (target.localName === 'g') {
          const kids = Array.from(target.children).filter((c) => !['defs', 'style', 'metadata', 'title', 'desc'].includes(c.localName));
          if (kids.length === 1 && (kids[0].localName === 'use' || kids[0].localName === 'g')) {
            const [gtx, gty] = parseTranslate(target.getAttribute('transform'));
            extraTx += gtx;
            extraTy += gty;
            id = id || target.getAttribute('id') || '';
            target = kids[0];
            continue;
          }
        }
        break;
      }
      return { target, id, extraTx, extraTy };
    };

    const entries = [];
    for (const child of Array.from(svg.children)) {
      const tag = child.localName;
      if (['defs', 'style', 'metadata', 'title', 'desc'].includes(tag)) continue;
      if (!['use', 'g', 'image'].includes(tag)) continue;
      const resolved = unwrapTarget(child);
      if (!resolved) continue;
      const { target, id, extraTx, extraTy } = resolved;
      if (isSolidBg(target, id)) continue;
      entries.push({ target, id: id || `layer-${entries.length + 1}`, extraTx, extraTy });
    }

    if (!entries.length) throw new Error('这个 SVG 里没有找到可用图层');

    const parsed = [];
    for (let idx = 0; idx < entries.length; idx++) {
      const { target, id, extraTx, extraTy } = entries[idx];
      const imgs = target.localName === 'image' ? [target] : Array.from(target.querySelectorAll('image'));
      let src = null;

      if (imgs.length === 1 && target.querySelectorAll('path,circle,ellipse,polygon,polyline,rect,text').length === 0) {
        const imEl = imgs[0];
        const href = getHref(imEl);
        if (!href) continue;
        const [gtx, gty] = target === imEl ? [0, 0] : parseTranslate(target.getAttribute('transform'));
        const [itx, ity] = parseTranslate(imEl.getAttribute('transform'));
        const ix = (parseFloat(imEl.getAttribute('x') || '0') || 0) + gtx + itx + extraTx - vx;
        const iy = (parseFloat(imEl.getAttribute('y') || '0') || 0) + gty + ity + extraTy - vy;
        const iw = parseFloat(imEl.getAttribute('width') || '') || vw;
        const ih = parseFloat(imEl.getAttribute('height') || '') || vh;
        const identity = Math.abs(ix) < 0.5 && Math.abs(iy) < 0.5 && Math.abs(iw - vw) < 0.5 && Math.abs(ih - vh) < 0.5;
        if (identity && href.startsWith('data:image/png')) {
          src = href;
        } else {
          const im = await loadImageEl(href);
          const c = canvas(Math.round(vw), Math.round(vh));
          c.getContext('2d').drawImage(im, ix, iy, iw, ih);
          src = c.toDataURL('image/png');
        }
      } else {
        // Pure vector <g> (or mixed vector + image): rasterize onto a clean full-canvas transparent PNG
        const clone = target.cloneNode(true);
        const wrap = extraTx || extraTy ? `<g transform="translate(${extraTx},${extraTy})">${serializer.serializeToString(clone)}</g>` : serializer.serializeToString(clone);
        const xml = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">${defsXml}${wrap}</svg>`;
        const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
        try {
          const im = await loadImageEl(url);
          const c = canvas(Math.round(vw), Math.round(vh));
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          src = c.toDataURL('image/png');
        } finally {
          URL.revokeObjectURL(url);
        }
      }

      parsed.push({
        id,
        name: prettifyLayerName(id, `Layer ${idx + 1}`),
        src,
        role: guessSvgRole(id),
      });
    }

    // Second pass: classify remaining layers (crowns, ornaments, ribbons, etc.) by Z-order relative to Face.
    const faceIdx = parsed.findIndex((l) => l.role === 'face');
    for (let i = 0; i < parsed.length; i++) {
      if (parsed[i].role) continue;
      if (faceIdx >= 0) parsed[i].role = i > faceIdx ? 'hair' : 'back';
      else parsed[i].role = i === 0 ? 'back' : 'hair';
    }
    return { width: Math.round(vw), height: Math.round(vh), layers: parsed };
  }

  // Build a <bot-avatar> pack directly from native RGBA transparent layers (zero green-screen
  // keying, zero alignment search). Layers in each bucket are composited in their exact Z-order.
  async function buildFromSvgLayers(items, opts = {}) {
    const progress = opts.onProgress || (() => {});
    const step = async (msg) => {
      progress(msg);
      await new Promise((r) => setTimeout(r, 0));
    };
    const notes = [];
    const w = WORK, h = WORK, n = w * h;
    const active = items.filter((it) => it && it.src && it.role && it.role !== 'ignore');
    if (!active.some((it) => it.role === 'face')) throw new Error('请至少指定一个图层作为「脸」');

    await step('合成透明图层');
    const loaded = await Promise.all(active.map(async (it) => ({ ...it, img: await loadImageEl(it.src) })));

    const composeBucket = (list) => {
      const p = blank(w, h);
      if (!list.length) return p;
      const c = canvas(w, h);
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      for (const it of list) ctx.drawImage(it.img, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      for (let i = 0; i < n; i++) {
        p.r[i] = d[i * 4];
        p.g[i] = d[i * 4 + 1];
        p.b[i] = d[i * 4 + 2];
        p.a[i] = d[i * 4 + 3] / 255;
      }
      return p;
    };

    const backExtraItems = loaded.filter((it) => it.role === 'backExtra');
    const backItems = loaded.filter((it) => it.role === 'back');
    const faceItems = loaded.filter((it) => it.role === 'face');
    const eyeItems = loaded.filter((it) => it.role === 'eyes');
    const hairItems = loaded.filter((it) => it.role === 'hair');
    const frontExtraItems = loaded.filter((it) => it.role === 'frontExtra');

    const F = composeBucket([
      ...backExtraItems,
      ...backItems,
      ...faceItems,
      ...eyeItems,
      ...hairItems,
      ...frontExtraItems,
    ]);
    const backExtra = backExtraItems.length ? composeBucket(backExtraItems) : null;
    const back = composeBucket(backItems);
    const faceL = composeBucket(faceItems);
    const hair = composeBucket(hairItems);
    let eyesL = eyeItems.length ? composeBucket(eyeItems) : null;
    const frontExtra = frontExtraItems.length ? composeBucket(frontExtraItems) : null;

    await step('量脸和眼睛');
    const { skin, skinLab, face, fb, fcx, fcy } = measureFaceOf(faceL);

    let pair = null, eyeCore = new Uint8Array(n), eyeSpec = null;
    const forceRedraw = opts.redrawEyes === true;
    if (eyesL && !forceRedraw) {
      ({ pair, eyeCore } = eyePair(eyesL, fb));
      if (!pair) notes.push('眼睛图层里没找到左右一对眼睛，头像只会转头、眼睛不会单独动。');
      else {
        // Safety net: if the face layer still has eye pixels drawn inside eyeCore, paint them out cleanly
        const PL = labPlanes(faceL);
        let dirty = 0, total = 0;
        for (let i = 0; i < n; i++) {
          if (!eyeCore[i] || faceL.a[i] < 0.5) continue;
          total++;
          if (dE(PL, i, skinLab) > 15) dirty++;
        }
        if (total > 0 && dirty / total > 0.1) paintOut(faceL, eyeCore);
      }
    } else {
      await step('提取并绘制眼睛');
      const coreF = frontExtraItems.length || backExtraItems.length
        ? composeBucket([...backItems, ...faceItems, ...eyeItems, ...hairItems])
        : F;
      const res = extractAndDrawEyes(coreF, faceL, hair, face, fb, fcx, skin, eyesL);
      pair = res.pair;
      eyeCore = res.eyeCore;
      eyesL = res.eyesL;
      eyeSpec = res.spec;
      if (!pair) notes.push('没认出眼睛，头像只会转头、眼睛不会单独动。');
    }

    await step('后发层');
    const darkC = dominantColor(back, (i) => face[i] && back.a[i] > 0.99);
    const dark = darkC ? darkC.color : skin.map((c) => c * 0.5);
    if (opts.preset) recessFloatingChin(back, face, fb);
    else neckFill(back, face, faceL.a, fb, skin, dark);

    return assemblePack({
      F, backExtra, back, faceL, hair, eyesL, frontExtra, eyeSpec, pair, eyeCore, skin, skinLab, dark, face, fb, fcx, fcy, opts, step, notes,
      losslessEyes: true,
      metaExtra: { source: 'svg', layerCount: active.length },
    });
  }

  window.AvatarMaker.buildLayers = buildLayers;
  window.AvatarMaker.parseSvgLayers = parseSvgLayers;
  window.AvatarMaker.buildFromSvgLayers = buildFromSvgLayers;
})();

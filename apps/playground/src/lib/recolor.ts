// Live face-skin recoloring for the Maker: shifts skin pixels cleanly to the picked RGB
// while keeping cheek blush natural and leaving non-skin edge pixels untouched.
import type { RGB } from '../composables/maker';

export interface FaceCache {
  src: string;
  origSkin: RGB;
  width: number;
  height: number;
  data: Uint8ClampedArray;
  /** Per-pixel blend weight in [0, 1]: 1 on pure skin, ~0.35 on blush, 0 on far non-skin edges. */
  weights: Float32Array;
}

const srgbToLin = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const rl = srgbToLin(r);
  const gl = srgbToLin(g);
  const bl = srgbToLin(b);
  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047;
  const y = 0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl;
  const z = (0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode layer image'));
    img.src = src;
  });
}

/** Decode a face layer once and precompute per-pixel skin/blush weights in CIELAB. */
export async function prepareFaceCache(src: string, origSkin: RGB): Promise<FaceCache> {
  const img = await loadImg(src);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;

  const [l0, a0, b0] = rgbToLab(origSkin[0], origSkin[1], origSkin[2]);
  const n = width * height;
  const weights = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] === 0) continue;
    const [l, a, b] = rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const d = Math.hypot(l - l0, a - a0, b - b0);
    const skinW = 1 - smoothstep(5, 16, d);
    const blushW = (1 - skinW) * (1 - smoothstep(24, 38, d));
    weights[i] = skinW + 0.35 * blushW;
  }

  return { src, origSkin, width, height, data, weights };
}

/** Produce a recolored WebP data URL synchronously from a prepared FaceCache (~5–10 ms). */
export function renderRecoloredFace(cache: FaceCache, target: RGB): string {
  const { width, height, data, weights, origSkin } = cache;
  const dr = target[0] - origSkin[0];
  const dg = target[1] - origSkin[1];
  const db = target[2] - origSkin[2];

  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(width, height);
  const dst = out.data;
  const n = width * height;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const a = data[o + 3];
    if (a === 0) continue;
    const w = weights[i];
    dst[o] = Math.max(0, Math.min(255, Math.round(data[o] + dr * w)));
    dst[o + 1] = Math.max(0, Math.min(255, Math.round(data[o + 1] + dg * w)));
    dst[o + 2] = Math.max(0, Math.min(255, Math.round(data[o + 2] + db * w)));
    dst[o + 3] = a;
  }
  ctx.putImageData(out, 0, 0);
  const webp = c.toDataURL('image/webp', 0.92);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
}

/** Re-composite the flat fallback image from the current layers (used when saving / downloading). */
export async function composeFlatLayer(layers: {
  backExtra?: string;
  back?: string;
  face: string;
  eyes?: string;
  hair?: string;
  frontExtra?: string;
}): Promise<string> {
  const srcs = [layers.backExtra, layers.back, layers.face, layers.eyes, layers.hair, layers.frontExtra].filter(
    (s): s is string => !!s,
  );
  const imgs = await Promise.all(srcs.map(loadImg));
  const width = imgs[0].naturalWidth || 512;
  const height = imgs[0].naturalHeight || 512;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  for (const im of imgs) ctx.drawImage(im, 0, 0, width, height);
  const webp = c.toDataURL('image/webp', 0.9);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
}

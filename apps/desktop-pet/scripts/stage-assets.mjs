import fs from 'node:fs';
import { stylePortrait } from './portrait.mjs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(appRoot, '../..');
const vendorDir = path.join(appRoot, 'vendor');
const avatarsOutDir = path.join(vendorDir, 'avatars');

fs.mkdirSync(avatarsOutDir, { recursive: true });

// 1. Stage @bot-avatar/core self-contained runtime
fs.copyFileSync(
  path.join(repoRoot, 'packages/core/src/bot-avatar.js'),
  path.join(vendorDir, 'bot-avatar.js'),
);

// 2. Stage all 7 Wuthering Waves AvatarPack v2 JSON files
const srcAvatarsDir = path.join(repoRoot, 'avatars/wuwa');
const packFiles = fs.readdirSync(srcAvatarsDir).filter((f) => f.endsWith('.json'));
for (const file of packFiles) {
  const pack = JSON.parse(fs.readFileSync(path.join(srcAvatarsDir, file), 'utf8'));
  const styled = stylePortrait(path.basename(file, '.json'), pack);
  fs.writeFileSync(path.join(avatarsOutDir, file), JSON.stringify(styled));
}

// 3. Generate a crisp Resonator 4-point Tacet-Star PNG icon for System Tray & App Window
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodeRgbaPng(size, pixelFn) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const rowOff = y * (1 + size * 4);
    raw[rowOff] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelFn(x, y, size);
      const p = rowOff + 1 + x * 4;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
      raw[p + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawStarIcon(x, y, size) {
  const nx = ((x + 0.5) / size) * 2 - 1;
  const ny = ((y + 0.5) / size) * 2 - 1;
  const r = Math.hypot(nx, ny);
  if (r > 0.96) return [0, 0, 0, 0];

  // Rounded dark astral disc + glowing cyan-gold 4-point Resonator star
  const discAlpha = Math.max(0, Math.min(1, (0.95 - r) * size * 0.45));
  // 4-point astroid star: |nx|^0.55 + |ny|^0.55 <= 0.78
  const starDist = Math.pow(Math.abs(nx), 0.58) + Math.pow(Math.abs(ny), 0.58);
  const starMask = Math.max(0, Math.min(1, (0.82 - starDist) * 7.5));
  const coreMask = Math.max(0, Math.min(1, (0.42 - r) * 5.0));

  // Base deep midnight navy (#121826) with cyan rim
  const rim = Math.max(0, 1 - Math.abs(r - 0.84) * 11) * 0.7;
  let cr = 18 + 75 * rim;
  let cg = 26 + 195 * rim;
  let cb = 44 + 210 * rim;

  // Blend astral cyan-to-warm-gold star
  if (starMask > 0) {
    const sr = 125 + 130 * coreMask;
    const sg = 228 + 25 * coreMask;
    const sb = 255;
    cr = cr * (1 - starMask) + sr * starMask;
    cg = cg * (1 - starMask) + sg * starMask;
    cb = cb * (1 - starMask) + sb * starMask;
  }

  return [
    Math.round(Math.min(255, cr)),
    Math.round(Math.min(255, cg)),
    Math.round(Math.min(255, cb)),
    Math.round(discAlpha * 255),
  ];
}

fs.writeFileSync(path.join(vendorDir, 'tray-icon.png'), encodeRgbaPng(32, drawStarIcon));
fs.writeFileSync(path.join(vendorDir, 'app-icon.png'), encodeRgbaPng(256, drawStarIcon));

// 4. Phase 14: 若 playground/dist 已构建，则同步为离线工坊静态资源 vendor/workshop
//    （不存在则静默跳过，绝不破坏单独跑 desktop-pet.test.mjs 的场景）
const playgroundDist = path.resolve(repoRoot, 'apps/playground/dist');
const workshopVendorDir = path.join(vendorDir, 'workshop');
if (fs.existsSync(path.join(playgroundDist, 'index.html'))) {
  fs.rmSync(workshopVendorDir, { recursive: true, force: true });
  fs.cpSync(playgroundDist, workshopVendorDir, { recursive: true });
  console.log('[desktop-pet] Staged offline workshop (playground/dist -> vendor/workshop)');
}

console.log(`[desktop-pet] Staged @bot-avatar/core + ${packFiles.length} WuWa packs into vendor/`);

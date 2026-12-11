import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPackQa } from '../tools/wuwa-pipeline/qa-grid.mjs';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function encodeRgbaPngDataUrl(width, height, paintFn) {
  const rgba = new Uint8Array(width * height * 4);
  paintFn(rgba, width, height);

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0 (None)
    const srcStart = y * width * 4;
    raw.set(rgba.subarray(srcStart, srcStart + width * 4), rowStart + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = deflateSync(raw, { level: 1 });
  const png = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function setPx(rgba, w, x, y, r, g, b, a = 255) {
  const i = (y * w + x) * 4;
  rgba[i] = r;
  rgba[i + 1] = g;
  rgba[i + 2] = b;
  rgba[i + 3] = a;
}

function buildSyntheticV2Pack({ clipBorder = false, chinDarkBowl = false } = {}) {
  const S = 1024;

  // 1. backExtra: floating cyan-gold halo well inside bleed (or right up to texture edge when clipBorder=true)
  const backExtra = encodeRgbaPngDataUrl(S, S, (rgba, w, h) => {
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        if (clipBorder) {
          const r = Math.hypot(u - 0.5, v - 0.5);
          const nearEdge = x < 10 || x >= w - 10 || y < 10 || y >= h - 10;
          if (nearEdge || (r >= 0.45 && r <= 0.50)) {
            setPx(rgba, w, x, y, 70, 225, 255, 240);
          }
        } else {
          const r = Math.hypot(u - 0.5, v - 0.42);
          if (r >= 0.31 && r <= 0.355 && v < 0.76) {
            setPx(rgba, w, x, y, 90, 225, 255, 230);
          }
        }
      }
    }
  });

  // 2. back: clean upper/side back hair + shaded neck behind lower face, open gap below chin (unless chinDarkBowl=true)
  const back = encodeRgbaPngDataUrl(S, S, (rgba, w, h) => {
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const dx = (u - 0.5) / 0.31;
        const dy = (v - 0.48) / 0.30;
        if (dx * dx + dy * dy <= 1.0 && v <= 0.785) {
          if (v > 0.66 && Math.abs(u - 0.5) < 0.22) {
            // Shaded neck/jaw underside behind lower face
            setPx(rgba, w, x, y, 185, 170, 160, 255);
          } else {
            setPx(rgba, w, x, y, 64, 92, 148, 255);
          }
        }
        if (chinDarkBowl && u >= 0.40 && u <= 0.60 && v >= 0.78 && v <= 0.92) {
          // Defective dark hair bowl directly underneath the chin
          setPx(rgba, w, x, y, 26, 30, 44, 255);
        }
      }
    }
  });

  // 3. face: round mochi face centered at (0.5, 0.56) with ry=0.24 -> chin ends cleanly at v=0.80
  const face = encodeRgbaPngDataUrl(S, S, (rgba, w, h) => {
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const dx = (u - 0.5) / 0.25;
        const dy = (v - 0.56) / 0.24;
        const d = Math.hypot(dx, dy);
        if (d <= 1.0) {
          const edgeAlpha = d > 0.985 ? Math.round(((1.0 - d) / 0.015) * 255) : 255;
          setPx(rgba, w, x, y, 250, 232, 218, edgeAlpha);
        }
      }
    }
  });

  // 4. eyes: crisp symmetric eye sprites
  const eyes = encodeRgbaPngDataUrl(S, S, (rgba, w, h) => {
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        for (const cx of [0.39, 0.61]) {
          const dx = (u - cx) / 0.042;
          const dy = (v - 0.58) / 0.056;
          const d = Math.hypot(dx, dy);
          if (d <= 1.0) {
            const a = d > 0.96 ? Math.round(((1.0 - d) / 0.04) * 255) : 255;
            setPx(rgba, w, x, y, 65, 118, 212, a);
          }
        }
      }
    }
  });

  // 5. hair: bangs across forehead + left/right hanging side locks with open gap below chin
  const hair = encodeRgbaPngDataUrl(S, S, (rgba, w, h) => {
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const inBangs =
          v >= 0.25 &&
          v <= 0.49 &&
          Math.abs(u - 0.5) <= 0.27 &&
          Math.hypot((u - 0.5) / 0.29, (v - 0.42) / 0.20) <= 1.05;
        const inLeftLock = u >= 0.21 && u <= 0.32 && v >= 0.42 && v <= 0.88;
        const inRightLock = u >= 0.68 && u <= 0.79 && v >= 0.42 && v <= 0.88;
        if (inBangs || inLeftLock || inRightLock) {
          setPx(rgba, w, x, y, 152, 198, 242, 255);
        }
      }
    }
  });

  // 6. frontExtra: translucent butterfly veil draping over crown and outer sides
  const frontExtra = encodeRgbaPngDataUrl(S, S, (rgba, w, h) => {
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const inCrownVeil = v >= 0.18 && v <= 0.31 && Math.abs(u - 0.5) <= 0.28;
        const inSideVeil =
          ((u >= 0.16 && u <= 0.27) || (u >= 0.73 && u <= 0.84)) &&
          v >= 0.28 &&
          v <= 0.84;
        if (inCrownVeil || inSideVeil) {
          setPx(rgba, w, x, y, 195, 228, 255, 148);
        }
      }
    }
  });

  const rig = {
    head: { x: 0.5, y: 0.49, rx: 0.31, ry: 0.295, depth: 0.27, profile: 0.8 },
    bumps: [
      { x: 0.5, y: 0.56, rx: 0.34, ry: 0.34, depth: 0.28, power: 1, mode: 'max' },
      { x: 0.5, y: 0.65, r: 0.25, depth: 0.025, mode: 'add' },
    ],
    outlineFill: 0,
    hairDepth: 0.052,
    backDepth: -0.062,
    hairRamp: [0.38, 0.62],
    hairSide: [0.26, 0.38],
    backExtraDepth: -0.14,
    backExtra: { lag: 0.12, unlit: true },
    frontExtraDepth: 0.085,
    frontExtra: { mode: 'veil', opacity: 0.86, swingScale: 0.65 },
    backShell: { depth: 0.29, taper: [0.52, 0.78], uv: 0.92 },
    locks: {
      root: 0.48,
      full: 0.62,
      x: [0.36, 0.64],
      center: 0.26,
      rootBlur: 0.06,
      swing: 0.35,
      maxSwing: 0.14,
      straighten: [0.72, 0.9, 0],
      width: [1, 0.58, 0.68],
      length: 1,
    },
    shade: 0.45,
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
      at: [0.39, 0.61, 0.58],
      scale: 1,
      perDeg: 0.0006,
      x: [-0.017, 0.017],
      y: [-0.012, 0.011],
    },
    reach: 1.4,
    overflow: clipBorder ? 0 : 0.14,
    ...(clipBorder ? {} : { extraExtent: 0.5 }),
  };

  return {
    format: 'bot-avatar-pack',
    version: 2,
    name: clipBorder ? '裁边缺陷测试包' : chinDarkBowl ? '下巴黑碗缺陷测试包' : '合规六层测试包',
    rig,
    layers: {
      backExtra,
      back,
      face,
      eyes,
      hair,
      frontExtra,
      flat: face,
    },
  };
}

test('pipeline QA grid passes compliant 6-layer synthetic v2 pack and writes valid inspection PNG', async () => {
  const tmpDir = mkdtempSync(join(tmpdir(), 'wuwa-qa-pass-'));
  const outPng = join(tmpDir, 'compliant-qa.png');
  try {
    const pack = buildSyntheticV2Pack();
    const report = await runPackQa(pack, outPng);

    assert.equal(report.ok, true, `expected compliant pack to pass QA, got errors=${JSON.stringify(report.errors)} metrics=${JSON.stringify(report.metrics)}`);
    assert.deepEqual(report.errors, []);
    assert.equal(report.metrics.hasEyes, true);
    assert.equal(report.metrics.borderClipPx, 0);
    assert.ok(report.metrics.chinDarkBowlRatio < 0.02, `expected chinDarkBowlRatio < 0.02, got ${report.metrics.chinDarkBowlRatio}`);
    assert.ok(report.metrics.restOpaquePx > 1000, `expected restOpaquePx > 1000, got ${report.metrics.restOpaquePx}`);

    assert.equal(existsSync(outPng), true, 'expected QA inspection PNG to be written');
    const size = statSync(outPng).size;
    assert.ok(size > 10 * 1024, `expected QA PNG > 10KB, got ${size} bytes`);
    const magic = readFileSync(outPng).subarray(0, 8);
    assert.deepEqual([...magic], [137, 80, 78, 71, 13, 10, 26, 10], 'output file must have valid PNG header');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pipeline QA grid rejects border-clipped pack when halo reaches texture edge with zero overflow', async () => {
  const pack = buildSyntheticV2Pack({ clipBorder: true });
  const report = await runPackQa(pack);

  assert.equal(report.ok, false, 'expected border-clipped pack to fail QA');
  assert.ok(report.errors.includes('border_clip'), `expected border_clip in errors, got ${JSON.stringify(report.errors)}`);
  assert.ok(report.metrics.borderClipPx > 0, `expected borderClipPx > 0, got ${report.metrics.borderClipPx}`);
});

test('pipeline QA grid detects chin dark-bowl defect on look-up pose when dark hair block sits under chin', async () => {
  const pack = buildSyntheticV2Pack({ chinDarkBowl: true });
  const report = await runPackQa(pack);

  assert.equal(report.ok, false, 'expected chin dark-bowl pack to fail QA');
  assert.ok(report.errors.includes('chin_dark_bowl'), `expected chin_dark_bowl in errors, got ${JSON.stringify(report.errors)}`);
  assert.ok(
    report.metrics.chinDarkBowlRatio >= 0.02,
    `expected chinDarkBowlRatio >= 0.02, got ${report.metrics.chinDarkBowlRatio}`
  );
});

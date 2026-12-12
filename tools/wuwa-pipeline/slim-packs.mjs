// Phase 11: 离线批量 WebP 高保真瘦身 + 强制 9 宫格 QA 门禁。
// 压缩任何一个内置角色包后现场跑一次 runPackQa，只有 report.ok === true
// （hasEyes / restOpaquePx>=1000 / borderClipPx===0 / chinDarkBowlRatio<0.02）才落盘保存，
// 否则自动放弃覆盖、保留原文件。
//
// 适配说明：仓库真实 harness 的 evaluate 只接收表达式字符串（不支持 (fn, arg) 签名），
// 因此用 JSON.stringify 把 pack 注入为页面内表达式参数。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withHeadlessPage } from '../lib/chrome-cdp.mjs';
import { runPackQa } from './qa-grid.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packsDir = path.resolve(__dirname, '../../avatars/wuwa');

async function slimAllPacks() {
  const files = fs.readdirSync(packsDir).filter((f) => f.endsWith('.json'));
  let saved = 0;
  let skipped = 0;
  for (const file of files) {
    const fullPath = path.join(packsDir, file);
    const rawStr = fs.readFileSync(fullPath, 'utf8');
    const pack = JSON.parse(rawStr);

    // 每包一个全新无头页面：避免连续解码多包 1024×1024 贴图后的解码器内存压力
    // （harness 的 withHeadlessPage 不回传 fn 返回值，用闭包变量承接）
    let slimmed = null;
    await withHeadlessPage(async ({ evaluate }) => {
      slimmed = await evaluate(`(async () => {
        const inputPack = ${JSON.stringify(pack)};
        const qualities = { face: 0.96, eyes: 0.96, frontExtra: 0.92, flat: 0.86 };
        const nextLayers = { ...inputPack.layers };
        for (const [k, url] of Object.entries(nextLayers)) {
          if (typeof url !== 'string' || !url.startsWith('data:image/png')) continue;
          try {
            const img = new Image();
            img.src = url;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            c.getContext('2d').drawImage(img, 0, 0);
            const wUrl = c.toDataURL('image/webp', qualities[k] ?? 0.90);
            if (wUrl.startsWith('data:image/webp') && wUrl.length < url.length * 0.95) {
              nextLayers[k] = wUrl;
            }
          } catch (err) {
            // 单图层解码/编码失败 → 无损保留原 PNG，绝不中断整批管线
            console.warn('[layer-keep] ' + k + ': ' + (err && err.message || err));
          }
        }
        return { ...inputPack, layers: nextLayers };
      })()`);
    });

    const qa = await runPackQa(slimmed);
    if (!qa.ok) {
      skipped++;
      console.warn(`[SKIP] ${file} 压缩后未通过 9 宫格 QA (${qa.errors.join(',')})，保留原文件`);
      continue;
    }
    const nextStr = JSON.stringify(slimmed);
    const savedPct = (((rawStr.length - nextStr.length) / rawStr.length) * 100).toFixed(1);
    if (nextStr.length < rawStr.length) {
      fs.writeFileSync(fullPath, nextStr, 'utf8');
      saved++;
      console.log(`[OK] ${file}: ${(rawStr.length / 1024).toFixed(0)}KB -> ${(nextStr.length / 1024).toFixed(0)}KB (-${savedPct}%), QA PASS`);
    } else {
      console.log(`[KEEP] ${file}: 压缩无收益，保留原文件`);
    }
  }
  console.log(`slim-packs done: ${saved} saved, ${skipped} skipped (QA gate)`);
}

slimAllPacks().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
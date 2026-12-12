// Phase 18: 纯本地离线纯净度审计 — 一旦代码混入公网 CDN / 云端 LLM 默认地址，
// 或便携模式 / 双宠对视 / 窗沿停靠 / 相对 Vite base 缺失，立刻红灯拦截。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('Pure-Local Audit 1: runtime HTML/JS/CJS files contain zero external CDN or cloud LLM default endpoints', () => {
  const runtimeFiles = [
    'packages/core/src/bot-avatar.js',
    'packages/maker/src/avatar-maker.js',
    'apps/desktop-pet/src/main.cjs',
    'apps/desktop-pet/src/preload.cjs',
    'apps/desktop-pet/src/index.html',
    'apps/mobile-pet/assets/index.html',
    'apps/mobile-pet/assets/overlay.html',
    'apps/playground/index.html',
  ];

  const FORBIDDEN_PATTERNS = [
    /https?:\/\/cdn\./i,
    /https?:\/\/unpkg\.com/i,
    /https?:\/\/jsdelivr\.net/i,
    /https?:\/\/fonts\.googleapis\.com/i,
    /https?:\/\/api\.deepseek\.com/i,
    /https?:\/\/api\.openai\.com/i,
    /https?:\/\/dashscope\.aliyuncs\.com/i,
  ];

  for (const rel of runtimeFiles) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    for (const pat of FORBIDDEN_PATTERNS) {
      assert.equal(
        pat.test(content),
        false,
        `Pure-local violation in ${rel}: matched forbidden external URL pattern ${pat}`
      );
    }
  }
});

test('Pure-Local Audit 2: desktop-pet enforces local network guard, portable ./data mode, dual-pet resonance, and relative Vite base', () => {
  const mainSrc = fs.readFileSync(path.join(rootDir, 'apps/desktop-pet/src/main.cjs'), 'utf8');
  const viteSrc = fs.readFileSync(path.join(rootDir, 'apps/playground/vite.config.ts'), 'utf8');

  assert.ok(mainSrc.includes('isStrictlyLocalUrl'), 'main.cjs must implement strict local URL whitelist');
  assert.ok(mainSrc.includes('installPureLocalNetworkGuard'), 'main.cjs must install Electron webRequest local firewall');
  assert.ok(mainSrc.includes('resolveStorageRoot'), 'main.cjs must support portable ./data storage directory');
  assert.ok(mainSrc.includes('computeDualPetResonance'), 'main.cjs must include dual-pet local proximity resonance');
  assert.ok(mainSrc.includes('computeWindowPerchTarget'), 'main.cjs must include Win32 window-sill perch calculator');
  assert.ok(/base:\s*['"]\.\/['"]/.test(viteSrc), 'playground vite.config.ts must set base: "./" for offline file:// workshop loading');
});
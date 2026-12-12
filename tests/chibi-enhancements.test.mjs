// Phase 12: 双批次升级全量自检 — 守护第一批与第二批的所有关键契约。
// 1) 桌面主进程/预加载桥接的遗留 IPC 与新增 chibi 桥接能力；
// 2) 核心引擎无嘴团子果冻/语音包络/Agent 状态与 GLSL uniforms；
// 3) maker 净脸算法在合成无嘴团子脸上的真实行为（豆豆眼检出 + 杂点抹平 + 腮红保留）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('Phase 1-4 & 7-8: desktop-pet main.cjs & preload.cjs preserve legacy contracts and expose chibi bridge enhancements', () => {
  const mainSrc = fs.readFileSync(path.join(rootDir, 'apps/desktop-pet/src/main.cjs'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(rootDir, 'apps/desktop-pet/src/preload.cjs'), 'utf8');

  // 1. 严格守护原有静态断言不丢失
  for (const ch of ['pet:state', 'pet:cursor', 'pet:hit', 'pet:drag-start', 'pet:drag-stop', 'pet:context-menu', 'pet:import-pack-json']) {
    assert.ok(mainSrc.includes(ch), `main.cjs missing legacy IPC ${ch}`);
    assert.ok(preloadSrc.includes(ch), `preload.cjs missing legacy IPC ${ch}`);
  }
  assert.ok(mainSrc.includes('DwmSetWindowAttribute'), 'main.cjs must keep DwmSetWindowAttribute');
  assert.ok(mainSrc.includes('win.setPosition(nx, ny, false)'), 'main.cjs must keep fast drag setPosition');

  // 2. 校验新增 Alpha 掩码、本地桥接服务、酒馆角色卡解析与索拉里斯周期函数
  assert.ok(mainSrc.includes('pet:alpha-mask'), 'main.cjs should handle 64x64 alpha bitmask');
  assert.ok(mainSrc.includes('/api/act') && mainSrc.includes('/api/status'), 'main.cjs should expose local HTTP bridge endpoints');
  assert.ok(mainSrc.includes('parseSillyTavernCard'), 'main.cjs should include SillyTavern PNG/JSON card parser');
  assert.ok(mainSrc.includes('computeSolarisResets'), 'main.cjs should include Solaris daily/weekly reset calculator');
});

test('Phase 2 & 9: @bot-avatar/core exposes mouthless chibi squash-and-stretch, agentState, and bounded idle decay', () => {
  const coreSrc = fs.readFileSync(path.join(rootDir, 'packages/core/src/bot-avatar.js'), 'utf8');
  const dtsSrc = fs.readFileSync(path.join(rootDir, 'packages/core/index.d.ts'), 'utf8');

  for (const method of ['poke(', 'setVoiceAmplitude(', 'setAgentState(']) {
    assert.ok(coreSrc.includes(method), `bot-avatar.js should implement ${method}`);
    assert.ok(dtsSrc.includes(method.replace('(', '')), `index.d.ts should declare ${method}`);
  }
  assert.ok(coreSrc.includes('uJellyX') && coreSrc.includes('uChibiFx'), 'GLSL shaders should declare uJellyX and uChibiFx uniforms');
});

test('Phase 5 & 10: @bot-avatar/maker extractChibiMouthlessFeatures detects symmetrical bean eyes and cleans face speckles while preserving blush', () => {
  const makerSrc = fs.readFileSync(path.join(rootDir, 'packages/maker/src/avatar-maker.js'), 'utf8');
  const promptsSrc = fs.readFileSync(path.join(rootDir, 'packages/maker/src/avatar-prompts.js'), 'utf8');

  const sandbox = { window: {}, Math, Uint8Array, Uint8ClampedArray, Int32Array, Array, Object, Number };
  vm.createContext(sandbox);
  vm.runInContext(promptsSrc, sandbox);
  vm.runInContext(makerSrc, sandbox);

  assert.ok(sandbox.window.AVATAR_PROMPTS?.wuwa?.front, 'legacy wuwa.front prompt preserved');
  assert.ok(sandbox.window.AVATAR_PROMPTS?.wuwa?.chibiMouthless, 'new chibiMouthless prompt added');
  assert.equal(typeof sandbox.window.AvatarMaker?.extractChibiMouthlessFeatures, 'function');

  // 构造一张 128x128 合成无嘴团子脸测试图像：灰底 + 瓷白圆脸 + 两颗对称紫豆豆眼 + 粉腮红 + 1 处黑噪点
  const w = 128, h = 128;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inFace = Math.hypot((x - 64) / 42, (y - 72) / 36) <= 1.0;
      if (!inFace) {
        data[i] = 136; data[i + 1] = 136; data[i + 2] = 136; data[i + 3] = 255;
        continue;
      }
      // 默认瓷白肤色 (253, 242, 238)
      data[i] = 253; data[i + 1] = 242; data[i + 2] = 238; data[i + 3] = 255;

      // 左右竖椭圆紫豆豆眼：中心 (48, 66) 与 (80, 66)，半轴 rx=5, ry=9
      const inLeftEye = Math.hypot((x - 48) / 5, (y - 66) / 9) <= 1.0;
      const inRightEye = Math.hypot((x - 80) / 5, (y - 66) / 9) <= 1.0;
      if (inLeftEye || inRightEye) {
        data[i] = 122; data[i + 1] = 92; data[i + 2] = 198;
        continue;
      }

      // 左右脸颊柔和粉腮红：中心 (38, 82) 与 (90, 82)
      const inBlush = Math.hypot((x - 38) / 7, (y - 82) / 4) <= 1.0 || Math.hypot((x - 90) / 7, (y - 82) / 4) <= 1.0;
      if (inBlush) {
        data[i] = 252; data[i + 1] = 205; data[i + 2] = 202;
        continue;
      }

      // 下巴孤立 2x2 黑杂点 (64..65, 96..97)
      if (x >= 64 && x <= 65 && y >= 96 && y <= 97) {
        data[i] = 25; data[i + 1] = 25; data[i + 2] = 30;
      }
    }
  }

  const res = sandbox.window.AvatarMaker.extractChibiMouthlessFeatures({ width: w, height: h, data });
  assert.equal(res.eyesDetected, true, 'should automatically detect symmetrical vertical oval bean eyes');
  assert.ok(Math.abs(res.eyesMeta.gap - (32 / 128)) < 0.04, 'eye gap ratio should match 32/128');

  // 验证下巴 2x2 暗色杂点已被自动抹平为瓷白肤色，而左脸颊腮红 (38, 82) 依然保留暖粉色
  const speckleIdx = (96 * w + 64) * 4;
  assert.ok(res.cleanedFaceData[speckleIdx] > 240, 'isolated chin dark speckle must be erased to skin color');
  const blushIdx = (82 * w + 38) * 4;
  assert.equal(res.cleanedFaceData[blushIdx + 1], 205, 'soft cheek blush must be preserved');
});
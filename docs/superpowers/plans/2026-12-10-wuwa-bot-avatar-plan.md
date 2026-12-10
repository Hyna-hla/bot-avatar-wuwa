# 《鸣潮》桌宠级 2.5D 角色头像引擎与高精度制包管线 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 基于 `Jaciezyt/bot-avatar` 构建向下兼容的 6 层 2.5D WebGL 增强引擎（支持独立后景悬浮光环/发簪层 `backExtra`、前景半透明头纱/双角层 `frontExtra` 与鸣潮灵动瞳孔着色器）、无绿幕多色域精修制包与 9 宫格自动质检管线，并交付 **守岸人、男漂泊者、女漂泊者、达妮娅、爱弥斯、清宵、莉莉** 7 个 `1024×1024` 桌宠级角色包及交互预览台。

**Architecture:** 在保留单离屏 WebGL1 上下文与按需唤醒（静止态 0% GPU/CPU 开销）的基础上，将 `<bot-avatar>` 扩展为 `backExtra → backShell → back → face+eyes → hair → frontExtra` 六阶段渲染管线；使用 Node v24 + Headless Chrome CDP 构建跨平台 WebGL 像素回归与 9 宫格自动质检底座；在 `@bot-avatar/maker` 中用基于欧氏距离场的局部多色域根部融合 (`multiToneGrow`) 与 3px 外轮廓 `edtBleed` 净化替代原版单色绿幕差分；结合官方立绘检索与 `image-generator` 图生图分层工作流批量产出 7 位共鸣者角色包。

**Tech Stack:** 原生 ES Modules + WebGL1 (GLSL ES 1.00)、TypedArrays 图像处理 (`@bot-avatar/maker`)、Vue 3 + TypeScript + Vite (`apps/playground`)、React 18/19 wrapper、Node.js v24 (`node:test`, built-in `WebSocket` + Headless Chrome CDP)、`pnpm` workspace。

**Spec:** `C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\docs\superpowers\specs\2026-12-10-wuwa-bot-avatar-design.md`

## Global Constraints

- **工作区路径**：所有代码落地于 `C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa`（继承 `Jaciezyt/bot-avatar` `pnpm` workspace 结构）。
- **零外部运行时依赖**：`@bot-avatar/core` 与 `@bot-avatar/maker` 保持纯原生 JS（无第三方 npm 运行时依赖），所有实例继续共享唯一离屏 WebGL1 上下文（`premultipliedAlpha: true`），`backExtra` 与 `frontExtra` 复用 `TEXTURE0` 分 Pass 绘制。
- **零空闲功耗铁律 (AG1)**：无指针移动、弹簧已收敛且无眨眼/动作播放时，`renderer.frame` 必须归 `0`（零 `requestAnimationFrame` 空转）。
- **静止姿态逐像素保真**：`pose="0 0"` 时，全部 6 层经 `a.xy *= 1.0 - a.z / uCam` 透视预缩放后与源图层合成严格逐像素对齐；加载原版 `version: 1` 包（未声明 `rig.eyes.style`）时默认退化为 `'solid'` 纯色眼，保持与上游 `Rin` / `Nadeshiko` 逐像素一致。
- **桌宠超清画幅与零穿帮 (AG2 / AG3)**：工作与输出贴图分辨率固定为 `1024×1024`（背景定妆统一采用中性灰 `#888888` 或深板岩 `#2B303A`，严禁绿幕）；下巴正下方严格留空防“黑碗”；`FACE_TARGET = 0.523`，解锁 `zoom` 上限至 `1.35` 并自适应外扩 `bleedOf(rig)`。
- **Windows 工具链适配**：本机 `node` (v24+)、`pnpm` (v11+) 与 `C:\Program Files\Google\Chrome\Application\chrome.exe` 已就绪（本机全局 `python` shim 不可用，所有离线图像处理、距离场净化与无头渲染统一使用 Node.js + Headless Chrome CDP 执行，不依赖 Python）。

## Review Focus

1. **旧版 `version: 1` 头像包向后兼容（无 `backExtra` / `frontExtra` / `rig.eyes.style`）**：加载 `Rin` 或 `avatars/nadeshiko.json` 时不得自动叠加 `wuwa` 高光或因缺少新字段抛错，渲染像素必须与上游基线一致（由 Task 2 `test_v1_pack_backward_compat_pixel_identity` 锁定）。
2. **可选扩展层 URL 损坏或缺失（`rig` 配置了 `backExtraDepth` / `frontExtra` 但贴图解码失败或为空）**：组件必须降级跳过该扩展层、正常触发 `load` 事件并渲染其余主体图层，不得卡死或退化为静态平面图（由 Task 2 `test_broken_optional_extra_layer_graceful_degradation` 锁定）。
3. **浅色瞳（如守岸人浅琥珀金瞳）在 `wuwa` 提亮与高光叠加后的预乘 Alpha 越界**：在 `gl.blendFunc(ONE, ONE_MINUS_SRC_ALPHA)` 下，若片元 `e.rgb > e.a` 会在暗色桌面上产生发光白边，片元着色器必须对渐变+高光后的眼球颜色执行 `min(e.rgb, vec3(e.a))` 钳制（由 Task 2 `test_wuwa_eye_premultiplied_alpha_clamp_on_dark_bg` 锁定）。
4. **分层 SVG 桶为空或同桶多层叠加（如多个饰品同归 `frontExtra` 或 `back` 层为空）**：`buildFromSvgLayers` 必须按从底到顶 Z 序合成同桶多层，且在 `back` 为空时不产生 `NaN` 头骨参数或除零异常（由 Task 3 `test_svg_builder_empty_back_and_multi_extra_buckets` 锁定）。
5. **桌宠大尺寸高分屏下高频切换 7 个高清角色包的 GPU 纹理解放与 `shellMap` 刷新**：快速连续切换 `<BotAvatar :pack="...">` 时必须及时清理旧包未引用纹理并重算当前角色的 `shellMap`，不得残留上一角色的后脑勺颜色或泄漏纹理（由 Task 6 `test_rapid_pack_switch_releases_textures_and_updates_shellmap` 锁定）。

---

## File Structure Map

- `tools/lib/chrome-cdp.mjs` **(Create)** — 跨平台（优先自动探测 Windows Chrome / Edge）无头浏览器启动、静态文件本地 HTTP 服务与 CDP `Runtime.evaluate` / 截图封装。
- `tools/maker-run.mjs` **(Modify)** — 改为复用 `tools/lib/chrome-cdp.mjs`，修复原仓库写死 macOS Chrome 路径的问题。
- `tests/baseline.test.mjs` **(Create)** — 验证工作区构建与原版 `Rin` / `Nadeshiko` 无头 WebGL 渲染基线。
- `packages/core/src/bot-avatar.js` **(Modify)** — 6 层渲染通道 (`backExtra`, `frontExtra`)、`uFlatPlane` 刚体平面、`veil`/`crown` 模式、`wuwa` 瞳底渐变+微视差双高光着色器、自适应 `bleedOf(rig)`、`back-extra`/`front-extra` 属性与 `backExtra`/`frontExtra` DOM 属性反射。
- `packages/core/index.d.ts` **(Modify)** — 升级 `AvatarPack`（`version: 1 | 2 | number`、`backExtra?`、`frontExtra?`）、`WuwaRig` 类型提示与 `BotAvatarElement` 属性声明。
- `packages/vue/index.js`, `packages/vue/index.d.ts`, `packages/react/index.js`, `packages/react/index.d.ts` **(Modify)** — 透传 `backExtra` / `frontExtra` props。
- `tests/core-6layer.test.mjs` **(Create)** — 6 层 WebGL 渲染、预乘钳制、降级容错、v1 回归与空闲停帧单元测试。
- `packages/maker/src/avatar-maker.js` **(Modify)** — 导出底层图像算子，新增 `edtBleed` 外轮廓纯色净化与 `applyWuwaPreset` 物理模板器，解锁纯脸宽 `zoom` 至 `1.35`。
- `packages/maker/src/avatar-layers.js` **(Modify)** — 升级 `parseSvgLayers` / `buildFromSvgLayers` / `buildLayers` 支持 `backExtra` 与 `frontExtra` 角色桶，新增 `multiToneGrow` 多色域前发根部融合。
- `packages/maker/src/avatar-prompts.js`, `packages/maker/index.d.ts` **(Modify)** — 新增《鸣潮》6 层中性灰/深板岩底定妆与拆层提示词模板及 TS 类型。
- `tests/maker-wuwa.test.mjs` **(Create)** — 多色域挑染融合、光环隔离不缩头、`short-no-locks` 零甩动、半透明头纱保留与空桶鲁棒性测试。
- `tools/wuwa-pipeline/characters.mjs` **(Create)** — 7 位《鸣潮》角色（`shorekeeper`, `rover-male`, `rover-female`, `denia`, `aemeath`, `qingxiao`, `lily`）的检索词、标准色板锚点、6 层拆分规范与专属 Rig 预设定义。
- `tools/wuwa-pipeline/fetch-refs.mjs` **(Create)** — 从库街区 / 萌娘百科 / Fandom Wiki 自动检索并下载 7 位角色官方参考立绘至 `tools/wuwa-pipeline/refs/<id>/`。
- `tools/wuwa-pipeline/build-pack.mjs` **(Create)** — 无头浏览器驱动 `@bot-avatar/maker` + `edtBleed` + `applyWuwaPreset` 将源分层图编译为 `avatars/wuwa/<id>.json` (`AvatarPack v2`)。
- `tools/wuwa-pipeline/qa-grid.mjs` **(Create)** — 渲染 9 宫格极限视线角度 (`[-18,0,18] × [-12,0,8]`) + 4 表情动作条 + 三种桌面底色高清质检大图 (`tools/wuwa-pipeline/qa/<id>-qa.png`) 并执行像素级硬指标断言。
- `tests/pipeline-qa.test.mjs` **(Create)** — 质检管线自检测试（验证能准确拦截裁边、下巴黑碗与丢眼错误，放行合规 6 层包）。
- `avatars/wuwa/*.json` **(Create × 7)** — 7 个首发《鸣潮》桌宠级成品角色包。
- `apps/playground/src/lib/avatars.ts`, `apps/playground/src/lib/tweaks.ts`, `apps/playground/src/composables/maker.ts`, `apps/playground/src/components/home/PlaygroundSection.vue`, `apps/playground/src/components/maker/NewUploadStep.vue`, `apps/playground/src/i18n/zh.ts`, `apps/playground/src/i18n/en.ts` **(Modify)** — 预载 7 位《鸣潮》角色、桌宠尺寸档位 (`180/240/320/48px`) 与桌面背景切换器、点击互动触发、`wuwa/solid` 瞳孔切换及 6 层 Maker 角色分配。
- `tests/playground-e2e.test.mjs` **(Create)** — 工作台 7 角色加载、高频切换纹理解放、桌宠档位切换与 Maker 导出端到端测试。

---

### Task 1: 初始化 `bot-avatar-wuwa` 工作区与 Windows 无头 Chrome WebGL 测试底座

**Files:**
- Create: `C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\` (from `Jaciezyt/bot-avatar`, preserving `docs/superpowers/`)
- Modify: `package.json`
- Create: `tools/lib/chrome-cdp.mjs`
- Modify: `tools/maker-run.mjs`
- Test: `tests/baseline.test.mjs`

**Interfaces:**
- Produces:
  - `findBrowserExecutable(): string` in `tools/lib/chrome-cdp.mjs` (resolves `CHROME_BIN` env, then Windows Chrome/Edge standard paths, then macOS/Linux paths; throws actionable error if none found).
  - `withHeadlessPage(fn: (ctx: { baseUrl: string, evaluate: <T>(expr: string) => Promise<T>, navigate: (pathOrUrl: string) => Promise<void>, screenshot: (clip?: object) => Promise<Buffer>, logs: string[] }) => Promise<void>, opts?: { rootDir?: string, width?: number, height?: number }): Promise<void>` in `tools/lib/chrome-cdp.mjs` (starts ephemeral `node:http` static server for `rootDir` defaulting to repo root + headless Chrome with `--headless=new --enable-webgl --ignore-gpu-blocklist --hide-scrollbars`).
  - Root `pnpm test` script running `node --test tests/*.test.mjs`.

- [ ] **Step 1: Populate workspace from upstream `Jaciezyt/bot-avatar` while preserving `docs/superpowers/`**

克隆或拉取 `https://github.com/Jaciezyt/bot-avatar.git` 到临时目录后完整同步至 `C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa`（保留已归档的 `docs/superpowers/specs/2026-12-10-wuwa-bot-avatar-design.md` 与 `docs/superpowers/plans/2026-12-10-wuwa-bot-avatar-plan.md`），并执行 `pnpm install`。

Run: `pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa typecheck`
Expected: PASS (exit code 0).

- [ ] **Step 2: Write the failing baseline WebGL headless test in `tests/baseline.test.mjs`**

```javascript
import test from 'node:test';
import assert from 'node:assert/strict';
import { withHeadlessPage } from '../tools/lib/chrome-cdp.mjs';

test('headless WebGL renders built-in Rin and Nadeshiko pack without console errors', async () => {
  await withHeadlessPage(async ({ navigate, evaluate, logs }) => {
    await navigate('/tools/poses.html');
    await evaluate(`new Promise((r) => {
      const check = () => document.querySelectorAll('bot-avatar').length > 0 &&
        [...document.querySelectorAll('bot-avatar')].every((el) => el.tex) ? r(true) : setTimeout(check, 50);
      check();
    })`);
    const nonTransparent = await evaluate(`(() => {
      const c = document.querySelector('bot-avatar').shadowRoot?.querySelector('canvas') || document.querySelector('bot-avatar canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let opaque = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 200) opaque++;
      return opaque;
    })()`);
    assert.ok(nonTransparent > 1000, `expected rendered avatar pixels, got ${nonTransparent}`);
    assert.deepEqual(logs.filter((l) => l.startsWith('[exception]')), []);
  });
});
```

- [ ] **Step 3: Run `node --test tests/baseline.test.mjs` to verify it fails**

Run: `node --test C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tests\baseline.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../tools/lib/chrome-cdp.mjs`.

- [ ] **Step 4: Implement `tools/lib/chrome-cdp.mjs`, update `tools/maker-run.mjs`, and add `"test": "node --test tests/*.test.mjs"` to root `package.json`**

在 `tools/lib/chrome-cdp.mjs` 中使用内置 `node:http`、`node:fs`、`node:child_process` 和全局 `WebSocket` 实现静态服务器（支持 `.html/.js/.mjs/.json/.png/.webp/.jpg/.svg/.css` MIME）与 Chrome CDP 会话管理，退出时确保关闭 `ws`、`server` 并清理临时 `--user-data-dir`。同步重构 `tools/maker-run.mjs` 调用 `findBrowserExecutable()`。

- [ ] **Step 5: Run `pnpm test` to verify baseline passes**

Run: `pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa test`
Expected: PASS (`1/1` tests passing).

- [ ] **Step 6: Commit Task 1**

```powershell
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa add -A
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa commit -m "chore: bootstrap bot-avatar-wuwa workspace and Windows headless WebGL test harness"
```

---

### Task 2: 升级 `@bot-avatar/core` 与 Vue/React 包装器至 6 层 2.5D 渲染架构与鸣潮灵动瞳孔着色器

**Files:**
- Modify: `packages/core/src/bot-avatar.js`
- Modify: `packages/core/index.d.ts`
- Modify: `packages/vue/index.js`
- Modify: `packages/vue/index.d.ts`
- Modify: `packages/react/index.js`
- Modify: `packages/react/index.d.ts`
- Test: `tests/core-6layer.test.mjs`

**Interfaces:**
- Consumes: `withHeadlessPage` from `tools/lib/chrome-cdp.mjs`.
- Produces:
  - `AvatarPack.layers`: `{ face: string; back?: string; hair?: string; eyes?: string; backExtra?: string; frontExtra?: string; flat?: string }`.
  - `<bot-avatar>` HTML attributes `back-extra`, `front-extra`, and `eye-style` (`'wuwa' | 'solid'`, overrides `rig.eyes.style` live without reloading textures), reflected JS properties `el.backExtra`, `el.frontExtra`, `el.eyeStyle` (`string | null`), and Vue/React `<BotAvatar backExtra="..." frontExtra="..." eyeStyle="..." />` props.
  - Extended `rig` properties:
    - `backExtraDepth?: number` (default `-0.14`)
    - `backExtra?: { lag?: number; unlit?: boolean }` (`lag` default `0` when omitted, `0.15` when enabled: spring stiffness `85`, damping `0.75` driving `av.backExtraYaw`; `unlit` default `true` → `vShade = 1.0`)
    - `frontExtraDepth?: number` (default `0.085`)
    - `frontExtra?: { mode?: 'veil' | 'crown'; opacity?: number; swingScale?: number; ramp?: [number, number] }` (`opacity` default `1.0`, `swingScale` default `0.65`, `ramp` default `rig.hairRamp ?? [0.25, 0.55]`)
    - `extraExtent?: number` (max UV distance from `0.5`, default `0.5`; `bleedOf(rig)` computes `const ext = Math.max(0.5, rig.extraExtent ?? 0.5); return Math.max(rig.overflow, (ext + rig.overflow + out) * zoomOf(rig) - 0.5);`)
    - `eyes.style?: 'wuwa' | 'solid'` (defaults to `'solid'` when absent so all `version: 1` packs remain pixel-identical).

- [ ] **Step 1: Write failing WebGL tests in `tests/core-6layer.test.mjs` covering 6-layer depth, `wuwa` eyes, and Review Focus #1–#3**

包含以下 6 个独立测试断言：
1. `test_v1_pack_backward_compat_pixel_identity`: 渲染内置 `Rin` 在 `pose="0 0"` 与 `pose="15 -8"` 下的 RGBA 校验和，确保未设置 `eyes.style` 时与基线逐像素一致（无意外高光注入）。
2. `test_backExtra_flat_plane_and_shellMap_isolation`: 构造在头骨椭圆外 (`u = 0.12, v = 0.15`) 带有亮青色光环像素的 `backExtra` 与纯深棕 `back`，验证 `pose="0 0"` 时光环完整显示在原位、`pose="18 0"` 时光环产生后景反向视差位移且未因 `insideAt` 坍缩到 `z = 0`，同时后脑勺边缘像素完全为深棕色（未被青色光环污染）。
3. `test_frontExtra_veil_translucency_and_crown_mode`: 构造 `alpha = 0.5` 的蓝色 `frontExtra` 叠在肤色 `face` 上，验证合成像素为精确的半透明蓝肤混合色（未被 `uCutoff = 0.5` 硬裁切），且 `opacity = 0.5` 时混合权重减半。
4. `test_wuwa_eye_catchlight_and_blink_fadeout`: 设置 `rig.eyes.style = 'wuwa'`，验证 `expression="neutral"` 睁眼时眼眶左上区域亮度显著高于基底瞳色（存在高光点），而 `_seek('blink', 0.09)`（`lid = 0`）与 `expression="happy"`（`^ ^` 弯弧）时高光完全消失、仅剩纯净瞳色线条。
5. `test_wuwa_eye_premultiplied_alpha_clamp_on_dark_bg` *(Review Focus #3)*: 使用高明度浅琥珀金瞳 `[245, 220, 140]` 开启 `style: 'wuwa'`，在离屏 WebGL 缓冲区直接用 `gl.readPixels`（或混合在纯黑 `[0,0,0,255]` 背景上）检查眼球半透明抗锯齿边缘，断言不存在任何 `R > A || G > A || B > A` 的过曝亮边像素。
6. `test_broken_optional_extra_layer_graceful_degradation_and_zero_idle_loop` *(Review Focus #2 + AG1)*: 传入损坏的 `backExtra: "data:image/png;base64,INVALID"`，断言 `load` 事件仍在 2 秒内正常触发、主体脸与眼睛正常渲染，且静止稳定后内部不再持续调度帧循环。

- [ ] **Step 2: Run `node --test tests/core-6layer.test.mjs` to verify failure**

Run: `node --test C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tests\core-6layer.test.mjs`
Expected: FAIL (missing `backExtra` / `frontExtra` rendering and `wuwa` eye shader).

- [ ] **Step 3: Implement 6-layer passes, `wuwa` eye shader, adaptive `bleedOf`, and property reflections in `packages/core/src/bot-avatar.js`**

核心着色器与渲染更新要点：
- **VS 新增 Uniform**：`uniform float uFlatPlane;`（`1.0` 时令 `a = vec3(aPos.xy, uDz)`，跳过 `inside` 衰减与浮雕法线明暗）、`uniform float uUnlit;`（`1.0` 时 `vShade = 1.0`）。
- **FS 新增 Uniform**：`uniform float uAlpha;`（默认 `1.0`，最终输出 `c *= uAlpha;`）、`uniform float uEyeStyle;`（`1.0` 为 `'wuwa'`，`0.0` 为 `'solid'`）。
- **`wuwa` 瞳孔片元着色计算**（在 `sprite` 眼球采样后、合成到 `c` 前，无论 `uForm` 为 `0` 或 `1` 且 `lid > 0.04` 时执行）：
  ```glsl
  if (uEyeStyle > 0.5 && e.a > 0.001) {
    vec4 g = right ? uEyeR : uEyeL;
    float lidNow = uForm > 0.5 ? uFormK.x : 1.0;
    float bendNow = uForm > 0.5 ? uFormK.y : 0.0;
    vec2 n = (ts - g.xy) / max(g.zw, vec2(1e-4)); // ts = un-squashed eye-tex UV
    float topShadow = 1.0 - 0.18 * smoothstep(0.05, -0.75, n.y);
    float botGlow = 0.22 * smoothstep(0.05, 0.85, n.y) * (1.0 - 0.35 * abs(n.x));
    vec3 base = (e.rgb / e.a) * topShadow;
    base = clamp(base + vec3(botGlow) * (0.45 + 0.55 * base), 0.0, 1.0);
    float hlFade = smoothstep(0.35, 0.75, lidNow) * (1.0 - smoothstep(0.0, 0.25, bendNow));
    vec2 pShift = clamp(uEyeShift * 14.0, vec2(-0.14), vec2(0.14));
    float rMin = max(min(g.z, g.w), 1e-4);
    vec2 d1 = (ts - (g.xy + vec2(-0.30, -0.34) * g.zw + pShift * g.zw)) / rMin;
    vec2 d2 = (ts - (g.xy + vec2(0.28, 0.34) * g.zw - 0.5 * pShift * g.zw)) / rMin;
    float aa = uPx / rMin;
    float h1 = 1.0 - smoothstep(0.20 - aa, 0.20 + aa, length(d1));
    float h2 = 1.0 - smoothstep(0.095 - aa, 0.095 + aa, length(d2));
    vec3 finalRgb = mix(base, vec3(1.0), clamp((0.92 * h1 + 0.65 * h2) * hlFade, 0.0, 1.0));
    e.rgb = min(finalRgb * e.a, vec3(e.a)); // strict premultiplied clamp
  }
  ```
- **6 阶段 `Renderer.draw(av)` 顺序**：
  1. `if (av.backExtraTex)`: `gl.disable(gl.DEPTH_TEST)`, `uFlatPlane = 1`, `uUnlit = rig.backExtra?.unlit === false ? 0 : 1`, `uRot` 使用 `backExtraYaw`（当 `rig.backExtra?.lag > 0` 时由独立弹簧驱动，否则等于 `yaw`），`uDz = rig.backExtraDepth ?? -0.14`，绘制完毕复位 `uFlatPlane = 0, uUnlit = 0, uRot = rot`。
  2. `if (av.backTex && rig.backShell)`: 原版 `backShell` 双 Pass + `clear(DEPTH_BUFFER_BIT)`（仅使用 `av.backTex` 的 `shellMap`）。
  3. `if (av.backTex)`: 原版 `back` Pass。
  4. 主体 `av.tex` (`face` + `eyes`) 双 Pass（开启 `uEyeStyle` 时始终绑定 `uEyeL`, `uEyeR`, `uPx`）。
  5. `if (av.hairTex)`: 原版 `hair` Pass。
  6. `if (av.frontExtraTex)`: `gl.disable(gl.DEPTH_TEST)`, `uDz = rig.frontExtraDepth ?? 0.085`, `uAlpha = rig.frontExtra?.opacity ?? 1.0`, `uCutoff = 0.002`; 若 `rig.frontExtra?.mode === 'veil'` 则开启 `uHang = 1` 且 `uSwing = swing * (rig.frontExtra?.swingScale ?? 0.65)`，若为 `'crown'` 则 `uHang = 0` 并绑定 `uRamp` 为 `rig.frontExtra?.ramp ?? rig.hairRamp ?? [0.25, 0.55]`；绘制后复位 `uAlpha = 1, uHang = 0, uRamp = [0,0,0], uSwing = swing`。
- **属性与包装器同步**：在 `observedAttributes` 加入 `'back-extra'`, `'front-extra'`, `'eye-style'`（`attributeChangedCallback` 中 `'eye-style'` 变更直接调用 `renderer?.draw(this)` 零开销重绘，`draw()` 内优先读取 `av.getAttribute('eye-style') || rig.eyes?.style || 'solid'`），在 `BotAvatar.prototype` 上定义 `backExtra` / `frontExtra` / `eyeStyle` 读写访问器；更新 `packages/core/index.d.ts`、`packages/vue/index.js` + `index.d.ts`、`packages/react/index.js` + `index.d.ts`。

- [ ] **Step 4: Run tests and typecheck to verify all pass**

Run: `pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa test; pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa typecheck`
Expected: PASS (all baseline + 6 new WebGL tests pass, `tsc --noEmit` exits 0).

- [ ] **Step 5: Commit Task 2**

```powershell
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa add packages/ tests/core-6layer.test.mjs
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa commit -m "feat(core): add 6-layer 2.5D WebGL passes, WuWa dynamic eye shader, and wrapper props"
```

---

### Task 3: 升级 `@bot-avatar/maker` 支持 6 层角色桶、多色域根部融合 (`multiToneGrow`)、距离场 `edtBleed` 与《鸣潮》Rig 预设

**Files:**
- Modify: `packages/maker/src/avatar-maker.js`
- Modify: `packages/maker/src/avatar-layers.js`
- Modify: `packages/maker/src/avatar-prompts.js`
- Modify: `packages/maker/index.d.ts`
- Test: `tests/maker-wuwa.test.mjs`

**Interfaces:**
- Consumes: `AvatarPack` v2 schema from Task 2; `window.AvatarMaker._lib` (`edt`, `labPlanes`, `dE`, `dilate`, `erode`, `label`, `blur`).
- Produces:
  - Extended `SvgLayerRole`: `'backExtra' | 'back' | 'face' | 'eyes' | 'hair' | 'frontExtra' | 'ignore'`.
  - Extended `LayersSource`: adds `backExtra?: MakerSource | null` and `frontExtra?: MakerSource | null`.
  - Extended `LayersOptions` & `SvgBuildOptions`: adds `preset?: WuwaPresetName`, `eyeStyle?: 'wuwa' | 'solid'`, `frontExtraMode?: 'veil' | 'crown'`, `frontExtraOpacity?: number`.
  - `WuwaPresetName = 'veil-drape' | 'short-no-locks' | 'spiral-locks' | 'tall-ponytail' | 'tall-bun'`.
  - `AvatarMaker.edtBleed(img, opts?: { solidAlpha?: number, rimPx?: number, preserveTranslucentInterior?: boolean }): PlanarImage`
  - `AvatarMaker.multiToneGrow(F, BG, faceL, seed, eyeGuard, opts?: { reachPx?: number, seedDeMax?: number, bgDeMax?: number }): Uint8Array`
  - `AvatarMaker.applyWuwaPreset(rig, preset, ctx?: { extraExtent?: number, frontExtraMode?: 'veil' | 'crown', frontExtraOpacity?: number, eyeStyle?: 'wuwa' | 'solid' }): AvatarRig`

- [ ] **Step 1: Write failing tests in `tests/maker-wuwa.test.mjs` (including Review Focus #4)**

包含以下 5 个测试断言：
1. `test_multiToneGrow_preserves_black_and_white_streaks`: 构造黑白双色挑染刘海叠在黑白后发与浅肤色脸上，验证 `multiToneGrow` 同时向黑色与白色发根扩展约 `24px`，不会像单主色逻辑那样丢弃占比较小的白色挑染发束。
2. `test_svg_halo_routes_to_backExtra_without_shrinking_face`: 构造含 `<g id="energy-halo">`（直径占画布 `94%`）、`<g id="back-hair">`、`<g id="face">`、`<g id="eyes">`、`<g id="front-hair">`、`<g id="butterfly-veil">` 的分层 SVG，验证 `parseSvgLayers` 自动将 `energy-halo` 归为 `'backExtra'`、`butterfly-veil` 归为 `'frontExtra'`，且 `buildFromSvgLayers` 拟合出的 `rig.head.rx` 与不含光环时偏差 `< 0.01`（脸不被光环挤小），同时算出 `rig.extraExtent > 0.5`。
3. `test_short_no_locks_preset_disables_swing`: 应用 `preset: 'short-no-locks'` 构建头像包，断言 `pack.version === 2`、`pack.rig.locks.swing === 0`、`pack.rig.hairSide` 等于 `[0.26, 0.38]`、`pack.rig.eyes.style === 'wuwa'`。
4. `test_edtBleed_cleans_outer_fringe_while_preserving_veil_interior`: 对内部 `alpha = 0.6` 纯蓝头纱、最外边缘 2px 混有 `#888888` 灰底色的 `frontExtra` 图层运行 `edtBleed(img, { preserveTranslucentInterior: true })`，断言外缘 2px 的 RGB 灰偏被替换为纯蓝色，而内部 `alpha` 仍保持 `0.6`。
5. `test_svg_builder_empty_back_and_multi_extra_buckets` *(Review Focus #4)*: 传入 `back` 为空（0 个 `back` 图层）、2 个 `frontExtra` 图层（头纱在底、百合花饰在顶）与 `face` + `eyes` 的 SVG 图层列表，断言构建成功、无任何 `NaN` 出现在 `JSON.stringify(pack.rig)` 中，且顶层百合花像素正确覆盖在底层的头纱之上。

- [ ] **Step 2: Run `node --test tests/maker-wuwa.test.mjs` to verify failure**

Run: `node --test C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tests\maker-wuwa.test.mjs`
Expected: FAIL (`multiToneGrow`, `edtBleed`, `applyWuwaPreset`, and `backExtra`/`frontExtra` roles undefined).

- [ ] **Step 3: Implement `edtBleed`, `multiToneGrow`, 6-layer SVG/Layer assembly, and `applyWuwaPreset` across `packages/maker/`**

实现规范：
- **`guessSvgRole(id)` 路由规则**（`packages/maker/src/avatar-layers.js`）：
  - `/\b(bg|background|backdrop|canvas)\b/` → `'ignore'`
  - `/\b(halo|back[-_ ]?extra|hairpin|kanzashi|back[-_ ]?ribbon|back[-_ ]?ornament|wing|wings)\b/` → `'backExtra'`（注意从原 `'back'` 正则中移除 `halo|wing|wings`）
  - `/\b(veil|front[-_ ]?extra|horn|horns|headband|hairband|hairclip|crown|flower|floral|lily|tiara|headwear)\b/` → `'frontExtra'`
  - 其余保持 `'eyes'`、`'back'`、`'hair'`、`'face'` 判定。
- **`multiToneGrow` 与耳顶 `0.7` 斜率渐隐切口 (`taperFrontHairAtEars`)**：利用 `const { near } = edt(seed, w, h)` 找到每个候选像素最近的前发种子索引 `j = near[i]`，若 `dE(PF, i, [PF.L[j], PF.A[j], PF.B[j]]) < 18` 且 `(BG.a[i] < 0.5 || dE(PBG, i, [PF.L[j], PF.A[j], PF.B[j]]) < 22)` 且 `faceL.a[i] <= 0.5 && !eyeGuard[i]`，则纳入连通生长候选；若检测到突出的耳朵区域，在耳顶以上 `110 * (w / 1024)` px 范围内按 `0.7` 斜率向外对生长出的前发侧边做高斯渐隐裁切，防止鬓发甩动划过耳朵。
- **主体框归一化与 `extraExtent`**：`assemblePack` 中主纹理框 `cb = bbox(coreMask)` 仅统计 `back + faceL + hair`（若全空再兜底纳入全部层），使头脸比例严格对齐 `FACE_TARGET = 0.523`，并将 `zoom` 上限从 `1 / FILL` (`1.19`) 放宽至 `1.35`；随后扫描 `backExtra` 与 `frontExtra` 在输出 `[0, 1]` UV 空间内的最大半宽/半高偏移写入 `rig.extraExtent`。
- **`applyWuwaPreset` 5 套模板映射**：
  - 公共默认值：`version: 2`, `rig.hairSide = [0.26, 0.38]`, `rig.eyes.style = eyeStyle ?? 'wuwa'`。
  - `'veil-drape'`: `rig.frontExtraDepth = +(0.23 * head.rx).toFixed(4)`, `rig.frontExtra = { mode: 'veil', opacity: frontExtraOpacity ?? 0.86, swingScale: 0.65 }`。
  - `'short-no-locks'`: `rig.locks.swing = 0`, `rig.locks.maxSwing = 0`, `rig.locks.width[0] = 1`。
  - `'spiral-locks'`: `rig.locks.swing = 0.38`, `rig.locks.maxSwing = 0.15`, `rig.frontExtra = { mode: 'crown', opacity: 1 }`。
  - `'tall-ponytail'`: `rig.backExtraDepth = +(-0.41 * head.rx).toFixed(4)`, `rig.backExtra = { lag: 0.14, unlit: true }`, `rig.frontExtra = { mode: 'crown', opacity: 1 }`。
  - `'tall-bun'`: `rig.backExtraDepth = +(-0.38 * head.rx).toFixed(4)`, `rig.backExtra = { lag: 0.08, unlit: true }`, `rig.frontExtra = { mode: 'crown', opacity: 1 }`, `rig.locks.swing = 0.25`。
- 同步更新 `packages/maker/src/avatar-prompts.js`（提供 6 层拆解提示词 `prompts.wuwa`）与 `packages/maker/index.d.ts`。

- [ ] **Step 4: Run tests and typecheck to verify all pass**

Run: `pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa test; pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa typecheck`
Expected: PASS (all tests in `baseline`, `core-6layer`, `maker-wuwa` pass, `typecheck` exits 0).

- [ ] **Step 5: Commit Task 3**

```powershell
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa add packages/maker/ tests/maker-wuwa.test.mjs
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa commit -m "feat(maker): support 6-layer buckets, multiToneGrow, edtBleed, and WuWa rig presets"
```

---

### Task 4: 构建《鸣潮》官方立绘自动检索、离线编译与 9 宫格视觉质检流水线 (`tools/wuwa-pipeline/`)

**Files:**
- Create: `tools/wuwa-pipeline/characters.mjs`
- Create: `tools/wuwa-pipeline/fetch-refs.mjs`
- Create: `tools/wuwa-pipeline/build-pack.mjs`
- Create: `tools/wuwa-pipeline/qa-grid.mjs`
- Create: `tools/wuwa-pipeline/qa-stage.html`
- Test: `tests/pipeline-qa.test.mjs`

**Interfaces:**
- Consumes: `withHeadlessPage` from `tools/lib/chrome-cdp.mjs`; `@bot-avatar/core` & `@bot-avatar/maker` from Tasks 2–3.
- Produces:
  - `WUWA_CHARACTERS: Record<CharacterId, CharacterSpec>` in `tools/wuwa-pipeline/characters.mjs` for IDs `'shorekeeper' | 'rover-male' | 'rover-female' | 'denia' | 'aemeath' | 'qingxiao' | 'lily'` (carrying Chinese/English display names, MediaWiki/KuroBBS search queries, expected hair/eye RGB anchor ranges, backdrop hex `#888888` vs `#2B303A`, `preset`, `faceWidth`, `frontExtraOpacity`, and detailed character-specific prompt descriptors).
  - CLI `node tools/wuwa-pipeline/fetch-refs.mjs [--char <id>]`: queries MediaWiki API (`moegirl.org.cn` / `wutheringwaves.fandom.com` / `huijiwiki.com` `action=query&prop=pageimages|images`) with User-Agent header, downloads official portrait/icon reference PNG/JPG/WebP into `tools/wuwa-pipeline/refs/<id>/ref.png` + writes `refs/<id>/manifest.json`.
  - CLI `node tools/wuwa-pipeline/build-pack.mjs --char <id> --dir <layersDir> [--out avatars/wuwa/<id>.json]`: loads per-layer images (`flat.png`, `back.png`, `face.png`, `hair.png`, optional `eyes.png`, `backExtra.png`, `frontExtra.png`, OR `avatar.svg`) inside Headless Chrome, runs `AvatarMaker` + `edtBleed` + `applyWuwaPreset`, and writes the self-contained `AvatarPack v2` JSON.
  - `runPackQa(packPath: string, outPngPath: string): Promise<QaReport>` & CLI `node tools/wuwa-pipeline/qa-grid.mjs <pack.json> <out-qa.png>`: renders the avatar at desktop-pet `240px` (`DPR = 2` → `480px` physical per cell) across:
    - `3×3` gaze poses: `yaw ∈ [-18, 0, 18] × pitch ∈ [-12, 0, 8]` on dark/light/checkerboard split backdrop;
    - `4` expression/action frames: `neutral`, `happy`, `angry`, `_seek('blink', 0.09)`;
    - layer thumbnails (`backExtra`, `back`, `face`, `eyes`, `hair`, `frontExtra`);
    - quantitative assertions: `{ ok: boolean, errors: string[], metrics: { hasEyes: boolean, borderClipPx: number, chinDarkBowlRatio: number, restOpaquePx: number } }` (`borderClipPx === 0` on outer 2px canvas bleed perimeter across all 9 poses; `chinDarkBowlRatio < 0.02` in bottom-center chin gap at `pitch = -12` look-up pose).

- [ ] **Step 1: Write failing pipeline QA unit tests in `tests/pipeline-qa.test.mjs`**

编写 3 个测试用例：
1. 合规 6 层合成测试包运行 `runPackQa` 返回 `report.ok === true`、`borderClipPx === 0` 且产出非空 PNG 质检图；
2. 故意将光环画到画布最边缘且 `overflow: 0` 的残缺包运行 `runPackQa` 返回 `report.ok === false` 且 `errors` 包含 `'border_clip'`；
3. 故意在下巴正下方填充深色色块模拟“下巴黑碗”的包在抬头 `pitch = -12` 时被 `runPackQa` 检出 `chinDarkBowlRatio >= 0.02` 并返回 `report.ok === false`。

- [ ] **Step 2: Run `node --test tests/pipeline-qa.test.mjs` to verify failure**

Run: `node --test C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tests\pipeline-qa.test.mjs`
Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `qa-grid.mjs`).

- [ ] **Step 3: Implement `characters.mjs`, `fetch-refs.mjs`, `build-pack.mjs`, `qa-stage.html`, and `qa-grid.mjs`**

在 `characters.mjs` 中完整编码 Spec 第 5.3 节全部 7 位角色的标准造型锚点、配色、预设模板与分层提示词；在 `qa-grid.mjs` 中固定 `blink="off"` 并使用 `pose` 属性与 `_seek` 保证 100% 确定性截图。

- [ ] **Step 4: Run `pnpm test` to verify pipeline QA tests pass**

Run: `pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa test`
Expected: PASS (all tests in `baseline`, `core-6layer`, `maker-wuwa`, `pipeline-qa` pass).

- [ ] **Step 5: Commit Task 4**

```powershell
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa add tools/wuwa-pipeline/ tests/pipeline-qa.test.mjs
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa commit -m "feat(pipeline): add official WuWa reference fetcher, v2 pack compiler, and 9-grid QA tool"
```

---

### Task 5: 检索官方立绘并生成、精修、质检全部 7 个《鸣潮》桌宠角色包 (`avatars/wuwa/*.json`)

**Files:**
- Create: `avatars/wuwa/shorekeeper.json`
- Create: `avatars/wuwa/rover-male.json`
- Create: `avatars/wuwa/rover-female.json`
- Create: `avatars/wuwa/denia.json`
- Create: `avatars/wuwa/aemeath.json`
- Create: `avatars/wuwa/qingxiao.json`
- Create: `avatars/wuwa/lily.json`
- Create: `tests/wuwa-packs.test.mjs`

**Interfaces:**
- Consumes: `fetch-refs.mjs`, `build-pack.mjs`, `qa-grid.mjs`, `WUWA_CHARACTERS` from Task 4, plus the host `image-generator` subagent (and clean programmatic/SVG refinement for geometric halos, translucent veils, hairpins, and resonance horns where exact sharp alpha is needed).
- Produces: 7 production-ready `AvatarPack v2` JSON files in `avatars/wuwa/<id>.json` (`1024×1024` layers, verified `qa-grid` PNGs in `tools/wuwa-pipeline/qa/<id>-qa.png`).

- [ ] **Step 1: Write failing acceptance test `tests/wuwa-packs.test.mjs` for all 7 Wuthering Waves packs**

对 `['shorekeeper', 'rover-male', 'rover-female', 'denia', 'aemeath', 'qingxiao', 'lily']` 逐一断言：
1. `avatars/wuwa/${id}.json` 存在，`format === 'bot-avatar-pack'`，`version === 2`；
2. 必选层 `face`, `back`, `hair`, `eyes`, `flat` 均存在且可解码；角色专属扩展层符合 Spec 表 5.3（`shorekeeper` & `lily` 含半透明 `frontExtra` 且 `rig.frontExtra.mode === 'veil'`；`rover-male` `rig.locks.swing === 0`；`aemeath` & `qingxiao` 含 `backExtra`；`qingxiao`、`denia`、`rover-female`、`aemeath` 含 `frontExtra`）；
3. 调用 `runPackQa` 在无头 WebGL 下实测 `report.ok === true`（`hasEyes === true`、`borderClipPx === 0`、`chinDarkBowlRatio < 0.02`）。

- [ ] **Step 2: Run `node --test tests/wuwa-packs.test.mjs` to verify failure**

Run: `node --test C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tests\wuwa-packs.test.mjs`
Expected: FAIL (`ENOENT` on `avatars/wuwa/shorekeeper.json`).

- [ ] **Step 3: Run `fetch-refs.mjs` to retrieve official Wuthering Waves portrait references for all 7 characters and inspect downloaded references**

Run: `node C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tools\wuwa-pipeline\fetch-refs.mjs`
Expected: 7 reference images saved under `tools/wuwa-pipeline/refs/<id>/` (for any character whose Wiki API thumbnail redirects or needs browser fallback, retrieve via web search / direct image URL and verify with `read_file` that each portrait matches Spec Section 5.3 visual anchors).

- [ ] **Step 4: Generate, layer-split, refine, and visually inspect Batch A (`shorekeeper`, `rover-male`, `rover-female`)**

以检索到的官方立绘为参考调用 `image-generator` 生成 `1024×1024` Q 版正脸定妆图（`shorekeeper` 使用 `#2B303A` 深板岩底，男女漂使用 `#888888` 中性灰底）及对应分层源图（其中守岸人的半透明蓝白蝶翼头纱置于独立 `frontExtra` 半透明 PNG），通过 `build-pack.mjs` 编译并用 `qa-grid.mjs` 输出 9 宫格质检图；调用 `read_file` 人工目检每张 `*-qa.png` 的 9 个转头角度与 4 个表情，确认零接缝、零黑条、头纱通透后再进入下一批（如有瑕疵则调整分层掩码或 `rig` 参数重编）。

- [ ] **Step 5: Generate, layer-split, refine, and visually inspect Batch B (`denia`, `aemeath`, `qingxiao`, `lily`)**

同样垫入官方参考立绘生成并编译其余 4 位角色：
- `denia`: 白→粉→浅紫渐变 + 内层蓝挑染 + 螺旋鬓发 + `frontExtra` 发箍发夹，`zoom` 放大对齐标准脸宽；
- `aemeath`: 亮粉高马尾 + 进气口呆毛 + 金瞳 + `backExtra` 独立科技能量光环 + `frontExtra` 白金发夹；
- `qingxiao`: 清冷蓝发 + 蓝瞳 + `frontExtra` 青蓝共鸣双角 + `backExtra` 外伸古风长发簪；
- `lily`: 薰衣草淡紫→紫粉渐变卷发（下巴下严格留空）+ 紫瞳 + `frontExtra` 黑色半透明轻纱与洁白百合花饰。
对每张 `tools/wuwa-pipeline/qa/<id>-qa.png` 用 `read_file` 逐张目检确认 9 角度与表情无破绽。

- [ ] **Step 6: Run full pack QA test suite**

Run: `node --test C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tests\wuwa-packs.test.mjs`
Expected: PASS (all 7 characters pass schema, topology, and live WebGL 9-pose pixel checks).

- [ ] **Step 7: Commit Task 5**

```powershell
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa add avatars/wuwa/ tests/wuwa-packs.test.mjs
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa commit -m "feat(avatars): add 7 QA-verified Wuthering Waves v2 desktop-pet avatar packs"
```

---

### Task 6: 升级 Playground 为《鸣潮》桌宠交互工作台与 6 层 Maker (`apps/playground`)

**Files:**
- Modify: `apps/playground/src/lib/avatars.ts`
- Modify: `apps/playground/src/lib/tweaks.ts`
- Modify: `apps/playground/src/composables/maker.ts`
- Modify: `apps/playground/src/components/home/PlaygroundSection.vue`
- Modify: `apps/playground/src/components/avatar/AvatarStage.vue`
- Modify: `apps/playground/src/components/maker/NewUploadStep.vue`
- Modify: `apps/playground/src/i18n/zh.ts`
- Modify: `apps/playground/src/i18n/en.ts`
- Test: `tests/playground-e2e.test.mjs`

**Interfaces:**
- Consumes: 7 packs in `avatars/wuwa/*.json` from Task 5; `@bot-avatar/vue` & `@bot-avatar/maker` v2 APIs from Tasks 2–3.
- Produces:
  - Preloaded 7 Wuthering Waves avatars at the top of `demoAvatars` (default active avatar `'shorekeeper'`, default desktop-pet size `240`), keeping `'rin'` and `'nadeshiko'` for comparison.
  - Desktop Pet Stage controls in `PlaygroundSection.vue`:
    - Size presets (`180px` 紧凑桌宠 / `240px` 标准桌宠 / `320px` 高清看板 / `48px` 列表图标) + continuous slider `48..360px`;
    - Desktop backdrop switcher (`'checker'` 透明棋盘格 / `'dark'` 暗色桌面 / `'light'` 亮色桌面) passed to `AvatarStage.vue`;
    - Click-on-avatar interaction: clicking the `<BotAvatar>` stage plays a random or selected action (`happy`, `nod`, `shake`, `angry`, `blink`);
    - Live Eye Style toggle (`'wuwa'` 鸣潮灵动瞳 vs `'solid'` 极简纯色瞳).
  - 6-Layer Maker UI support in `NewUploadStep.vue` & `maker.ts`: SVG layer role dropdowns include `backExtra`（后景悬浮层）and `frontExtra`（前景头纱/配饰层）, `frontExtra` mode (`veil`/`crown`) & opacity slider in `tweaks.ts`, and `version: 2` `.json` export.

- [ ] **Step 1: Write failing E2E tests in `tests/playground-e2e.test.mjs` (including Review Focus #5)**

启动 Vite 构建产物 (`apps/playground/dist`) 静态服务并在无头 Chrome 中验证：
1. 首页默认展示 `守岸人` (`240px` 桌宠尺寸)，角色选择器包含全部 7 位《鸣潮》角色与 `Rin`；
2. 切换尺寸预设 `180px / 240px / 320px` 与背景模式 `checker / dark / light` 正常生效，点击头像可触发动作播放；
3. `test_rapid_pack_switch_releases_textures_and_updates_shellmap` *(Review Focus #5)*: 在 `320px` 高分屏设置下连续快速切换全部 7 个《鸣潮》角色 2 轮，断言无 WebGL 报错、最终选中角色的 `shellMapFor === el.config.head` 已同步刷新且 GPU 纹理缓存数未无限增长；
4. `/#/maker` 页面可导入含 6 类角色的 SVG，切换 `backExtra` / `frontExtra` 角色并成功构建 `version: 2` 预览包。

- [ ] **Step 2: Run `pnpm build` and `node --test tests/playground-e2e.test.mjs` to verify failure**

Run: `pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa build; node --test C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa\tests\playground-e2e.test.mjs`
Expected: FAIL (7 WuWa avatars, desktop-pet stage presets, and 6-layer Maker controls not yet wired).

- [ ] **Step 3: Implement Desktop Pet Stage, 7-character roster, and 6-layer Maker UI in `apps/playground/`**

按上述 Interfaces 更新 `avatars.ts`（通过 `?url` 按需加载 `avatars/wuwa/*.json` 避免首屏 JS 包体积膨胀）、`AvatarStage.vue`（棋盘格/深浅桌面背景样式）、`PlaygroundSection.vue`（通过 `:eye-style="eyeStyle"` prop 零开销实时切换 `'wuwa'` 与 `'solid'` 瞳孔模式）、`tweaks.ts`、`maker.ts`、`NewUploadStep.vue` 及中英文 i18n 文案。

- [ ] **Step 4: Run `pnpm typecheck`, `pnpm build`, and full `pnpm test` suite**

Run: `pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa typecheck; pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa build; pnpm --dir C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa test`
Expected: PASS (`typecheck` 0 errors, Vite production bundle succeeds, and all test files `baseline`, `core-6layer`, `maker-wuwa`, `pipeline-qa`, `wuwa-packs`, `playground-e2e` pass 100%).

- [ ] **Step 5: Commit Task 6**

```powershell
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa add apps/playground/ tests/playground-e2e.test.mjs
git -C C:\Users\Legion\.gemini\antigravity\scratch\bot-avatar-wuwa commit -m "feat(playground): add WuWa 7-character desktop-pet stage and 6-layer Maker support"
```

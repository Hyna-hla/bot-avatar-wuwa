# 贡献指南 · Contributing to `bot-avatar-wuwa`

感谢你愿意一起为《鸣潮》玩家社区添砖加瓦！无论是贡献**新的共鸣者 `.json` 角色包**、改进桌面/手机端体验，还是优化底层 2.5D WebGL 着色器，都非常欢迎提交 Issue 或 Pull Request。

---

## 一、如何贡献新的《鸣潮》共鸣者角色包

1. **视觉与美术规范**
   - 统一采用清爽的暖瓷白麻糬脸肤色（约 `#FDF6F0`），确保脸部 `face` 层 **100% 纯净无杂点**（任何刘海、发丝、头饰像素都不得残留在 `face` 层）；
   - 6 层职责清晰：
     - `backExtra`：头后悬浮物（共鸣光环、星蝶、长发簪、背后飘带），开启 `unlit: true`；
     - `back`：后脑主发块与高马尾/丸子头（裸露下巴列需向上内缩，避免 `-12°` 抬头露出下巴底影）；
     - `face`：瓷白脸庞 + 腮红（不含瞳孔）；
     - `eyes`：左右对称分离的高清瞳孔层；
     - `hair`：前额刘海与脸侧物理摆动鬓发；
     - `frontExtra`：贴合前发或悬浮的配饰（双角、发箍、发夹、花环、半透明头纱）。
2. **制作方式**
   - **方式 A（零代码浏览器工坊）**：运行 `pnpm dev` 打开 `http://127.0.0.1:5173/#/maker`，使用分层 SVG / 多图层模式生成并导出 `<id>.json`；
   - **方式 B（管线脚本精修）**：在 `tools/wuwa-pipeline/characters.mjs` 中注册角色元数据与 `rigOverrides`，将 `1024×1024` 透明 PNG 图层放入 `tools/wuwa-pipeline/work/<id>/`，通过 `tools/wuwa-pipeline/build-pack.mjs` 编译到 `avatars/wuwa/<id>.json`。
3. **必过 9 宫格 WebGL 自动化质检**
   提交前请运行全量质检，确保极限 `±18°` 偏航与 `-12°/+8°` 俯仰下 **`borderClipPx === 0`**（零贴边裁切）且 **`chinDarkBowlRatio < 0.02`**（零抬头下巴黑影）：
   ```bash
   pnpm test
   ```

---

## 二、本地开发与测试流程

```bash
# 安装依赖
pnpm install

# 类型检查 + Web 工作台构建
pnpm typecheck
pnpm build

# 运行全部 32 项单元 / WebGL 渲染 / 桌宠打包回归测试
pnpm test

# 本地调试 Windows 桌宠
pnpm pet

# 构建签名 Android APK
pnpm pet:apk
```

---

## 三、版权与社区守则

- 请仅提交原创绘制或由你本人通过合规工具制作并精修的同人 Q 版麻糬头资产，**严禁直接解包提取游戏内原始商用贴图或模型文件**；
- 所有提交的代码默认遵循仓库 [MIT License](LICENSE)，所有《鸣潮》角色衍生同人素材严格遵循**免费、非商业化共享**原则。

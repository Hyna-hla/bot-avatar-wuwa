# 开发指南

## 仓库结构

这是一个 pnpm workspace。

| 目录 | 包名 | 内容 |
| --- | --- | --- |
| `packages/core` | `@bot-avatar/core` | `<bot-avatar>` 自定义元素（渲染器）；`@bot-avatar/core/rin` 是内置 Rin 的贴图 |
| `packages/vue` | `@bot-avatar/vue` | Vue 3 封装 |
| `packages/react` | `@bot-avatar/react` | React 封装 |
| `packages/maker` | `@bot-avatar/maker` | 拆层（分层 SVG 或两张图变成头像包）、提示词、保存头像的存储 |
| `apps/playground` | — | 网站：Vite + Vue 3 + TS，包含首页、文档和制作头像三个部分 |
| `tools/` | — | 素材处理脚本和检查页 |
| `assets/` | — | Rin 的各层，以及生成的原始图片 |

## 脚本

```sh
pnpm install
pnpm dev        # 打开网站 http://127.0.0.1:5173
pnpm build      # 构建到 apps/playground/dist（静态站，hash 路由，可放在任意子路径）
pnpm typecheck
```

网站用的是 ES module，需要通过 http 打开（`pnpm dev` 或 `vite preview`），不能直接双击 `file://`。`tools/` 里的检查页是普通 script，可以直接用 `file://`。

## 重新生成 Rin 的素材

1. 用 `tools/agy-prompts/1-front-view.md` 让 agy 的 `image-generator` 出几张正脸（参考图是原图垫绿底），挑一张。
2. 用 `tools/agy-prompts/2-remove-bangs.md` 让它在那张图上**只去掉刘海**（必须和原图逐像素对齐）。
3. 运行 `tools/prep_front_layers.py <正脸.jpg> <去刘海.jpg> <项目目录>`：它会拆层、抠绿、生成 `packages/core/src/rin-front-texture.js`，并打印眼睛位置等参数。现在它还会把眼睛输出成一层 sprite，脸层里眼睛的位置补成肤色。需要 Pillow、NumPy、SciPy。
4. 换了图的话，按打印出来的数值更新 `rigs.rin`。

Rin 用到的两张生成图在 `assets/generated/`。

## 检查工具

都用 macOS 上的 Google Chrome 无头模式渲染；`.mjs` 需要 Node 22 或更高版本（内置 WebSocket）。

- `tools/poses.html?y=-18,0,18&p=-12,0,8&s=300`：一次摆出多个固定姿势（`y` 是左右、`p` 是上下、`s` 是尺寸），还能用 URL 临时改参数（`lw`、`ll`、`blur`、`straight`、`nolocks`、`noshell`、`side` 等，见文件里的脚本）。截图的命令：

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --use-angle=metal --allow-file-access-from-files --virtual-time-budget=3000 --window-size=2000,460 --screenshot=out.png "file://$PWD/tools/poses.html?y=-18,-14,0,14,18&p=0&s=300"
```

- `node tools/drive.mjs <输出目录> "http://127.0.0.1:5173/#/"`：模拟鼠标在列表和大头像上移动，逐步截图，并打印页面报错。
- `node tools/film.mjs <输出目录> "http://127.0.0.1:5173/#/"`：鼠标快速从左甩到右的连拍，附带每帧的头部 / 龙须角度（用来看甩动和回弹）。
- `tools/streak_scan.py <截图...>`：找远离实体像素的淡色细线（龙须被挤扁时会出现）。噪声不小，只适合粗筛，确认还是要放大看图。
- `tools/maker-test.html?f=正脸.png&a=去刘海.png&y=-18,0,18&p=-12,0,8&s=220`：用两张图跑一遍拆层，摆出姿势网格和各层贴图（加 `&r=改色.png` 带上可选的第三张图，加 `&debug=1` 还会显示中间的遮罩）。需要 http（图片要同源），例如在上一级目录运行 `python3 -m http.server`。
- `node tools/maker-run.mjs "<maker-test.html 的 URL>" out.png [pack.json]`：无头运行上面这页，截图并打印识别结果和 rig。

## 回归习惯

每次改动之后都要跑这些检查。它们怎样发现真实的问题，见[踩坑记录](pitfalls.md)。

- Rin 和 `HEAD` 逐像素对比。
- 十来个角色的姿势网格。
- 动了拆层时，十来个角色的各层和 `HEAD` 逐像素对比，有变化的逐个看。
- 网站的端到端测试：`npm run dev` 之后上传两张图、调滑块、保存、重新打开、点选肤色、导入，并检查首页的演示列表。
- 动了组件时，再跑 Vue / React 测试 app、SSR 和 `tsc`。
- 动了表情 / 动作时，逐帧看每个动作，并在 50 px 小图上再看一遍。
- 永远用全尺寸、转头的姿势检查，不要只看缩略图。
- 改之前先备份，并给出前后对比图。

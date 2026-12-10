# bot-avatar

[English](README.md) | 简体中文

一个小巧的 Web 组件：把一张平面的角色头像画成「伪 3D」，让它跟着鼠标转头。效果复刻自 Grok / X 对话列表里的 Bot 头像。自带 Rin 的头像，也可以用任何角色做一个自己的。

> **在线体验：** [**bot-avatar.jaciezyt.com**](https://bot-avatar.jaciezyt.com) · [在线制作头像](https://bot-avatar.jaciezyt.com/#/maker) · [文档](https://bot-avatar.jaciezyt.com/#/docs)

[![Rin and Nadeshiko turning toward the cursor](docs/images/hero.png)](https://bot-avatar.jaciezyt.com)

## 特性

- `<bot-avatar>` 自定义元素（WebGL），另有轻量的 Vue 3 / React 封装，自带 TypeScript 类型。
- 只用一张正脸图就能做出 3D 感：分层视差、后脑勺壳、自然下垂的龙须、转头明暗。眼睛先看过去，头随后跟上。
- 动作（`play('nod')`）和保持的表情（`expression="happy"`）由着色器现画，所有头像都直接可用；也可以自己写关键帧动作。
- 自带头像制作工具：两张 AI 生成的图进去，一个 `.json` 头像包出来，全程在浏览器里完成。
- 所有头像共用一个离屏 WebGL 上下文，长列表也没问题；支持 SSR。

## 安装

```sh
pnpm add @bot-avatar/vue    # Vue 3
pnpm add @bot-avatar/react  # React 18 / 19
pnpm add @bot-avatar/core   # 纯 HTML / Web Component
```

## 用法

Vue 3：

```vue
<script setup>
import { BotAvatar } from '@bot-avatar/vue'
import mika from './mika.json' // 用「制作头像」页做出来的头像包
</script>

<template>
  <BotAvatar :pack="mika" track="page" style="width: 200px" />
</template>
```

React：

```jsx
import { BotAvatar } from '@bot-avatar/react'
import mika from './mika.json'

export default () => <BotAvatar pack={mika} track="page" style={{ width: 200 }} />
```

纯 HTML：

```html
<script src="bot-avatar.js"></script>
<bot-avatar pack="my-avatar.json" track="page" style="width: 200px"></bot-avatar>
```

更多见[快速开始](docs/zh/getting-started.md)。

## 用自己的角色做一个

打开[在线制作头像](https://bot-avatar.jaciezyt.com/#/maker)页（或本地运行 `pnpm dev`），复制里面的两条提示词，在同一个对话里连同角色图片一起发给能画图的 AI（推荐 Gemini）。把得到的两张图拖进页面，点「生成头像」，用滑块微调，然后保存，或者下载 `.json`。如果拆出来的前发有洞，或者龙须多出一截，可以再用可选的第三条提示词让它把前发改色，把这张图放进第三个格子，再生成一次。详细步骤见[制作自己的头像](docs/zh/maker.md)。

## 文档

- [快速开始](docs/zh/getting-started.md)：安装、Vue、React、纯 HTML、尺寸、SSR
- [API](docs/zh/api.md)：属性、事件、方法、类型
- [表情和动作](docs/zh/expressions.md)：`play()`、`expression`、自定义动作
- [制作自己的头像](docs/zh/maker.md)：制作页、提示词、滑块、头像包格式
- [原理](docs/zh/how-it-works.md)：2.5D 是怎么做的
- [调参手册](docs/zh/rig.md)：全部 rig 参数
- [开发指南](docs/zh/development.md)：仓库结构、脚本、检查工具
- [踩坑记录](docs/zh/pitfalls.md)：遇到过的问题和解决办法

## 开发

```sh
pnpm install
pnpm dev        # 打开 http://127.0.0.1:5173
pnpm build      # 构建到 apps/playground/dist
pnpm typecheck
```

## 开源协议

代码基于 [MIT License](LICENSE) 开源。

内置示例角色素材（Rin 与抚子，包括 `packages/core/src/rin-front-texture.js`、`assets/`、`avatars/`、`apps/playground/src/assets/` 和 `docs/images/`）仅作非商业演示，版权归原作者所有，不适用 MIT 协议。

# 快速开始

`<bot-avatar>` 是一个自定义元素：它把一张平面的角色头像画出来，并让头像转向鼠标。这一页讲安装和几种常见用法，所有选项见 [API](api.md)。

## 安装

```sh
pnpm add @bot-avatar/vue    # Vue 3
pnpm add @bot-avatar/react  # React 18 / 19
pnpm add @bot-avatar/core   # 纯 HTML / Web Component
```

| 包 | 内容 |
| --- | --- |
| `@bot-avatar/core` | `<bot-avatar>` 元素（渲染器）；`@bot-avatar/core/rin` 是内置 Rin 的贴图 |
| `@bot-avatar/vue` | Vue 3 封装 |
| `@bot-avatar/react` | React 18 / 19 封装 |
| `@bot-avatar/maker` | 制作头像用的拆层、提示词和存储（见[制作自己的头像](maker.md)） |

## Vue 3

```vue
<script setup>
import { BotAvatar } from '@bot-avatar/vue'
import mika from './mika.json' // 「制作头像」页下载的头像包
</script>

<template>
  <BotAvatar :pack="mika" track="page" style="width: 200px" @load="onReady" />

  <!-- 列表里：悬停这一行时它看向鼠标 -->
  <a class="row" data-bot-zone>
    <BotAvatar pack="/avatars/mika.json" style="width: 48px" /> Mika
  </a>
</template>
```

想全局使用，就 `app.use(BotAvatarPlugin)`（`import { BotAvatarPlugin } from '@bot-avatar/vue'`）。

如果在 Vue 模板里直接写原生的 `<bot-avatar>` 标签，需要在 `vite.config` 里告诉编译器它是自定义元素：`isCustomElement: (tag) => tag === 'bot-avatar'`。用 `<BotAvatar>` 组件则不需要。

## React 18 / 19

```jsx
import { BotAvatar } from '@bot-avatar/react'
import mika from './mika.json'

<BotAvatar pack={mika} track="page" style={{ width: 200 }} onLoad={onReady} />

<a className="row" data-bot-zone>
  <BotAvatar pack="/avatars/mika.json" style={{ width: 48 }} /> Mika
</a>
```

## 纯 HTML

不用框架的话，`import '@bot-avatar/core'`，或者直接加载脚本，然后写标签：

```html
<script src="packages/core/src/bot-avatar.js"></script>
<bot-avatar pack="my-avatar.json" track="page" style="width: 200px"></bot-avatar>
```

也可以不用头像包，自己给各层图片。内置的 Rin 就是这样用的：

```html
<a class="row" data-bot-zone>
  <bot-avatar rig="rin"
              back="assets/rin_front_back.png"
              src="assets/rin_front_face.png"
              hair="assets/rin_front_hair.png"
              eyes="assets/rin_front_eyes.png"
              fallback="assets/rin_front.png"></bot-avatar>
</a>
```

`back`、`hair`、`eyes` 都是可选的。只给 `src="assets/rin_front_head.png"`（后发和脸合在一张图里）也能用，只是没有后发视差。

### 直接打开本地文件（`file://`）

- `pack="…"` 要 fetch 文件，页面必须通过 http / https 打开。在 `file://` 下，可以先 `BotAvatar.define('mine', pack)` 把头像包放进内存，再写 `rig="mine"`。
- 各层图片必须同源或带 CORS，因为 WebGL 读不了被污染的图片。`file://` 下请用 data URL（见 `packages/core/src/rin-front-texture.js`）。
- 演示站是 ES module 构成的，必须通过 http 打开（`pnpm dev` 或 `vite preview`）。`tools/` 里的检查页是普通 script，可以直接用 `file://`。

## 尺寸

用 CSS 的 `width` 控制大小。元素是正方形，默认 48px。

```html
<bot-avatar pack="my-avatar.json" style="width: 200px"></bot-avatar>
```

画布比元素大一圈，转头时甩出框外的头发不会被裁掉。排版时要留意：画面可能比盒子稍微大一点。

## 跟随鼠标

- `track="hover"`（默认）：只在最近的 `data-bot-zone` 祖先元素里跟随鼠标，通常是列表里的一行；鼠标移出就回到待机姿势。
- `track="page"`：整个页面都跟随。

## 服务端渲染

Nuxt 和 Next.js 可以直接用。服务端只输出一个空的 `<bot-avatar>` 标签，到浏览器里才开始画。React 版带有 `'use client'`。

## 打包头像包

头像包里的图片是 data URL，一个包大约 300 到 400 KB。用 `import` 引入的话，它会被打进 JS 包里。头像多的时候，建议把 `.json` 放到 `public/`，用 URL 加载（`pack="/avatars/mika.json"`）。同一个 URL 只会请求一次，所有用到它的头像共用。

## 接下来

- [API](api.md)：全部属性、方法和类型
- [表情和动作](expressions.md)：让它眨眼、点头、微笑
- [制作自己的头像](maker.md)：用自己的角色做一个头像包

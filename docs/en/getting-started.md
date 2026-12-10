# Getting started

`<bot-avatar>` is a custom element that draws a flat character head and turns it toward the pointer. This page covers installing it and the common ways to use it. For every option, see [API](api.md).

## Install

```sh
pnpm add @bot-avatar/vue    # Vue 3
pnpm add @bot-avatar/react  # React 18 / 19
pnpm add @bot-avatar/core   # plain HTML / Web Component
```

| Package | Contents |
| --- | --- |
| `@bot-avatar/core` | The `<bot-avatar>` element (the renderer). `@bot-avatar/core/rin` holds the textures of the built-in Rin. |
| `@bot-avatar/vue` | Vue 3 wrapper |
| `@bot-avatar/react` | React 18 / 19 wrapper |
| `@bot-avatar/maker` | Layer splitting, prompts and storage for the maker (see [Making your own avatar](maker.md)) |

## Vue 3

```vue
<script setup>
import { BotAvatar } from '@bot-avatar/vue'
import mika from './mika.json' // a pack downloaded from the Maker page
</script>

<template>
  <BotAvatar :pack="mika" track="page" style="width: 200px" @load="onReady" />

  <!-- In a list: the avatar looks at the pointer while you hover this row -->
  <a class="row" data-bot-zone>
    <BotAvatar pack="/avatars/mika.json" style="width: 48px" /> Mika
  </a>
</template>
```

To register the component globally, use `app.use(BotAvatarPlugin)` (`import { BotAvatarPlugin } from '@bot-avatar/vue'`).

If you write the raw `<bot-avatar>` tag in a Vue template instead, tell the compiler it is a custom element in `vite.config`: `isCustomElement: (tag) => tag === 'bot-avatar'`. The `<BotAvatar>` component does not need this.

## React 18 / 19

```jsx
import { BotAvatar } from '@bot-avatar/react'
import mika from './mika.json'

<BotAvatar pack={mika} track="page" style={{ width: 200 }} onLoad={onReady} />

<a className="row" data-bot-zone>
  <BotAvatar pack="/avatars/mika.json" style={{ width: 48 }} /> Mika
</a>
```

## Plain HTML

Without a framework, import the package (`import '@bot-avatar/core'`) or load the script directly, then use the tag:

```html
<script src="packages/core/src/bot-avatar.js"></script>
<bot-avatar pack="my-avatar.json" track="page" style="width: 200px"></bot-avatar>
```

You can also pass the layers yourself, without a pack. This is how the built-in Rin is used:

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

`back`, `hair` and `eyes` are optional. With only `src="assets/rin_front_head.png"` (back hair and face in one picture) it still works, just without the back-hair parallax.

### Opening files from disk (`file://`)

- `pack="…"` fetches a file, so the page has to be served over http or https. On `file://`, register the pack in memory instead: call `BotAvatar.define('mine', pack)` and write `rig="mine"`.
- Layer images must be same-origin or CORS-enabled, because WebGL cannot read tainted images. On `file://`, use data URLs (see `packages/core/src/rin-front-texture.js`).
- The playground is built from ES modules and must be opened over http (`pnpm dev` or `vite preview`). The check pages in `tools/` are plain scripts and do work from `file://`.

## Size

Size the avatar with the CSS `width`. The element is square and defaults to 48px.

```html
<bot-avatar pack="my-avatar.json" style="width: 200px"></bot-avatar>
```

The canvas is a little larger than the element, so hair that swings past the box while the head turns is not clipped. Keep this in mind when you lay things out: the drawing can extend slightly beyond the box.

## Following the pointer

- `track="hover"` (the default): the avatar follows the pointer only while it is inside the closest ancestor marked `data-bot-zone`, typically a list row. Outside the zone it returns to its idle look.
- `track="page"`: it follows the pointer anywhere in the window.

## Server-side rendering

Nuxt and Next.js work out of the box. On the server the component renders an empty `<bot-avatar>` tag, and drawing starts in the browser. The React build includes `'use client'`.

## Bundling packs

The images inside a pack are data URLs, 300 to 400 KB per pack. If you `import` a pack, it goes into your JS bundle. With many avatars, put the `.json` files in `public/` and load them by URL instead (`pack="/avatars/mika.json"`). A URL is fetched once and shared by every avatar that uses it.

## Next

- [API](api.md) for every attribute, method and type
- [Expressions and actions](expressions.md) to make it blink, nod and smile
- [Making your own avatar](maker.md) to make a pack from your own character

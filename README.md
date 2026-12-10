# bot-avatar

English | [简体中文](README.zh-CN.md)

A small web component that draws a flat character head and makes it turn toward your cursor, as if it were 3D. It is a re-creation of the head-turning bot avatar in the Grok / X chat list. It ships with a built-in avatar (Rin), and you can make one from any character of your own.

> **Live Demo:** [**bot-avatar.jaciezyt.com**](https://bot-avatar.jaciezyt.com) · [Avatar Maker](https://bot-avatar.jaciezyt.com/#/maker) · [Docs](https://bot-avatar.jaciezyt.com/#/docs)

[![Rin and Nadeshiko turning toward the cursor](docs/images/hero.png)](https://bot-avatar.jaciezyt.com)

## Features

- A `<bot-avatar>` custom element (WebGL), plus thin Vue 3 and React wrappers with TypeScript types.
- Fake 3D from a single front-facing drawing: layered parallax, a back-of-the-head shell, hanging side locks, turn shading. Eyes lead, the head follows.
- Actions (`play('nod')`) and held expressions (`expression="happy"`), drawn by the shader, so every avatar gets them for free. Custom keyframed clips are supported.
- An avatar maker: two AI-generated pictures in, one `.json` avatar pack out, all in the browser.
- Every avatar shares one offscreen WebGL context, so long lists are fine. Works with SSR.

## Install

```sh
pnpm add @bot-avatar/vue    # Vue 3
pnpm add @bot-avatar/react  # React 18 / 19
pnpm add @bot-avatar/core   # plain HTML / Web Component
```

## Usage

Vue 3:

```vue
<script setup>
import { BotAvatar } from '@bot-avatar/vue'
import mika from './mika.json' // a pack made with the maker
</script>

<template>
  <BotAvatar :pack="mika" track="page" style="width: 200px" />
</template>
```

React:

```jsx
import { BotAvatar } from '@bot-avatar/react'
import mika from './mika.json'

export default () => <BotAvatar pack={mika} track="page" style={{ width: 200 }} />
```

Plain HTML:

```html
<script src="bot-avatar.js"></script>
<bot-avatar pack="my-avatar.json" track="page" style="width: 200px"></bot-avatar>
```

More in [Getting started](docs/en/getting-started.md).

## Make your own avatar

Open the [online Maker](https://bot-avatar.jaciezyt.com/#/maker) (or run `pnpm dev` locally), and copy the two prompts. Give them, in one chat, to an image model (Gemini works well) together with a picture of your character. Drop the two resulting pictures into the page, click Build avatar, tweak the sliders, then save the avatar or download the `.json`. If the split bangs come out with holes, or a lock longer than drawn, an optional third prompt has the model recolor the front hair; put that picture into the third box and build again. Details are in [Making your own avatar](docs/en/maker.md).

## Documentation

- [Getting started](docs/en/getting-started.md): install, Vue, React, plain HTML, sizing, SSR
- [API](docs/en/api.md): attributes, events, methods, types
- [Expressions and actions](docs/en/expressions.md): `play()`, `expression`, custom clips
- [Making your own avatar](docs/en/maker.md): the maker, prompts, sliders, pack format
- [How it works](docs/en/how-it-works.md): the 2.5D approach
- [Rig reference](docs/en/rig.md): every tuning parameter
- [Development](docs/en/development.md): repo layout, scripts, tools
- [Pitfalls and lessons](docs/en/pitfalls.md): what went wrong and how it was fixed

## Development

```sh
pnpm install
pnpm dev        # playground at http://127.0.0.1:5173
pnpm build      # static site in apps/playground/dist
pnpm typecheck
```

## License

Code is licensed under the [MIT License](LICENSE).

Demo character assets (Rin and Nadeshiko, including `packages/core/src/rin-front-texture.js`, `assets/`, `avatars/`, `apps/playground/src/assets/`, and `docs/images/`) are for non-commercial demonstration only and remain the property of their respective copyright holders.

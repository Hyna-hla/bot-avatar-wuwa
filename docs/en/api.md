# API

Reference for the `<bot-avatar>` element and its Vue and React wrappers.

## Attributes and props

Every attribute is also a property on the element (`el.pack = 'x.json'`, `el.pose = [10, -5]`, `el.idle = [0, 0]`). In the Vue and React components they are props with the same names.

| Attribute / prop | Description |
| --- | --- |
| `pack` | An avatar pack: an imported object (Vue / React), or the URL of a `.json` file. A URL is fetched once and shared by every avatar that uses it. Its rig and layers are used; explicit attributes still win. |
| `rig` | A rig id: the built-in `rin`, or an id registered with `BotAvatar.define()` (`defineAvatar()` in Vue / React), useful when several places share one avatar. |
| `track` | `hover` (default): follow the pointer only inside the closest `[data-bot-zone]` ancestor. `page`: follow it anywhere in the window. |
| `pose` | `[yaw, pitch]` in degrees (or the string `"yaw pitch"`). Freezes the gaze, so the avatar ignores the pointer. Handy for static or debug views; it also turns off idle blinking. |
| `idle` | `[yaw, pitch]` in degrees (or `"yaw pitch"`): where the avatar looks while it is not following the pointer, i.e. its default heading. A positive `yaw` looks to the viewer's right and a negative `pitch` looks up; `"0 0"` faces straight ahead. Without it, the rig's `idle` is used (`"12 -9"`, a little up and to the right, for Rin and for packs from the Maker). Changing it on the fly turns an avatar that isn't following the pointer smoothly toward the new heading. |
| `expression` | The held expression: `neutral` (default), `happy` or `angry`. See [Expressions and actions](expressions.md). |
| `blink` | `off` disables idle blinking. |
| `src` `hair` `back` `eyes` `fallback` | Layer images, for use without a pack. See below. |

Changing the `pack` object in place updates the avatar while keeping its current heading, which is what makes live editing possible. When the component unmounts, its GPU memory is released.

## Layer attributes

Instead of a pack you can give the layers directly. They are listed back to front.

| Attribute | Layer |
| --- | --- |
| `back` | Optional. The back hair: the whole head outline, drawn behind `src`. When present, `src` is just the face. |
| `src` | The head layer (or the whole drawing when there is no `back`). A square, power-of-two image works best. |
| `hair` | Optional. The front hair (bangs and locks in front of the face), drawn slightly in front of the head. |
| `eyes` | Optional. The eyes as their own layer. In sprite mode this is the eyes alone as RGBA; in mask mode (only the legacy `rin-side`) R is eye coverage, G where the eyes may show, B the area to paint out. |
| `fallback` | Optional. A flat image shown when WebGL is unavailable. Defaults to the pack's flat drawing, else `src`. |

Images must be same-origin or CORS-enabled. Data URLs always work.

## Events

| Event | When |
| --- | --- |
| `load` | The layers have loaded and the avatar has been drawn. Vue: `@load`. React: `onLoad`. |

## Methods and properties on the element

```js
const el = document.querySelector('bot-avatar')
await el.play('nod')      // resolves when the action ends or is replaced by another
el.expression = 'angry'   // or the attribute expression="angry"
```

| Member | Description |
| --- | --- |
| `play(action)` | Plays an action on top of the pointer following. `action` is a name from `BotAvatar.clips` (`blink`, `nod`, `shake`, `happy`, `angry`, or your own) or a clip object. Returns a Promise. |
| `expression` | Get or set the held expression. |
| `config` | The rig the element is using (a read-only view; it used to be called `rig`, which clashed with the `rig` attribute). |

## Static API: `BotAvatar`

The global `window.BotAvatar` (also reachable from the element's class) holds the registries.

| Member | Description |
| --- | --- |
| `BotAvatar.define(id, pack)` | Registers a pack under an id, so `<bot-avatar rig="id">` works. Defining the same id again live-updates every avatar already showing it. |
| `BotAvatar.undefine(id)` | Forgets the pack and frees its GPU memory once no element shows it. |
| `BotAvatar.rigs` | Rig parameters by id. See [Rig reference](rig.md). |
| `BotAvatar.clips` | Actions for `play(name)`. Add your own. |
| `BotAvatar.expressions` | Expressions for `expression`. Add your own, such as `{ lid: 0.35, bend: 0, cut: 0 }`. |

## Vue

```vue
<script setup>
import { ref } from 'vue'
import { BotAvatar, defineAvatar } from '@bot-avatar/vue'

const avatar = ref(null)
// avatar.value.el   → the <bot-avatar> element
// avatar.value.play('nod')
</script>

<template>
  <BotAvatar ref="avatar" :pack="pack" />
</template>
```

- `BotAvatar`: the component. It exposes `el` (a ref to the element) and `play()`.
- `defineAvatar(id, pack)`: registers a pack globally (client only), for `<BotAvatar rig="id">`.
- `BotAvatarPlugin`: `app.use(BotAvatarPlugin)` makes `<BotAvatar>` available in every template.

## React

```jsx
import { useRef } from 'react'
import { BotAvatar, defineAvatar } from '@bot-avatar/react'

const ref = useRef(null)
// ref.current is the <bot-avatar> element itself
// ref.current.play('nod')

<BotAvatar ref={ref} pack={pack} onLoad={onReady} />
```

`BotAvatar` forwards its ref to the element. It also accepts all normal HTML attributes (`style`, `className`, …). `defineAvatar(id, pack)` registers a pack globally on the client.

## TypeScript

Types ship with the packages. The main ones:

- `AvatarPack`: the pack JSON (`format`, `version`, `name`, `created`, `rig`, `layers`, `meta`).
- `AvatarRig`: the rig parameters.
- `BotAvatarElement`: the element, including `play()`.
- `AvatarTrack` (`'hover' | 'page'`), `AvatarExpression` (`'neutral' | 'happy' | 'angry'`), `AvatarAction` (`'blink' | 'nod' | 'shake' | 'happy' | 'angry'`).
- `AvatarClip`, `AvatarChannel`, `AvatarKey`, `AvatarEase`: for custom clips.
- `BotAvatarProps`: the props of the Vue and React components.

The expression and action types also accept any string, so custom names type-check. The Vue and React packages re-export these types.

## Behaviour

- **Idle:** when it is not following the pointer, the avatar looks slightly up and to the right by default (the rig's `idle`), copying the resting pose in the original recording. The `idle` attribute changes it.
- **Hover zones:** while the pointer is over a zone, the avatar looks at it. With the pointer right over the avatar it looks straight at you, and the further away it gets, the further it looks aside (smoothly saturating). When the pointer leaves, a spring brings it back to idle.
- **Idle blinking:** it blinks every 2 to 6 seconds (sometimes twice in a row), only while on screen. It does not blink when `pose` is set, when `blink="off"`, or when the system asks for reduced motion.
- **Reduced motion:** with "reduce motion" on, actions only change the eyes and the head stays still.
- **No WebGL:** the `fallback` flat image is shown.
- **Rendering cost:** all avatars share one offscreen WebGL context, and frames are only rendered while something is moving.

# API

`<bot-avatar>` 元素及其 Vue、React 封装的参考。

## 属性和 props

所有属性同时也是元素上的 property（`el.pack = 'x.json'`、`el.pose = [10, -5]`、`el.idle = [0, 0]`）。在 Vue 和 React 组件里，它们是同名的 props。

| 属性 / prop | 说明 |
| --- | --- |
| `pack` | 头像包：import 进来的对象（Vue / React），或 `.json` 的 URL。URL 只请求一次，多个头像共用。头像包里的 rig 和各层都会用上，显式写的属性优先。 |
| `rig` | rig 的 id：内置的 `rin`，或用 `BotAvatar.define()`（Vue / React 里是 `defineAvatar()`）注册过的 id。多处共用同一个头像时很方便。 |
| `track` | `hover`（默认）：只在最近的 `[data-bot-zone]` 祖先里跟随鼠标；`page`：整页跟随。 |
| `pose` | `[yaw, pitch]`（度，也可以写成字符串 `"yaw pitch"`）。固定视线，不再跟鼠标。适合静态展示和调试，同时会关掉待机眨眼。 |
| `idle` | `[yaw, pitch]`（度，也可以写成 `"yaw pitch"`）。不跟随鼠标时看的方向，也就是默认朝向。`yaw` 为正看向屏幕右边，`pitch` 为负往上看；`"0 0"` 是正视前方。不写就用 rig 里的 `idle`（Rin 和制作出来的头像都是 `"12 -9"`，微微看向右上）。运行中改它，不在跟随鼠标的头像会平滑地转过去。 |
| `expression` | 保持的表情：`neutral`（默认）、`happy`、`angry`。见[表情和动作](expressions.md)。 |
| `blink` | `off`：不自动眨眼。 |
| `src` `hair` `back` `eyes` `fallback` | 不用头像包时，直接给各层图片，见下一节。 |

换一个 `pack` 对象会原地更新，并保持当前朝向，所以可以做实时编辑。组件卸载时会自动释放显存。

## 图层属性

不用头像包的话，可以直接给各层图片。下面是从后往前的顺序。

| 属性 | 图层 |
| --- | --- |
| `back` | 可选。后发：整个头的轮廓，画在 `src` 后面。有它时，`src` 就只是脸。 |
| `src` | 头部图层（没有 `back` 时是整张图）。正方形、边长为 2 的幂最合适。 |
| `hair` | 可选。前发（脸前面的刘海和发束），比头稍微靠前。 |
| `eyes` | 可选。眼睛单独一层。sprite 模式下就是只有眼睛的 RGBA 图；mask 模式（目前只有旧的 `rin-side`）里 R 是眼睛覆盖度，G 是眼睛可以出现的范围（脸），B 是要擦掉的范围。 |
| `fallback` | 可选。没有 WebGL 时显示的平面图，默认用头像包里的平面图，再不行就用 `src`。 |

图片需要同源或带 CORS，data URL 随时可用。

## 事件

| 事件 | 触发时机 |
| --- | --- |
| `load` | 贴图加载完，头像已经画出来。Vue 里是 `@load`，React 里是 `onLoad`。 |

## 元素上的方法和属性

```js
const el = document.querySelector('bot-avatar')
await el.play('nod')      // 动作结束（或被下一个动作替换）时 resolve
el.expression = 'angry'   // 也可以写成属性 expression="angry"
```

| 成员 | 说明 |
| --- | --- |
| `play(action)` | 在跟随鼠标的基础上播放一个动作。`action` 可以是 `BotAvatar.clips` 里的名字（`blink`、`nod`、`shake`、`happy`、`angry`，或你自己加的），也可以直接传一个 clip 对象。返回 Promise。 |
| `expression` | 读取或设置保持的表情。 |
| `config` | 元素当前用的 rig（只读视图；它原来叫 `rig`，和 `rig` 属性冲突，所以改了名）。 |

## 静态 API：`BotAvatar`

全局的 `window.BotAvatar`（也可以从元素的类上拿到）里放着各种注册表。

| 成员 | 说明 |
| --- | --- |
| `BotAvatar.define(id, pack)` | 用一个 id 注册头像包，之后就能写 `<bot-avatar rig="id">`。重新 define 同一个 id，会实时更新所有正在显示它的头像。 |
| `BotAvatar.undefine(id)` | 忘掉这个头像包；没有元素再显示它时释放显存。 |
| `BotAvatar.rigs` | 按 id 存放的 rig 参数，见[调参手册](rig.md)。 |
| `BotAvatar.clips` | `play(name)` 用的动作，可以自己加。 |
| `BotAvatar.expressions` | `expression` 用的表情，可以自己加，比如 `{ lid: 0.35, bend: 0, cut: 0 }`。 |

## Vue

```vue
<script setup>
import { ref } from 'vue'
import { BotAvatar, defineAvatar } from '@bot-avatar/vue'

const avatar = ref(null)
// avatar.value.el   → <bot-avatar> 元素
// avatar.value.play('nod')
</script>

<template>
  <BotAvatar ref="avatar" :pack="pack" />
</template>
```

- `BotAvatar`：组件本身，暴露 `el`（指向元素的 ref）和 `play()`。
- `defineAvatar(id, pack)`：全局注册头像包（只在客户端），之后用 `<BotAvatar rig="id">`。
- `BotAvatarPlugin`：`app.use(BotAvatarPlugin)` 之后，所有模板里都能直接用 `<BotAvatar>`。

## React

```jsx
import { useRef } from 'react'
import { BotAvatar, defineAvatar } from '@bot-avatar/react'

const ref = useRef(null)
// ref.current 就是 <bot-avatar> 元素本身
// ref.current.play('nod')

<BotAvatar ref={ref} pack={pack} onLoad={onReady} />
```

`BotAvatar` 会把 ref 转发给元素，也接受普通的 HTML 属性（`style`、`className` 等）。`defineAvatar(id, pack)` 在客户端全局注册头像包。

## TypeScript

类型随包一起发布，主要有：

- `AvatarPack`：头像包 JSON（`format`、`version`、`name`、`created`、`rig`、`layers`、`meta`）。
- `AvatarRig`：rig 参数。
- `BotAvatarElement`：元素类型，含 `play()`。
- `AvatarTrack`（`'hover' | 'page'`）、`AvatarExpression`（`'neutral' | 'happy' | 'angry'`）、`AvatarAction`（`'blink' | 'nod' | 'shake' | 'happy' | 'angry'`）。
- `AvatarClip`、`AvatarChannel`、`AvatarKey`、`AvatarEase`：写自定义动作用。
- `BotAvatarProps`：Vue / React 组件的 props。

表情和动作的类型也接受任意字符串，所以自定义的名字不会报类型错误。Vue 和 React 包会重新导出这些类型。

## 行为

- **不跟随时**：默认微微看向右上（rig 的 `idle`），模仿录屏里的静止姿势；可以用 `idle` 属性改。
- **悬停某个区域**：头像看向鼠标。鼠标在头像正中时正视你，越远看得越偏（平滑饱和）。鼠标移开后，弹簧把它带回待机姿势。
- **待机眨眼**：每隔 2 到 6 秒眨一次（偶尔连眨两下），只在头像在屏幕上时。设了 `pose`、`blink="off"`，或系统开了「减少动态效果」时不眨。
- **减少动态效果**：系统开启后，动作只改眼睛，头不动。
- **没有 WebGL**：显示 `fallback` 平面图。
- **渲染开销**：所有头像共用一个离屏 WebGL 上下文，只有在动的时候才渲染。

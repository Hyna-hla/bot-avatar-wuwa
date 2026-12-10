# Expressions and actions

An avatar can play short **actions** (blink, nod, shake your head, …) and hold a longer-lived **expression** (happy, angry). Both work on every avatar, built-in or made with the maker, with no extra images.

```js
const el = document.querySelector('bot-avatar')
el.play('happy')            // actions: blink · nod · shake · happy · angry
await el.play('nod')        // a Promise: resolves when the action ends or is replaced
el.expression = 'angry'     // held expressions: neutral · happy · angry (or the attribute expression="happy")
```

## Actions

| Action | What it looks like | Duration |
| --- | --- | --- |
| `blink` | The eyes squash into a line and open again | 0.26 s |
| `nod` | Two nods | 0.8 s |
| `shake` | Shakes left and right, getting smaller | 0.85 s |
| `happy` | Blinks into ^ ^ eyes, hops twice (squashing before the jump and on landing), tilts left and right, then recovers | 1.6 s |
| `angry` | The upper lids slant down from the inner corners, head lowers, quick shudders, one puff, then recovers | 1.8 s |

How actions behave:

- They play on top of the pointer following, so the head keeps looking toward the pointer during an action. The head may turn up to 6° beyond its usual range, and returns inside it when the action is over.
- A new action replaces the one playing. The old action's head motion and eye shape fade out over 0.2 seconds, so nothing jumps. A blink never interrupts another action, and it is skipped while the eyes are already closed (^ ^).
- With reduced motion enabled in the system, actions only change the eyes and the head stays still.
- When no action is playing, the picture is pixel-identical to a plain avatar.

## Held expressions

`expression` is one of `neutral` (default), `happy` or `angry`.

Switching goes through a blink. If the eye shape has to change (happy to anything else), the avatar closes its eyes, swaps the shape while they are closed, and opens them again, so the change is hidden. Neutral to angry has no shape change and simply transitions, which reads as the brows pressing down.

## How the eyes are drawn

The eye shapes are drawn by the shader: the closed line, the ^ arcs and the angry slant are all computed from the eye layer. When an avatar loads, it measures the position, size and color of each eye. That is why Rin and every pack get expressions without regenerating any pictures, and why the Eye size and Eye brightness sliders keep working.

## Custom clips

An action is a few keyframe tracks.

```js
BotAvatar.clips.wave = {
  tracks: {
    roll: [[0, 0], [0.2, 10, 'out'], [0.5, -8], [0.8, 0]],   // [time in s, value, easing]
    lid:  [[0, 'base'], [0.1, 0.6], [0.7, 0.6], [0.8, 'base']],
  },
}
el.play('wave')
```

### Channels

Eye channels are absolute values:

| Channel | Meaning |
| --- | --- |
| `lid` | How open the eye is: 1 open, 0 closed |
| `bend` | Bends the closed line into a ^ (0 to 1) |
| `cut` | The angry slant (0 to 1) |

Head channels are added on top of pointer following:

| Channel | Meaning |
| --- | --- |
| `yaw` `pitch` `roll` | Degrees. Positive `roll` tilts the head counterclockwise. |
| `x` `y` | Translation. 1 is the avatar's width, and `y` points up. |
| `sy` | Squash. -0.05 makes the head 5% shorter, and it gets wider to keep its volume. |

### Keys and values

- A key is `[time in seconds, value, easing]`. The easing is optional and applies to the segment that ends at that key.
- A value can be a number, `'base'` (the value underneath this clip, such as the current expression) or `'from'` (the value when the clip started). The last two are for eye channels.
- End every track where it started (0 or `'base'`), otherwise the head or eyes jump when the clip ends.

### Easings

`linear`, `in`, `out`, `inOut` (the default), `outBack` (springy overshoot), or a cubic Bezier as `[x1, y1, x2, y2]`.

### Layers

A clip with `layer: 'blink'` plays over other actions, the way a blink does. All other clips replace each other.

```js
BotAvatar.clips.wink = { layer: 'blink', tracks: { lid: [[0, 'base'], [0.1, 0], [0.25, 'base']] } }
```

## Custom expressions

An expression is a set of eye values: `lid`, `bend`, `cut`.

```js
BotAvatar.expressions.sleepy = { lid: 0.35, bend: 0, cut: 0 }
el.expression = 'sleepy'
```

## Design notes

Predictable motion uses keyframe curves, and unpredictable motion, such as following the pointer, uses springs. Switching expressions goes through a blink. The idea comes from [a breakdown of the Grok Bot avatar engine](https://grokbot.yin.wiki/); the code and data here are written from scratch.

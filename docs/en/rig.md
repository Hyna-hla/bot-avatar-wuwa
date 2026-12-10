# Rig reference

A rig holds everything that is specific to one drawing: the head shape, the bumps, the side locks, the eye range and so on. The built-in one is `rigs.rin`, at the top of `packages/core/src/bot-avatar.js`. A pack carries its own fitted rig, and you can edit it (or change the sliders in the Maker) to tune the feel.

Coordinates are texture UV (0 to 1, y pointing down). Depth is in the same unit (1 is the texture width). Angles are in degrees: +yaw looks to the viewer's right, +pitch looks down.

## Head and shape

| Parameter | What it does |
| --- | --- |
| `head` | The skull ellipsoid in UV (`x`, `y`, `rx`, `ry`). A larger `depth` makes the turn look more 3D. `profile` 0.5 is a true ellipsoid and 1 a flatter rim. |
| `bumps` | Extra bumps: the hair bun, the **face plate** (pushes the face and chin forward as a whole, so the jawline turns with it instead of sitting on the skull's rim), and the cheeks. `power` 0.5 gives a round ball and 1 a gentle dome. |
| `outlineFill` | How much of the outline that shrinks when turning is pulled back to the original width. The front-view version sets 0: small angles don't need it, and turning it on makes the face wider and squarer. |
| `zoom` | Scales the whole picture around the center of the frame (default 1). The canvas grows with it, so hair that ends up outside the box is not clipped when turning. Gaze following and the flat fallback image use the scaled position. This is the Head size slider, and the maker sets it automatically to match Rin's face width. |
| `faceWidth` | Face width (default 1). The whole picture is stretched sideways around the head's center: fully within 0.6 × `head.rx` of the center, fading back to no stretch at 1.1 × `head.rx`, so the face gets wider and the hair on both sides moves outward without getting thicker. The skull, the locks and the back shell widen together. Sprite eyes are squashed back so their shape stays (mask-mode eyes widen with the face, and only `rin-side` is still in mask mode). The flat fallback image is not stretched. It is not set automatically; this is the Face width slider. |
| `overflow` | Canvas bleed around the box, so turning never clips. |

## Layers and parallax

| Parameter | What it does |
| --- | --- |
| `hairDepth` | How far the front hair floats from the head. Larger values make the bangs slide more, and too large shows seams. |
| `backDepth` | How far the back hair sinks behind (negative). Larger values make the bun and back hair shift against the front more. |
| `hairRamp` `[v0, v1]` | Optional. Above `v0` (texture v) the front hair lies in the back hair's plane, and it floats out fully by `v1`, so only the lower bangs slide across the face. The maker sets it to 42% / 75% of the face height. Rin does not use it. |
| `hairSide` `[x0, x1]` | Optional prototype, off by default. From `x0` to `x1` (UV distance from the middle), the front hair settles into the back hair's plane toward the head's sides, so the two layers' hair texture does not slide apart where they meet. Try it in the poses page with `&side=0.28,0.36`. |
| `hairFloat` `[blur, lo, hi]` | Optional prototype, off by default. Derives the front hair's depth from a map of where it lies over the face (from the face layer's alpha, blurred by `blur` UV, with a smoothstep range `lo` to `hi`): hair over hair stays in the back hair's plane, and only hair over the face floats. |

## Side locks

`locks` controls the hanging side locks.

| Key | What it does |
| --- | --- |
| `x` | The UV range in the middle. Everything outside it counts as a side lock. |
| `root`, `full` | Texture v range over which a lock goes from stuck to the head to hanging fully. |
| `swing` | How much the locks swing, per radian of lag. |
| `maxSwing` | The maximum swing angle (radians). |
| `straighten` `[from, to, dx]` | In the generated front view the lower ends curl in around the jaw. This pushes that part outward to straighten it, by at most `dx` (0.055). Larger and the tips flare outward. |
| `width` `[scale, from, to]` | Below the bangs (from `from` to `to`, UV y), narrows the locks toward their center line `center` (its UV distance from the middle). 0.72 for Rin. |
| `center` | The UV distance of each lock's center line from the middle. |
| `length` | Stretches the hanging part down (1.12). |
| `rootBlur` | Horizontal smoothing of the depth each column hangs at (0.06). Too small and the locks get squeezed into a thin line when turning. Too large and the outer edge of the locks moves forward, leaving a hole beside the ear. |

The feel of the swing is in `LOCK_SPRING`. The strip of hair outside the ear is left on the back-hair layer during preprocessing, so it does not narrow with the locks (or it would cut across the ear).

## Back-of-head shell

`backShell` controls the shell that closes the back of the head.

| Key | What it does |
| --- | --- |
| `depth` | How deep the back half of the head is. Close to `head.rx`, the silhouette hardly shrinks when turning. |
| `taper` | The texture v range over which it fades shallow toward the chin. |
| `fade` | How far past the head ellipse (measured in ellipse radii) the details on the outline blend into the surrounding hair color, over ±20° of directions. Default 0.2. |
| `flow` | How much the hair slants downward as it goes back, so it reads as hair falling rather than a horizontal band across the back of the head. Default 1.5. |
| `uv` | A fallback, used only if the layer's pixels cannot be read: the fraction by which to sample inward. |

## Light and camera

| Parameter | What it does |
| --- | --- |
| `shade` / `light` | The strength and direction of turn shading. It only adds the change relative to the rest pose, and the brightened part is cut to 30% so looking up does not wash out. |
| `camera` | Perspective camera distance. Smaller means stronger perspective. The default is 4, and Rin uses 3.2. |

## Pose and range

| Parameter | What it does |
| --- | --- |
| `rest` | The pose of the drawing (facing front is 0, 0). |
| `idle` | Where it looks when not following the pointer, `{ yaw, pitch }` in degrees; the default is `{ yaw: 12, pitch: -9 }`. A single avatar can override it with the `idle` attribute (see [API](api.md)). |
| `headYaw` / `headPitch` | How far the head can turn. Looking down is tighter, or the bangs would cover the eyes. |
| `gazeYaw` / `gazePitch` | How far the gaze can point (head plus eyes). |
| `reach` | How far the pointer is (in avatar widths) before it counts as looking over there. |

## Eyes

| Key | What it does |
| --- | --- |
| `eyes.mode` | `sprite` (the eyes are their own layer) or mask mode. |
| `eyes.perDeg` | Eye shift (UV) per degree the head did not turn. |
| `eyes.x`, `eyes.y` | The limits of the shift (UV). The default range is halved from before. |
| `eyes.at` | Sprite mode: `[left eye u, right eye u, eye v]`. |
| `eyes.scale` | Sprite mode: scale around each eye's own center. |
| `eyes.light` | Sprite mode: brightness multiplier of the eye color (above 1 is lighter). For eyes of two colors it can be a pair `[left eye, right eye]` (left and right as on the picture), one per eye. |
| `eyes.tint` | `[r, g, b]` (0 to 255): paint the flat-colored eyes in this color, so every state (open, closed line, ^ ^, angry) follows. It can also be a pair `[left eye, right eye]` (left and right as on the picture), one color per eye; `null` on one side keeps that eye's own color. Not set by default, in which case the detected pupil color (`meta.eyes.color`, already darkened by `light`) is used. |
| `eyes.iris`, `eyes.skin` | Mask mode only: the flat eye color and the face color around the eyes. |

## Springs

The feel of the motion is in `HEAD_SPRING` and `EYE_SPRING` (and `LOCK_SPRING` for the side locks), near the top of `packages/core/src/bot-avatar.js`. Each has `stiffness` and `damping`; a damping below 1 gives a little bounce. The eyes are quick, the head lags behind them, and the locks lag further still.

## The legacy `rin-side` rig

`rigs['rin-side']` with `packages/core/src/rin-texture.js` is the earliest version, based on the original three-quarter view. It is kept for comparison. It can only turn to one side and looks worse than the front-view version.

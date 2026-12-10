# Development

## Repo layout

This is a pnpm workspace.

| Directory | Package | Contents |
| --- | --- | --- |
| `packages/core` | `@bot-avatar/core` | The `<bot-avatar>` custom element (the renderer). `@bot-avatar/core/rin` holds the textures of the built-in Rin. |
| `packages/vue` | `@bot-avatar/vue` | Vue 3 wrapper |
| `packages/react` | `@bot-avatar/react` | React wrapper |
| `packages/maker` | `@bot-avatar/maker` | Layer splitting (layered SVG or two pictures to an avatar pack), the prompts, and storage for saved avatars |
| `apps/playground` | none | The site: Vite + Vue 3 + TS, with the Home, Docs and Maker pages |
| `tools/` | none | Asset preparation scripts and check pages |
| `assets/` | none | Rin's layers and the generated source pictures |

## Scripts

```sh
pnpm install
pnpm dev        # the site at http://127.0.0.1:5173
pnpm build      # static site in apps/playground/dist (hash routing, works under any subpath)
pnpm typecheck
```

The site is made of ES modules, so open it over http (`pnpm dev` or `vite preview`), not by double-clicking a `file://` page. The check pages in `tools/` are plain scripts and can be opened from `file://`.

## Regenerating Rin's assets

1. Use `tools/agy-prompts/1-front-view.md` to have the `image-generator` of agy produce several front views (the reference is the original picture on a green background), and pick one.
2. Use `tools/agy-prompts/2-remove-bangs.md` to have it **remove only the bangs** from that picture (it must line up pixel for pixel).
3. Run `tools/prep_front_layers.py <front.jpg> <no-bangs.jpg> <project-dir>`. It splits the layers, keys out the green, writes `packages/core/src/rin-front-texture.js`, and prints the eye positions and other values. It now also outputs the eyes as a sprite layer, with the eye positions in the face layer filled with skin color. It needs Pillow, NumPy and SciPy.
4. If you changed the pictures, update `rigs.rin` with the printed values.

The two generated pictures used for Rin are in `assets/generated/`.

## Check tools

All of them render with headless Google Chrome on macOS. The `.mjs` scripts need Node 22 or newer (built-in WebSocket).

- `tools/poses.html?y=-18,0,18&p=-12,0,8&s=300` lays out several fixed poses at once (`y` is left and right, `p` is up and down, `s` is the size). It also takes URL overrides for parameters (`lw`, `ll`, `blur`, `straight`, `nolocks`, `noshell`, `side` and so on; see the script in the file). To take a screenshot:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --use-angle=metal --allow-file-access-from-files --virtual-time-budget=3000 --window-size=2000,460 --screenshot=out.png "file://$PWD/tools/poses.html?y=-18,-14,0,14,18&p=0&s=300"
```

- `node tools/drive.mjs <out-dir> "http://127.0.0.1:5173/#/"` simulates the mouse moving over the list and the big avatar, takes a screenshot at each step, and prints any page errors.
- `node tools/film.mjs <out-dir> "http://127.0.0.1:5173/#/"` takes a burst while the pointer sweeps quickly from left to right, with the head and lock angles of every frame (to look at the swing and the bounce back).
- `tools/streak_scan.py <screenshots...>` finds faint thin lines far away from solid pixels (they appear when the locks get squeezed flat). It is noisy, so it is only a rough filter. Confirm by zooming in.
- `tools/maker-test.html?f=front.png&a=nobangs.png&y=-18,0,18&p=-12,0,8&s=220` runs the layer splitter on two pictures and shows a grid of poses plus each layer's texture (add `&r=recolored.png` for the optional picture ③, and `&debug=1` to also show the intermediate masks). It needs http, since the pictures must be same-origin, for example `python3 -m http.server` in the parent folder.
- `node tools/maker-run.mjs "<URL of maker-test.html>" out.png [pack.json]` runs that page headless, takes a screenshot, and prints what was detected and the rig.

## Regression habits

These are the checks run after every change. See [Pitfalls and lessons](pitfalls.md) for how they caught real problems.

- Compare Rin pixel for pixel against `HEAD`.
- A pose grid for about ten characters.
- When the layer splitter changed, compare every layer of about ten characters against `HEAD` pixel for pixel, and look at each one that changed.
- An end-to-end test of the site: run `npm run dev`, upload two pictures, move the sliders, save, reopen, pick a skin color, import, and check the Home page's demo list.
- When the component changed, also run the Vue and React test apps, SSR, and `tsc`.
- When expressions or actions changed, look at every action frame by frame, and again on a 50 px thumbnail.
- Always look at full-size pictures in turned poses, never only at thumbnails.
- Take a backup before changing anything, and show before-and-after comparisons.

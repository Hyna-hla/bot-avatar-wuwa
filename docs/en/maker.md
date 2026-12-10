# Making your own avatar

The site's Maker page turns any character into an avatar pack. You give it two pictures, drawn by an image model from your character, and it splits them into layers in your browser. Nothing is uploaded.

## Steps

1. Run `pnpm dev` and open the Maker page. Copy **prompt ①** and send it, together with a picture of your character, to an AI that can draw or edit images (Gemini works well). It draws a chibi front view: a solid background, flat colors, no outlines. The face is in the same bot style as Rin: the eyes are two solid ellipses in the character's pupil color, with no whites or highlights, no mouth or nose, and blush is optional.
2. In the **same chat**, send **prompt ②**. It asks the model to remove only the front hair (the bangs and the side locks) and leave every other pixel unchanged.
3. Drag the two pictures into the page (or click to choose, or paste), then click **Build avatar**. Dropping pictures in doesn't split anything until you click it. Splitting into layers and fitting the head takes about 2 to 3 seconds. Everything runs in your browser.
4. Optional: if the split bangs have holes or a side lock comes out in pieces, send **prompt ③** in the same chat, attaching the first picture again, put the result in the third box, and click **Build avatar** again. See "The third picture" below.
5. Fine-tune with the sliders (below). If the face and hair were split wrongly, click the true skin color on picture ① to split again.
6. Save the avatar, or export it.

## Why the prompts say what they say

Every requirement in the prompts is something the layer splitter relies on, so don't delete them casually. The full reasoning, measurements and failure cases are in [Pitfalls and lessons](pitfalls.md). In short:

- A pure background (`#00FF00`, or `#FF00FF` if the character has green on them) so the background can be keyed out cleanly.
- Flat colors, no outlines or gradients, and no shadows on the face or under the bangs. The splitter tells face from hair by distance from the skin color, so outlines and gradients become noise.
- A symmetrical front view, two equal eyes, only the head, nothing in front of the face, head filling about 80% of the picture, nothing cropped. The eyes are found as a symmetrical pair, and anything cropped shows up as a straight edge when the head turns.
- No long back hair: the long hair hanging down behind the head is left out, however long it is in the original; only the side locks in front and ponytails hang down. Drawn, it makes the avatar mostly hair, and the face smaller with it.
- Nothing but background under the chin: no back hair, neck or shadow between the hair on the two sides, and the side locks hang down as two separate parts. The back of the skull takes its color from the outline, so a patch of hair under the chin grows into a dark "bowl" when the head looks up.
- A wide, round face with a rounded chin (not a pointed one), and hair drawn in solid locks without thin strands. A thin strand is almost all edge pixels mixed with the background, so it doesn't key out cleanly and turns into a thin line flung out of the bangs layer.
- The eyes are solid ellipses, with sizes given as ratios ("bigger than you usually draw them", about 1/6 of the face width wide and 1/4 tall), because models always draw them small.
- A skin color given as a value, with the exception that medium and dark skin tones are kept, so dark-skinned characters are not washed out. Very light hair (white, silver) gets a slightly deeper light beige skin (`#F2D6C4`): the near-white skin is so close to such hair that the splitter takes the hair for face.
- Prompt ② goes in the same chat so the two pictures line up. It must remove the front hair completely, including the full length of every side lock, and must not touch anything else. The side of the head revealed behind a lock gets the darkest hair shadow color and the face keeps its size: without saying so, the model may stretch the face to the size of the whole head.
- Prompt ② defines a side lock by position: on each side, the hair closest to the face, hanging beside the cheek. So a lock that only borders the face is removed too, a ponytail on one side doesn't keep that side's lock, and the two sides are removed and checked one at a time. The splitter takes only the hair removed in picture ② as locks that swing; a lock that stays won't swing.

## Checklist after you get the pictures

1. Picture ①: front view, solid background, no outlines. The eyes are solid ellipses, there is no mouth, the head is not cropped, there is no shadow under the bangs, there is no hair under the chin, and the character's features (ahoge, hair accessories) are still there. With very light hair (white, silver), the skin is clearly darker than the hair.
2. Picture ②: only the bangs and side locks are gone. Everything else looks exactly the same, and nothing new has appeared on the forehead. The locks on both sides are gone, including ones that only border the face.
3. After splitting, look at the layer thumbnails, then drag the preview to a turned angle and look at the big picture. Looking only at the front view or at thumbnails misses problems.

The quality of an avatar mostly depends on these two pictures. If picture ② changed other things too (different eyes, a different hair outline), the difference shows when the head turns. If you are not happy, ask the model to redraw picture ②. If only one side's lock is still there, a follow-up in the same chat that names that side is usually enough, for example "do the same on the left side as on the right, and keep the ponytail".

## The third picture (optional)

Side locks often have a few strokes in the shadow color drawn on them, and prompt ② asks for that same shadow color where a lock was removed. So at those strokes the two pictures are identical, and the splitter can't tell whether a stroke is drawn on the lock or is the back of the head showing between strands. It first guesses from the shape: shadow the lock closes in around, or a crack narrower than about 20 px between parts of the lock, belongs to the lock. Wider dark areas that open onto the back hair's shadow can't be guessed. They leave holes in the bangs layer, and when a lock swings, a jagged gap shows by the cheek.

Prompt ③ has the model recolor the front hair of the first picture: magenta for the hair, dark purple for the strokes drawn on it, and the original color for back hair seen through gaps. The splitter follows it only next to the locks, below the top of the face: what it recolored belongs to the lock, shadow-colored strokes and hair picture ② kept included, and solid pieces of hair it left in their own color don't, even if picture ② removed them along with the lock. Everything else still follows picture ②, so it doesn't matter if the model changed something else in picture ③ along the way.

- Attach the first picture again when you send it, or the model may edit the second one.
- Don't ask the model to "keep only the front hair and turn the rest into background". We tried, and it kept all the hair, which answers nothing.
- If picture ③'s outline is too different from picture ①'s (the face removed as well, say), or its front hair isn't recolored, it isn't used, and a note says so.
- It can also take hair out of the bangs layer. Picture ② sometimes removes a strand of back hair along with a lock; that strand then counts as lock and swings with it, so the lock comes out longer than drawn. Where picture ③ left it in its own color, it goes back to the back-hair layer (with picture ①'s pixels), and the bangs layer doesn't grow into hair beside the lock that picture ③ left alone. Strokes filled in by shape that picture ③ didn't recolor (it says they're back hair seen through a gap) come out too. Only solid pieces count, not edges a pixel or two wide: the model's recolor doesn't follow picture ①'s edges pixel for pixel.
- Picture ② sometimes removes only part of a lock, keeping its outer part along the face as if it were the head's outline, so the lock breaks in two when it swings. If picture ③ painted that part magenta, it joins the lock, and the back-hair layer gets the hair's shadow tone there instead, which is what picture ② should have drawn, so no copy stays behind when the lock swings. Only beside the face: right above it (the hairline) the two layers hardly separate when turning, and picture ③ isn't followed there.

## Sliders

| Slider | What it does |
| --- | --- |
| Depth (立体感) | How much 3D the head has (the skull, the bun and the back-of-head shell together). Higher values make the turn look rounder. |
| Bangs depth (刘海层次) | How far the front hair floats in front of the face and the back hair sinks behind it. Larger values make the layers slide more, and too much shows seams. |
| Turn range (转头幅度) | How far the head turns left and right; the up/down range follows along. |
| Head size (头大小) | Scales the whole picture around the center of the frame. |
| Face width (脸宽) | Stretches the face sideways. |
| Eye size (眼睛大小) | Resizes the eyes around their own centers. |
| Eye brightness (眼睛亮度) | Makes the eye color lighter or darker. |
| Eye movement (眼睛移动) | How far the eyes may slide inside the face. |
| Side lock width (龙须粗细) | Thickness of the hanging side locks. |
| Side lock length (龙须长度) | Length of the hanging part. |
| Side lock swing (龙须甩动) | How much the locks swing when the head turns. |

More about a few of them:

- **Head size.** The whole picture is scaled so its longer side fills 84% of the frame, so a character with big, wide hair ends up with a small face (Nadeshiko comes out about 8% smaller than Rin). The maker therefore enlarges the picture to match Rin's face width (about 0.523 of the frame width), using the face width measured at the cheeks divided by 0.94. It does nothing if the difference is under 4%, and the range is 0.8 to 1.19. The slider adjusts it from there.
- **Face width.** It is not set automatically and defaults to 100%. The slider stretches the face sideways, which makes it rounder and cuter. The hair on both sides moves outward without getting thicker, and the eyes keep their shape. The Nadeshiko example uses 105%.
- **Eye size.** AI-drawn eyes are often smaller than requested. If the eyes' size, √(width × height), is more than 5% under Rin's ratio (about 0.19 of the face width), they are enlarged to it automatically (up to 1.4×, around their own centers). This happens when rendering and does not change the picture. The slider adjusts it further.
- **Eye brightness.** If the eye color is too light and does not contrast enough with the skin (brightness L\* above min(52, skin L\* - 35)), it is darkened to that value automatically. It is never brightened automatically. Use the slider for the rest. Eyes of two colors are checked and darkened one by one; the slider shows the brighter one and scales both by the same factor.
- **Eye movement.** The default range is half of what it once was, because eyes that move too far run under the side hair at the far left or right. Lower it for a character whose eyes sit close to the side hair.

## Picking the skin color

Splitting starts from a skin color found automatically: the most common color in the area revealed once the front hair is gone. The tolerance is tightened automatically by how close other colors in the picture are to the skin. If the face and hair got mixed up (a white fringe on pale skin, for instance), click the true skin color on picture ① and the avatar is split again.

## Eye color

The default is the detected pupil color, already darkened if it was too light. You can pick a color by hand, which paints the solid eyes in that color everywhere (open, the closed line, ^ ^, angry), with no need to split again. Once a color is picked, the Eye brightness slider has no effect and is hidden. Realistic eyes with whites and highlights are not offered a color picker, because a single color would flatten them.

Eyes of two colors (heterochromia, each eye one solid color) are recognized: the swatch is split in two halves showing each eye's color, and the Left eye and Right eye buttons pick them one at a time (left and right as on the picture). If you pick only one, the other keeps its detected color, and the Eye brightness slider stays for that eye. A character whose eyes share one color can get two as well: click Pick per eye. Back to automatic returns to the detected colors.

## Saving and exporting

- **Save.** The avatar is stored in this browser (IndexedDB), together with your pictures (two, or three if you added the third), the slider values and any hand-picked skin or eye color, so you can reopen it and keep editing. It shows up in the Home page's demo list, where you can click it to put it on the big avatar.
- **Export.** Download the `.json` and use it anywhere. The pack is the whole avatar in one file:

```html
<script src="bot-avatar.js"></script>
<bot-avatar pack="my-avatar.json" track="page" style="width: 200px"></bot-avatar>
```

`pack="…"` fetches the file, so serve the page over http or https. On `file://`, use `BotAvatar.define('mine', pack)` and `rig="mine"` instead. See [Getting started](getting-started.md) for Vue and React.

## Pack format

```json
{
  "format": "bot-avatar-pack",
  "version": 1,
  "name": "…",
  "created": "…",
  "rig": { },
  "layers": { "back": "…", "face": "…", "hair": "…", "eyes": "…", "flat": "…" },
  "meta": { }
}
```

- `layers` are WebP data URLs: back hair, face, front hair, eyes, and the original flat picture. Only `face` is required.
- `rig` holds the automatically fitted parameters, with the meanings given in [Rig reference](rig.md).
- `meta` records the detected skin color, the dark hair color, the alignment result, the size and color of the eyes (`eyes`; for eyes of two colors `color`, `L` and `light` are pairs `[left eye, right eye]`), and notes for the user.

## How the maker splits layers

The code is in `packages/maker/src/avatar-maker.js`.

- **Background and alignment.** Each picture first has its solid background removed (a transparent PNG is accepted too). The second picture (and the third) is then aligned to the first with a scale and a shift.
- **Skin color.** It is the most common color in the area revealed once the front hair is gone. The tolerance tightens automatically by how close the picture's other colors come to the skin.
- **Face, ears, eyes.** The face is the skin-colored region chosen by voting in the revealed area, with holes filled. An ear is a small, compact, clean-colored skin patch right next to the face. The eyes are a left-right symmetrical pair of non-skin blobs inside the face.
- **Front hair.** It is made of the pixels that are hair in the first picture and skin (or changed) in the second, grown by one more ring into the surrounding hair so no edge shows when it slides. The strip of hair outside the ears stays on the back-hair layer. Shadow strokes on a lock that match the back hair's color are filled back in by shape, and by the third picture when there is one (see above).
- **Back hair.** Outside the front hair, it is the first picture as is, which guarantees a match with the original at rest. Under the front hair it is the second picture. Where the face is, it is painted in the dark hair color, fading into the shadowed skin color toward the chin, so looking up shows the underside of the chin and not hair.
- **Eyes.** They are their own layer (sprite mode), and the face layer has them painted out with the surrounding skin color. The automatic eye enlargement and darkening are described above.
- **Head size.** Described above, scaled to match Rin's face width.
- **Head shape.** A robust ellipse fit from the face center outward gives the skull. The face plate, cheeks, hair buns and twin tails as bumps, the range of the side locks and the eye movement range are all computed from the positions of the face and eyes.

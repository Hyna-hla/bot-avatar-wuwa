// The prompts the maker page hands out. Step 1 goes to an image model together with a
// picture of the character; step 2 is sent in the same chat afterwards (step 3, optional, too). The layer splitter
// (avatar-maker.js) relies on what they ask for: flat colors, a solid background, a
// symmetric front view, and a second image that differs ONLY by the missing front hair.
// The face is kept "bot" minimal like Rin's: two solid oval eyes, no mouth.
(() => {
  const FRONT_BASE = `Create a minimal flat-colored super-deformed (SD) chibi "bot" head icon of the character in the attached image, facing straight forward.
Use the attached image ONLY as a design reference for colors, hairstyle motif, and accessories — do NOT trace its original anime face proportions, pointed chin, or fine hair strands. Rebuild the head from scratch as a cute, squat, round mascot sticker.

Silhouette & Framing
- Head only, centered and left/right symmetric, filling about 70–75% of the canvas so the whole head, ahoge, accessories, and hair tips have generous empty margin (at least 10%) on all four sides. No neck, shoulders, body, hands, glasses, or masks.
- Compact chibi hair: keep side locks, curls, and tails short (ending at most slightly below chin level). Omit long back hair falling behind the head or shoulders.
- Open empty space below the chin: the smooth rounded bottom of the chin borders the background directly, with left and right side locks hanging separately beside the cheeks (no hair wrapping beneath the chin).

Face & Eyes (minimal mascot-icon style)
- Face shape: a squat, wide, chubby round bun (slightly wider than tall, like a squishy mochi or circle) with plump cheeks and a completely smooth, round, shallow bottom curve — absolutely NO pointed chin and NO V-shape.
- Eyes: two perfectly upright, straight, symmetric vertical capsule/pill shapes (plump upright ovals, about 1/6 of the face width wide and 1/4 tall), identical in size and vertical alignment, placed cleanly in the lower half of the face below the bangs (not tilted, not slanted).
- STRICT flat single-color eyes: fill each entire oval with ONE uniform hex color from top to bottom. No darker upper half, no lighter lower half, no two-tone split, no eye shadow, no gradient, no white sclera, no pupil, no iris rings, no highlight dots, no lashes, no eyelids, and no eyebrows.
- Eye color: match the character's own eye hue in a clear medium-dark tone clearly darker than the skin (keep heterochromia if the character's two eyes differ in color).
- No mouth and no nose. Optional: two small soft flat pale-pink horizontal oval blushes just below and outside the eyes.
- Skin: one completely flat uniform skin color across the entire face (no shading, no shadow cast by the bangs). For fair skin use warm ivory (#FBF2E6) — except if the hair is white, silver, gray, or a very pale pastel (such as pale mint, pale yellow, or pale pink), use a slightly deeper warm peach-beige (#F0D3BF) so the light bangs clearly contrast against the forehead. Keep medium or dark skin tones natural.

Style & Chunky Hair Shapes
- Clean vector-like flat cel sticker art (like a minimalist enamel pin or flat chibi badge): bold simplified shapes, crisp edges, no outlines or line art, no gradients, no texture, no glow.
- Aggressively simplify the hair into thick, chunky, bold blocks: merge fine, wispy, or sheer bangs into ONLY 3 to 5 wide, solid, chunky locks, and draw each side as 1–2 thick solid curved locks with clean bold tips. Do NOT copy wispy strands, fine comb-like fringe teeth, thin split ends, or stray flyaway hairs curving off into the background.
- Hair shading: flat base hair color plus one clear flat darker cel-shadow tone on inner/underside locks for clean depth.`;

  window.AVATAR_PROMPTS = {
    front: `${FRONT_BASE}
- Background: one solid, flat, pure green #00FF00 everywhere (or pure magenta #FF00FF if the character has green hair, eyes, or accessories), with no shadow, gradient, checkerboard, border, or text.
- Square 1:1, at least 1024×1024 pixels.`,

  noFrontHair: `Edit the image you just made with exactly ONE change: remove the front hair.

Remove (this is the front hair)
- The bangs/fringe and every strand that lies in front of the face, forehead or cheeks.
- The side locks on BOTH sides of the face. On each side, the side lock is the hair closest to the face: it hangs down right beside the cheek, from the temple to its tip. It counts as a side lock whether it covers the edge of the face or only borders it, and however far below the chin it hangs. Every lock, curl, ringlet or drill curl beside the cheeks, ears or jaw is a side lock. Remove each one along its WHOLE length, down to its tip.
- Do the left side and the right side one at a time, and check both before you finish: in the result, no hair hangs beside either cheek. A ponytail, twin tail, braid or bun on one side does not protect that side's lock: remove the lock between it and the face, and keep the ponytail itself.
- Remove that hair completely: no faint, see-through or ghost traces of the strands, their outlines or their tips may remain.

Keep exactly as it is (this is not front hair)
- The hair on top of the head and the outline of the head above the eyes.
- Ponytails, twin tails, braids and buns, with their hair ties.
- Back hair that hangs further out, behind the side locks.
- The darker shadow-toned hair that shows under or behind the chin, between the two sides: it is the back of the head, not a lock. Same shape, same color.

Fill in where the hair was
- On the face: plain flat skin in the same skin color. The face keeps the size and shape it has in the first image: it does NOT get wider, taller or bigger, and the chin stays exactly where it is. Its sides continue the curve of the visible cheeks and jaw up to the temples, so the face ends up only a little wider than the skin you can see between the side locks in the first image. Fill the full forehead up to the hairline and make both blushes fully visible. Do not add anything to the uncovered forehead: no eyebrows, no lines, no new facial features.
- Between the face and the outer edge of each removed side lock, from the temple down to the jaw: the darkest hair shadow color. That is the side of the head behind the lock, covered with hair: it is never skin, even where the first image shows no other hair behind the lock.
- Below the jaw and outside the head: the solid background.

Everything else stays pixel-identical
- Same canvas size, same position and scale of the head, same ears, same eyes, same blush, same accessories, same colors, same flat style, same background. The outline of the hair stays the same except where side locks were removed. Do not redraw, recenter, zoom, crop or restyle anything.`,

  // Optional, also in the same chat, with picture ① attached again. The splitter can't tell a
  // dark stroke on a lock from the dark back hair showing between strands (② fills the removed
  // lock with that same tone); in this picture the model marks which is which. It also shows
  // back hair that ② took away along with a lock, and lock hair ② left. It only has to recolor:
  // asking it to keep the front hair alone on the background made it keep all the hair.
  recolor: `Make one more picture from the FIRST image you drew (the one WITH the bangs, attached again here), with exactly ONE change: recolor the front hair, which is the hair you removed in the second picture.

Recolor
- The bangs and the side locks you removed in the second picture, every pixel of them: their main hair color becomes pure magenta #FF00FF, and the darker shadow strokes and stripes drawn ON these strands become dark purple #800080. (If the background is magenta, use pure yellow #FFFF00 and dark olive #808000 instead.)
- A dark area seen THROUGH a gap between strands (the back hair or the back of the head behind a lock) is not part of the lock: leave it in its original color.

Keep exactly as it is
- Everything else: the face, eyes, blush, ears, the hair on top of the head, the back hair, curls hanging further out, accessories and the background. Same colors, same pixels.
- Same canvas size, same position and scale. Do not move, redraw, smooth or reshape any strand: only the colors change.`,

  // Pure AI per-layer prompts (New Maker / scheme B): after generating ① (front) and ② (noFrontHair),
  // ask the image model for the back hair, face and front hair layers directly. Eyes are extracted
  // from ① and vector-drawn sharply by code, so no separate eye picture is needed.
  layers: {
    back: `Edit the bangs-free image you just generated above (the version without bangs and side locks) with exactly ONE change: take away the face and the ears, so that only the hair remains, as one solid shape.

Take away
- The face with its eyes and blush, and the human ears on the sides of the face.

Fill in
- Where the main face oval was (ONLY the smooth oval of the face, without any ear-shaped bulges on the sides): fill with the darkest hair shadow color, one flat color. Its left and right sides curve smoothly along the cheeks, and its lower edge follows the curve of the chin, where the chin was. The head becomes one solid shape of hair, with no skin and no holes.
- Where the ears were: erase the ears and continue the surrounding side/back hair straight across where each ear used to be, matching the exact color and shading of the hair strand directly next to the ear (not the dark face-cavity color). There must be NO ear-shaped dark cutout or notch in the hair. If part of an ear extended outside the hair into the background, fill that outer part with the solid background color.

Keep exactly as it is
- All the hair and everything worn in it: the hair on top of the head and the outline of the head, the hair at the sides, the back hair, ponytails, twin tails, braids, buns, hats, ribbons, clips, flowers, earrings, animal ears and halos. Same shapes, same colors. Do not add any hair.

Same canvas size, same position and scale, same flat style, same solid background color as that image. Do not redraw, recenter, zoom or crop anything.`,

    face: `Go back to the bangs-free image from earlier in this conversation (the version without bangs and side locks, where the face and blush are still visible). Edit that bangs-free image with exactly ONE change: paint everything that is not the face's skin with the solid background color.

Paint with the background color
- All the hair: the hair on top of the head, the hair around and behind the head, side hair, ponytails, braids, buns, curls, and everything worn on the head or in the hair (hats, ribbons, clips, flowers, animal ears, halos).
- Everything else that isn't the face.

Paint with the plain flat skin color
- The two eyes, so the face is blank where they were. Keep the blush as it is.
- Any faint traces of hair left on the face: the face is one clean flat skin color.

The face keeps exactly its shape, size and position in that image, including the forehead up to the hairline. It is NOT a bald head: do not add skin where the hair is, do not draw a scalp or the top of the skull, and do not draw ears that the hair hides.

Colors: do not change any color. The skin keeps exactly its color in that image (not lighter, darker, warmer or more orange), the blush keeps its color, and the background is the same solid color as in that image, edge to edge.

Same canvas size, same position and scale, same flat style (no outlines, no shading). Do not redraw, recenter, zoom or crop anything.`,

    hair: `Compare the first two images you generated earlier in this conversation: image 1 is the original front-facing character WITH her front hair (bangs and side locks), and image 2 is the bangs-free version with the front hair removed.

Make a new version of image 1 in which ONLY the hair that is missing in image 2 remains, exactly as image 1 draws it: the bangs and the side locks, same strands, shapes, colors, shading strokes and position.

Compare the two images strand by strand:
- A strand that image 2 still shows is NOT front hair: paint it with the solid background color. That includes the hair on top of the head, the outer side hair, the back hair, ponytails, twin tails, braids, buns and curls, and the accessories on them.
- Only the strands that disappeared in image 2 stay. Clips or small accessories pinned on those strands stay with them.
- The face, the eyes, the blush and the ears also become the background color.

The result is only a few pieces of hair on the background: the bangs, cut off at the top where they meet the hair on top of the head, and the side locks. Do not redraw, move, extend or reshape any strand.

Same canvas size, same position and scale, same solid background color as image 1. Do not redraw, recenter, zoom or crop anything.`,
  },

    // Native layered SVG prompts (Google Flow / Google AI Studio SVG Editor): step 1 uses a clean
    // neutral backdrop with no green-screen color cast; step 2 splits it into aligned RGBA layers.
    svg: {
      front: `${FRONT_BASE}
- Background: one uniform flat medium neutral gray (#888888) everywhere (or muted dark slate #2E323B if the character has gray hair), with no color cast, shadows, gradients, checkerboard, border, or text.
- Square 1:1, at least 1024×1024 pixels.`,

      split: `Split this flat-colored front-facing chibi bot avatar into aligned transparent RGBA layers (from bottom to top), removing the solid background completely and keeping the exact same canvas size, style, shapes, and colors without redrawing or reshaping:

1. "Back hair": ONLY the back hair and head hair silhouette behind the face as one solid shape. Remove the face, blush, eyes, bangs, hanging front side locks, and front headwear/accessories. Fill the smooth oval area behind the face with one flat darkest hair-shadow color (no skin, no holes).
2. "Face": ONLY the complete clean round flat-colored face and cheek blush. Inpaint the forehead smoothly with flat skin color behind the removed bangs (up to the natural hairline, NOT a bald scalp), and inpaint clean flat skin color where the two eyes were. No hair or accessories on this layer.
3. "Eyes": ONLY the two solid eyes in their exact original position, shape, and color on a transparent background.
4. "Front hair": ONLY the front bangs covering the forehead and the hanging front side locks framing the cheeks, in their exact original strand shapes, colors, and position on a transparent background (no crowns, chains, or headwear mixed in).
5. Headwear & accessories (if any — floral crowns, hats, ribbons, chains, ornaments, hairpins, halos): separate them cleanly onto their own transparent layer(s) above "Front hair" (or behind "Back hair" for halos and back ribbons), and cleanly inpaint the hair behind them on "Back hair" / "Front hair".`,
    },

    // Wuthering Waves 6-layer 1024×1024 neutral-backdrop desktop-pet prompts (strictly no green screen).
    wuwa: {
      front: `${FRONT_BASE}
- Wuthering Waves Resonator Fidelity: preserve the character's signature hair gradients (e.g. white→pink→purple, lavender→rose, ice-blue→white), dual-tone highlight streaks (e.g. white streak on black bangs), ahoge/intake bangs, resonance horns, translucent butterfly or lace veils, floral ornaments, sci-fi energy halos, or traditional kanzashi hairpins.
- Strict Chin Gap: leave clean empty background directly beneath the rounded chin curve (no hair wrapping under the chin) while keeping left and right side locks/curls hanging separately beside the cheeks.
- Background: one uniform flat medium neutral gray (#888888) everywhere, OR deep dark slate (#2B303A) if the character has white, silver, ice-blue, or pale translucent veils/hair — strictly NO #00FF00 green screen, NO gradients, NO shadows, NO border, and NO text.
- Exact square 1:1 canvas at 1024×1024 pixels.`,

      split: `Split this 1024×1024 Wuthering Waves chibi desktop-pet avatar into up to 6 aligned transparent RGBA layers (from bottom to top), removing the #888888 / #2B303A neutral background completely with zero gray fringe and keeping the exact 1024×1024 canvas size, scale, and pixel alignment:

1. "backExtra" (optional): ONLY detached or protruding rear floating elements behind the head — sci-fi energy halos, long protruding kanzashi hairpins, or rear floating ribbons/wings. Do NOT include the main skull hair here.
2. "back": ONLY the main back hair and head hair silhouette (including attached ponytails or buns), with face, ears, bangs, hanging side locks, "backExtra", and "frontExtra" removed. Fill the smooth face-oval cavity behind the face with one flat darkest hair-shadow color, leaving the space directly below the chin completely empty/transparent.
3. "face": ONLY the chubby round flat-colored mochi face (plus visible human ears and cheek blushes). Smoothly inpaint flat skin color on the forehead behind the removed bangs up to the natural hairline, and paint out the two eyes with flat skin color.
4. "eyes": ONLY the two upright symmetric capsule/oval eyes in their exact original position, shape, and flat base iris hue on a transparent background (dynamic gradient and catchlights are rendered by the wuwa WebGL eye shader).
5. "hair": ONLY the front bangs (preserving all multi-tone gradients and highlight streaks) and hanging front side locks/curls framing the cheeks on a transparent background, with no headwear, horns, or veils mixed in.
6. "frontExtra" (optional): ONLY foreground headwear, resonance horns, headbands, hairclips, floral ornaments (e.g. white lily), or semi-transparent veils (preserving true translucent alpha 0.40–0.86 for sheer butterfly or lace veils) on a transparent background above "hair".`,

      chibiMouthless: [
        'Create a 1024x1024 flat-shaded 2D chibi floating-head mascot avatar inspired by Grok-bot mouthless mochi style for the Wuthering Waves character shown in the reference.',
        'STRICT ART RULES:',
        '1. MOUTHLESS MOCHI FACE: Rounded soft porcelain-cream chibi face with two soft pink oval cheek blushes and ZERO mouth, ZERO nose line, ZERO chin shadow.',
        '2. BEAN EYES: Two clean vertical oval solid-color eyes matching the character iris hue, with thin floating eyebrows.',
        '3. OVERSIZED SIGNATURE HEADGEAR: Emphasize iconic Wuthering Waves hair accessories, starry veil, glowing butterfly wing, or crown with clean closed lineart.',
        '4. SOLID NEUTRAL BACKGROUND: Place on uniform flat neutral gray #888888 background, centered, no shoulders/neck/body, crisp alpha-ready silhouette.',
      ].join('\n'),
    },
  };
})();

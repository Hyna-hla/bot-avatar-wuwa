"""Split the generated front view into 2.5D layers.

Inputs : F = front view (with bangs), A = same image with front hair removed (agy edit)
         both 1024 JPEG on #00FF00.
Outputs (into <project>/assets and <project>/src):
  rin_front_back.png   back layer: whole head silhouette (hair, bun); the face area is
                       painted with the dark hair tone, only its rim shows when layers slide
  rin_front_face.png   face layer: skin, ears, blush (no hair); the eyes painted out with skin
  rin_front_hair.png   front hair layer: bangs + locks in front of the face
  rin_front_head.png   back + face merged (single-layer variant, kept for comparison)
  rin_front_eyes.png   the eyes alone (sprite: their color, alpha = coverage)
  rin_front.png        flat composite (no-WebGL fallback / reference)
  src/rin-front-texture.js  data URLs of the above (file:// friendly)
Prints the measured geometry used by the rig.
"""
import base64
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

f_path, a_path, out_dir = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
OUT = 1024
SCALE = 0.84  # content scale inside the texture, leaves room for turning

def load(p):
    im = Image.open(p).convert("RGB").filter(ImageFilter.MedianFilter(3))  # tame JPEG ringing
    return np.array(im).astype(np.float32)

F, A = load(f_path), load(a_path)
H, W = F.shape[:2]

def key(rgb):
    """Green-screen key → (straight color, alpha)."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    k = g - np.maximum(r, b)  # background ≈ 190..245 (JPEG), hair ≈ -40, skin ≈ -10
    alpha = np.clip((185 - k) / 155, 0, 1)  # k ≤ 30 → fully opaque
    alpha[alpha < 0.04] = 0
    alpha[:4], alpha[-4:], alpha[:, :4], alpha[:, -4:] = 0, 0, 0, 0  # JPEG border junk
    G = np.array([0, 255, 0], np.float32)
    a3 = np.maximum(alpha[..., None], 1e-3)
    col = np.clip((rgb - (1 - a3) * G) / a3, 0, 255)
    # despill: green can't exceed the brighter of red/blue by much in this palette
    col[..., 1] = np.minimum(col[..., 1], np.maximum(col[..., 0], col[..., 2]) + 12)
    # Decontaminate the outline: the last few pixels before the green still carry spill
    # (teal) or get over-corrected (purple). Take the color of the nearest pixel that is
    # well inside instead — it's flat-colored art. This matters once layers slide: the old
    # outline then lies on top of other hair and would show as a seam.
    # Only borrow from the same material: a thin strip of hair next to skin (beside the ear,
    # a lock tip by the chin) would otherwise turn skin-colored and stick out as a white tab.
    deep = ndimage.binary_erosion(alpha >= 0.99, iterations=6)
    band = (alpha > 0) & ~deep & ndimage.binary_dilation(alpha < 0.99, iterations=7)
    t = np.clip((col[..., 2] - col[..., 0] + 10) / 58, 0, 1)  # same as hairness() below
    hairy = t > 0.5
    for cls, clean in ((hairy, t > 0.95), (~hairy, t < 0.05)):
        src = deep & clean  # pure colors only, not blends (e.g. the ear's light rim + hair)
        _, (iy, ix) = ndimage.distance_transform_edt(~src, return_indices=True)
        m = band & cls
        col[m] = col[iy[m], ix[m]]
    return col, alpha

Fc, Fa = key(F)
Ac, Aa = key(A)

def hairness(c):
    """0 = skin, 1 = hair (either shade); AA blends land in between."""
    # skin and the purple eyes both sit at b−r ≈ −22; leave ~12 of headroom so JPEG noise
    # around the eyes doesn't read as a trace of hair (it made faint rings).
    return np.clip((c[..., 2] - c[..., 0] + 10) / 58, 0, 1)  # both hair shades → 1

def is_hair(c):
    return hairness(c) > 0.6

# --- front hair: hair in F where A shows something different (skin / back hair / nothing)
diff = np.abs(Fc - Ac).max(-1)
diff = np.where(Aa < 0.5, 255, diff)
front = is_hair(Fc) & (Fa > 0.5) & (diff > 28)
front = ndimage.binary_opening(front, iterations=2)
front = ndimage.binary_closing(front, iterations=3)
lab, n = ndimage.label(front)
sizes = ndimage.sum(front, lab, range(1, n + 1))
front = np.isin(lab, 1 + np.where(sizes > 1500)[0])  # drop JPEG speckles
# Grow into the surrounding hair (identical in F and A, so invisible at rest) so that when
# the layer slides it never uncovers the skin edge of the head layer underneath.
SKIN0 = np.array([252, 242, 230], np.float32)
grown = ndimage.binary_dilation(front, iterations=30) & (Fa > 0.3) & (hairness(Fc) > 0.02)
lab, n = ndimage.label(grown)
grown = np.isin(lab, np.unique(lab[front]))  # only growth connected to real front hair
feather = np.clip(ndimage.gaussian_filter(grown.astype(np.float32), 2.0) * 2 - 0.5, 0, 1)
t = hairness(Fc)
front_alpha = np.where(grown, t, 0) * feather * Fa
# The thin strip of side hair *outside* each ear is head silhouette, not lock: A has it too
# (back layer). Grown into the front layer it would get narrowed / swung with the locks and
# slide across the ear as thin lines. Cut the front layer from the middle of each ear outward.
skin = ((1 - hairness(Ac)) * Aa) > 0.5
lab_s, n_s = ndimage.label(skin)
comp = ndimage.find_objects(lab_s)
sizes_s = ndimage.sum(skin, lab_s, range(1, n_s + 1))
main = int(np.argmax(sizes_s))  # the face
fx0, fx1 = comp[main][1].start, comp[main][1].stop
cut = np.zeros_like(front_alpha)
for i, (ys_, xs_) in enumerate(comp):
    cx_ = (xs_.start + xs_.stop) / 2
    if i == main or not (300 < sizes_s[i] < 20000) or fx0 + 0.15 * (fx1 - fx0) < cx_ < fx1 - 0.15 * (fx1 - fx0):
        continue  # only ear-sized skin blobs at the sides of the face
    print("ear at x %d-%d y %d-%d" % (xs_.start, xs_.stop, ys_.start, ys_.stop))
    rows = slice(max(0, ys_.start - 6), ys_.stop + 6)
    if cx_ < (fx0 + fx1) / 2:
        cut[rows, : int(cx_)] = 1
    else:
        cut[rows, int(cx_) :] = 1
    # Above the ear the cut tapers away diagonally instead of ending in a flat edge, so the
    # dark lock strip beside the temple fades into the head silhouette (back layer) rather
    # than stopping with a visible horizontal step.
    TAPER, SLOPE = 110, 0.7
    for k in range(1, TAPER + 1):
        y = rows.start - k
        if y < 0:
            break
        dx = int(k * SLOPE)
        if cx_ < (fx0 + fx1) / 2:
            cut[y, : max(0, int(cx_) - dx)] = 1
        else:
            cut[y, int(cx_) + dx :] = 1
front_alpha *= 1 - ndimage.gaussian_filter(cut, 2.0)
# drop the near-invisible film (JPEG noise reading as a trace of hair): it never shows at
# rest, but once the locks are reshaped/slid it can trail behind as a faint line
front_alpha[front_alpha < 0.08] = 0
# unmix hair/skin edge pixels: P = t·hair + (1−t)·skin  →  hair = (P − (1−t)·skin) / t
tt = np.maximum(t[..., None], 0.05)
front_col = np.clip((Fc - (1 - tt) * SKIN0) / tt, 0, 255)

# --- eyes (from A; F's eyes are the same pixels) and the face region they may move in
SKIN = np.median(Ac[(Aa > 0.99) & (Ac[..., 0] > 240) & (Ac[..., 1] > 225) & (Ac[..., 2] > 200)], axis=0)
r, g, b = Ac[..., 0], Ac[..., 1], Ac[..., 2]
eye_core = (Aa > 0.9) & (r > 100) & (r < 175) & (g < 115) & (b > 85) & (b < 150)
lab, n = ndimage.label(eye_core)
sizes = ndimage.sum(eye_core, lab, range(1, n + 1))
eyes2 = np.isin(lab, 1 + np.argsort(sizes)[::-1][:2])
IRIS = np.median(Ac[eyes2], axis=0)
d = IRIS - SKIN
cov = np.clip(((Ac - SKIN) @ d) / (d @ d), 0, 1) * ndimage.binary_dilation(eyes2, iterations=6)
face = np.clip((Ac[..., 0] - Ac[..., 2] + 45) / 55, 0, 1) * Aa
# The eyes are their own layer (sprite: moved, resized and reshaped by the renderer), so the
# face layer gets them painted out with skin — grown by a few px, so their faint antialiased
# rim doesn't stay behind as a ghost outline when they move (they sit on plain skin).
erase = ndimage.gaussian_filter(ndimage.binary_dilation(cov > 0.02, iterations=3).astype(np.float32), 1.0)
erase = np.maximum(np.clip(cov * 3, 0, 1), np.clip(erase * 1.5, 0, 1))

# --- split A into back hair (+ bun) and the face (skin, ears, eyes, blush)
tA = hairness(Ac)
hair_px = (tA > 0.95) & (Aa > 0.99)
lum = Ac[hair_px].sum(-1)
DARK = np.median(Ac[hair_px][lum < np.percentile(lum, 15)], axis=0)  # hair shadow tone
# back: the whole head silhouette; where the face was, paint the dark hair behind it
# (only its edges ever show, when the face slides over it).  P = t·hair + (1−t)·skin.
back_col = np.clip(Ac + (1 - tA)[..., None] * (DARK - SKIN), 0, 255)
# inside the face it's plain shadow (no ghost of the eyes / blush, which aren't skin-colored)
back_col = np.where((tA < 0.05)[..., None], DARK, back_col)
back_alpha = Aa
# The skin→hair AA fringe of A leaves a 1–2px light sliver inside the dark shadow, right where
# the face meets the hair.  Hidden at rest, but once the front hair slides it shows as a thin
# bright line (“not on one layer”).  Fill slivers lying between two dark areas.
_dark = (np.abs(back_col - DARK).max(-1) < 14) & (Aa > 0.5)
_fill = ndimage.binary_closing(_dark, iterations=2) & ~_dark & (Aa > 0.5)
back_col = np.where(_fill[..., None], DARK, back_col)
print("back sliver px", int(_fill.sum()))
# face: everything that isn't hair; unmix the hair/skin edge against the dark hair tone
face_alpha = (1 - tA) * Aa
face_alpha[face_alpha < 0.04] = 0
# Some keyed pixels on the hair's outer outline come out skin-ish (unmixing noise at tiny alpha)
# and would land in the face layer as faint specks there. At rest they sit on the hair's own
# antialiased edge, but the face doesn't move with the back hair: on turning they show as a
# light dotted line along the seam with the back-of-skull shell. Keep only the face's own.
face_alpha[~ndimage.binary_dilation(face_alpha >= 0.5, iterations=4)] = 0
tf = np.minimum(tA, 0.95)[..., None]
face_col = np.clip((Ac - tf * DARK) / (1 - tf), 0, 255)
face_col = face_col * (1 - erase[..., None]) + SKIN * erase[..., None]

# --- place content into a POT square with margin
ys, xs = np.where(np.maximum(Fa, Aa) > 0.5)
cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
side = max(xs.max() - xs.min(), ys.max() - ys.min()) / SCALE
x0, y0 = cx - side / 2, cy - side / 2

def place(arr, mode):
    im = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode)
    return im.transform((OUT, OUT), Image.AFFINE, (side / OUT, 0, x0, 0, side / OUT, y0), Image.BICUBIC)

def rgba(col, alpha):
    a = alpha[..., None]
    pm = place(np.dstack([col * a, alpha * 255]), "RGBA")  # premultiplied while resampling
    p = np.array(pm).astype(np.float32)
    aa = np.maximum(p[..., 3:4] / 255, 1e-3)
    p[..., :3] = np.where(p[..., 3:4] > 0, np.clip(p[..., :3] / aa, 0, 255), 0)
    return Image.fromarray(p.astype(np.uint8), "RGBA")

head = rgba(Ac, Aa)
backl = rgba(back_col, back_alpha)
facel = rgba(face_col, face_alpha)
hair = rgba(front_col, front_alpha)
flat = rgba(Fc, Fa)

# The last pixels before the background have so little alpha that their color is noise from
# the premultiplied bicubic resampling (mostly black), and the antialiased ones a little
# further in are a shade darker than the hair inside. On a dark page that's invisible, but
# the back-of-skull shell is drawn behind the outline when the head turns, and there they
# show as a dark line along the seam. On the outer outline, every pixel that isn't fully
# opaque takes the color of the nearest one that is (same layer); the face's inner edges
# stay (they're unmixed against the dark hair behind them on purpose).
# The front hair also gets it on all its other edges, for its weak pixels: where it lies over
# skin they were unmixed (P − (1−t)·skin) / t with a small t, and wherever the drawn edge
# isn't exactly hair + SKIN0 (the ear's light rim) that shoots off to white or near black.
# Over the skin at rest they look right; once the hair slides (past the ear, onto back hair)
# they're a bright line.
def bleed(img, region, solid_from):
    p = np.array(img).astype(np.float32)
    solid = p[..., 3] >= solid_from
    band = (p[..., 3] > 0) & ~solid & region
    _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    p[band, :3] = p[iy[band], ix[band], :3]
    return Image.fromarray(p.astype(np.uint8), "RGBA")

outside = np.max([np.array(l)[..., 3] for l in (backl, facel, hair)], axis=0) < 2
rim = ndimage.binary_dilation(outside, iterations=3)
backl, facel, hair = (bleed(l, rim, 250) for l in (backl, facel, hair))
hair = bleed(hair, ~rim, 128)
# the eyes: their flat color over their coverage (a drawn pixel is cov·IRIS + (1 − cov)·SKIN)
eyes = rgba(np.broadcast_to(IRIS, Ac.shape).copy(), cov)

assets = out_dir / "assets"
assets.mkdir(parents=True, exist_ok=True)
head.save(assets / "rin_front_head.png", optimize=True)
backl.save(assets / "rin_front_back.png", optimize=True)
facel.save(assets / "rin_front_face.png", optimize=True)
hair.save(assets / "rin_front_hair.png", optimize=True)
eyes.save(assets / "rin_front_eyes.png", optimize=True)
flat.save(assets / "rin_front.png", optimize=True)

def url(img, **kw):
    buf = io.BytesIO()
    img.save(buf, "WEBP", **kw)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()

(out_dir / "src" / "rin-front-texture.js").write_text(
    "// Generated by tools/prep_front_layers.py — data URLs so it also works via file://\n"
    "window.RIN_FRONT = {\n"
    f'  back: "{url(backl, quality=92, alpha_quality=100, method=6)}",\n'
    f'  face: "{url(facel, quality=92, alpha_quality=100, method=6)}",\n'
    f'  hair: "{url(hair, quality=92, alpha_quality=100, method=6)}",\n'
    f'  eyes: "{url(eyes, lossless=True, method=6)}",\n'
    f'  head: "{url(head, quality=92, alpha_quality=100, method=6)}",\n'
    f'  flat: "{url(flat, quality=90, alpha_quality=100, method=6)}",\n'
    "};\n"
)
print("DARK", DARK.round())

# --- geometry in texture UV, for the rig
to_uv = lambda x, y: ((x - x0) / side, (y - y0) / side)
print("SKIN", SKIN.round(), "IRIS", IRIS.round())
for i in np.argsort(sizes)[::-1][:2]:
    m = lab == i + 1
    yy, xx = np.where(m)
    print("eye uv center %.4f %.4f  w %.4f h %.4f" % (*to_uv(xx.mean(), yy.mean()), (xx.max() - xx.min()) / side, (yy.max() - yy.min()) / side))
fy, fx = np.where(face > 0.5)
print("face uv x %.4f-%.4f y %.4f-%.4f" % (*[(v - x0) / side for v in (fx.min(), fx.max())], *[(v - y0) / side for v in (fy.min(), fy.max())]))
hy, hx = np.where(Aa > 0.5)
print("head(A) uv x %.4f-%.4f y %.4f-%.4f" % ((hx.min() - x0) / side, (hx.max() - x0) / side, (hy.min() - y0) / side, (hy.max() - y0) / side))
print("front hair px", int(front.sum()))

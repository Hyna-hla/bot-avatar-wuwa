// Types for @bot-avatar/maker.
import type { AvatarEyeStyle, AvatarPack, AvatarRig } from '@bot-avatar/core';

export type WuwaPresetName = 'veil-drape' | 'short-no-locks' | 'spiral-locks' | 'tall-ponytail' | 'tall-bun';

export interface PlanarImage {
  w: number;
  h: number;
  /** Straight red channel (0..255). */
  r: Float32Array;
  /** Straight green channel (0..255). */
  g: Float32Array;
  /** Straight blue channel (0..255). */
  b: Float32Array;
  /** Alpha channel (0..1). */
  a: Float32Array;
  bg?: number[] | null;
}

export interface EdtBleedOptions {
  solidAlpha?: number;
  rimPx?: number;
  preserveTranslucentInterior?: boolean;
}

export interface MultiToneGrowOptions {
  reachPx?: number;
  seedDeMax?: number;
  bgDeMax?: number;
}

export interface WuwaPresetContext {
  extraExtent?: number;
  frontExtraMode?: 'veil' | 'crown';
  frontExtraOpacity?: number;
  eyeStyle?: AvatarEyeStyle;
}

export interface MakerOptions {
  /** Shown in the saved list and written to the pack. */
  name?: string;
  /** Override the detected skin color (RGB 0-255). */
  skin?: [number, number, number];
  /** Override the skin color tolerance (ΔE). */
  skinTolerance?: number;
  /** Also return every intermediate mask as a PNG data URL in `pack.debug`. */
  debug?: boolean;
  /** Called with a short (Chinese) progress message at every step. */
  onProgress?: (message: string) => void;
  /**
   * Optional picture ③: picture ① with the front hair recolored (prompt ③). Next to a side lock
   * it decides what belongs to the lock: what it recolored does (shadow-colored strokes, hair
   * picture ② kept), hair it left in its own color doesn't (even if picture ② removed it).
   * Ignored, with a note, when it doesn't line up with picture ① or doesn't have the front hair
   * recolored.
   */
  recolor?: MakerSource;
  /** Apply a Wuthering Waves 6-layer physics/depth rig preset (emits `version: 2`). */
  preset?: WuwaPresetName;
  /** Eye shader rendering style ('wuwa' | 'solid'). */
  eyeStyle?: AvatarEyeStyle;
  /** Foreground extra layer deformation mode ('veil' | 'crown'). */
  frontExtraMode?: 'veil' | 'crown';
  /** Foreground extra layer opacity multiplier (0..1). */
  frontExtraOpacity?: number;
}

/** Picture sources: a File / Blob, an image URL, or an already loaded image element. */
export type MakerSource = Blob | string | HTMLImageElement | ImageBitmap;

export interface LayersSource {
  /** Picture ① (front view with bangs, eyes, and full silhouette). */
  flat: MakerSource;
  /** Optional rear floating layer (halo, protruding hairpin, rear ribbon). */
  backExtra?: MakerSource | null;
  /** Back hair layer (face & ears removed from ②). */
  back?: MakerSource | null;
  /** Face layer (only skin & blush, eyes painted out). */
  face: MakerSource;
  /** Front hair layer (only bangs & side locks removed in ②). */
  hair?: MakerSource | null;
  /** Optional eye layer; when omitted (or `drawEyes: true`), eyes are extracted from ① and vector-drawn sharply. */
  eyes?: MakerSource | null;
  /** Optional foreground translucent/crown layer (veil, horns, headband, hairclips, flowers). */
  frontExtra?: MakerSource | null;
}

export interface LayersOptions {
  /** Shown in the saved list and written to the pack. */
  name?: string;
  /** Extract eyes from ① and draw crisp vector ovals (defaults to true when `src.eyes` is omitted). */
  drawEyes?: boolean;
  /** Run automatic alignment/color-match/repair passes (default true). */
  repair?: boolean;
  /** Optional per-layer affine warp applied before alignment. */
  jitter?: Partial<Record<'backExtra' | 'back' | 'face' | 'eyes' | 'hair' | 'frontExtra', { s: number; dx: number; dy: number }>>;
  /** Apply a Wuthering Waves 6-layer physics/depth rig preset (emits `version: 2`). */
  preset?: WuwaPresetName;
  /** Eye shader rendering style ('wuwa' | 'solid'). */
  eyeStyle?: AvatarEyeStyle;
  /** Foreground extra layer deformation mode ('veil' | 'crown'). */
  frontExtraMode?: 'veil' | 'crown';
  /** Foreground extra layer opacity multiplier (0..1). */
  frontExtraOpacity?: number;
  /** Also return diagnostic stack / restDiff pictures in `pack.debug`. */
  debug?: boolean;
  /** Called with a short (Chinese) progress message at every step. */
  onProgress?: (message: string) => void;
}

export type SvgLayerRole = 'backExtra' | 'back' | 'face' | 'eyes' | 'hair' | 'frontExtra' | 'ignore';

export interface SvgLayer {
  id: string;
  name: string;
  /** Full-canvas transparent PNG data URL. */
  src: string;
  role: SvgLayerRole;
}

export interface ParsedSvg {
  width: number;
  height: number;
  layers: SvgLayer[];
}

export interface SvgBuildOptions {
  /** Shown in the saved list and written to the pack. */
  name?: string;
  /** Redraw eyes as sharp vector superellipses even when an eye layer is present. */
  redrawEyes?: boolean;
  /** Apply a Wuthering Waves 6-layer physics/depth rig preset (emits `version: 2`). */
  preset?: WuwaPresetName;
  /** Eye shader rendering style ('wuwa' | 'solid'). */
  eyeStyle?: AvatarEyeStyle;
  /** Foreground extra layer deformation mode ('veil' | 'crown'). */
  frontExtraMode?: 'veil' | 'crown';
  /** Foreground extra layer opacity multiplier (0..1). */
  frontExtraOpacity?: number;
  /** Also return diagnostic stack / restDiff pictures in `pack.debug`. */
  debug?: boolean;
  /** Called with a short (Chinese) progress message at every step. */
  onProgress?: (message: string) => void;
}

export interface ChibiMouthlessFeatures {
  /** Median porcelain skin seed sampled from the mouthless face center. */
  skinColor: [number, number, number];
  faceBox: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
  eyesDetected: boolean;
  eyesMeta: {
    /** Left eye center in normalized UV. */
    L: [number, number];
    /** Right eye center in normalized UV. */
    R: [number, number];
    gap: number;
    w: number;
    h: number;
    color: [number, number, number];
  } | null;
  /** Face copy with bean-eye holes and tiny specks filled flat with the skin seed (blush kept). */
  cleanedFaceData: Uint8ClampedArray;
}

export interface AvatarMakerApi {
  /**
   * Turn picture ① (front view) and picture ② (the same without the front hair) into a pack.
   * Throws a readable error when a picture can't be used. `pack.meta.notes` lists things
   * the user may want to know (eyes not found, leftover bangs…).
   */
  build(front: MakerSource, noFront: MakerSource, options?: MakerOptions): Promise<AvatarPack & { debug?: Record<string, string> }>;
  /**
   * Pure AI per-layer builder: aligns AI-drawn back/face/hair layers to ①, repairs
   * seams, and extracts + vector-draws sharp eyes from ①.
   */
  buildLayers(src: LayersSource, options?: LayersOptions): Promise<AvatarPack & { debug?: Record<string, string> }>;
  /**
   * Parse a Nano Banana 3 layered SVG (embedded transparent PNGs or vector `<g>` layers) in
   * bottom-to-top Z-order with automatic role classification (`backExtra` / `back` / `face` / `eyes` / `hair` / `frontExtra`).
   */
  parseSvgLayers(svg: Blob | string): Promise<ParsedSvg>;
  /**
   * Build a pack directly from parsed native-RGBA SVG layers (zero green-screen keying, zero alignment).
   */
  buildFromSvgLayers(layers: SvgLayer[], options?: SvgBuildOptions): Promise<AvatarPack & { debug?: Record<string, string> }>;
  /**
   * Clean outer edge color contamination via Euclidean distance field RGB bleed without altering alpha.
   */
  edtBleed(img: PlanarImage, opts?: EdtBleedOptions): PlanarImage;
  /**
   * Mouthless chibi dango-head feature extraction: flood-fills the porcelain face from a center
   * skin seed, detects the symmetric vertical-oval bean eyes, and returns a cleaned face copy
   * (eye holes + tiny specks filled with the surrounding skin tone, soft blush preserved).
   */
  extractChibiMouthlessFeatures(
    imgData: { width: number; height: number; data: Uint8ClampedArray | Uint8Array },
    opts?: { skinTolerance?: number },
  ): ChibiMouthlessFeatures;
  /**
   * Phase 11: high-fidelity pack slimming — re-embeds data:image/png layers as data:image/webp
   * (face/eyes 0.96, frontExtra 0.92, flat 0.86, others 0.90). Keeps the original PNG whenever
   * webp encoding is unsupported or not smaller. Fully compatible with 'data:image/' schema checks.
   */
  compressPackLayersWebp<T extends { layers: Record<string, string> }>(
    pack: T,
    opts?: { faceQuality?: number; eyesQuality?: number; defaultQuality?: number },
  ): Promise<T>;
  /**
   * Grow front-hair seed ~24px into adjacent matching multi-tone / streaked back hair using nearest-seed Lab ΔE.
   */
  multiToneGrow(
    F: PlanarImage,
    BG: PlanarImage | null,
    faceL: PlanarImage | null,
    seed: Uint8Array,
    eyeGuard?: Uint8Array | null,
    opts?: MultiToneGrowOptions,
  ): Uint8Array;
  /**
   * Apply a Wuthering Waves 6-layer rig preset and optional extra-layer context in place.
   */
  applyWuwaPreset(rig: AvatarRig, preset: WuwaPresetName | null | undefined, ctx?: WuwaPresetContext): AvatarRig;
  prompts: AvatarPrompts;
}

/** The prompts to give an image model, in the same chat. */
export interface AvatarPrompts {
  front: string;
  noFrontHair: string;
  /** Optional third step: recolor the front hair of picture ① (attached again). */
  recolor: string;
  /** Per-layer green-screen prompts. */
  layers: {
    back: string;
    face: string;
    hair: string;
  };
  /** Native layered SVG prompts (neutral backdrop front view + transparent RGBA layer split). */
  svg: {
    front: string;
    split: string;
  };
  /** Wuthering Waves 6-layer 1024×1024 neutral-backdrop desktop-pet prompts. */
  wuwa: {
    front: string;
    split: string;
  };
}

export interface SavedAvatar {
  id: string;
  name: string;
  created: string;
  pack: AvatarPack;
  /** The source pictures, kept so the avatar can be rebuilt with other settings. */
  sources?:
    | { mode?: 'classic'; front: Blob; nofront: Blob; recolor?: Blob }
    | { mode: 'layers'; front: Blob; back?: Blob; face: Blob; hair?: Blob; eyes?: Blob; backExtra?: Blob; frontExtra?: Blob }
    | { mode: 'svg'; svg: Blob; roles?: Record<string, SvgLayerRole> };
  /** The rig as fitted by the maker (before slider tweaks), the slider values and a hand-picked skin color. */
  base?: Record<string, unknown>;
  tweaks?: Record<string, number>;
  /**
   * Eye color picked by hand (RGB 0-255): one for both eyes, or one per eye [left, right] (as on
   * the picture; null = that eye's own color). null/absent = the detected pupil color.
   */
  eyeTint?: [number, number, number] | [[number, number, number] | null, [number, number, number] | null] | null;
  /** Hand-picked face skin color (RGB 0-255); null/absent = original skin color. */
  faceTint?: [number, number, number] | null;
  /** Original un-tinted face layer & skin RGB, saved alongside `faceTint` so it can be reset. */
  baseFace?: string;
  baseSkin?: [number, number, number];
  skin?: [number, number, number] | null;
}

export interface AvatarStoreApi {
  list(): Promise<SavedAvatar[]>;
  get(id: string): Promise<SavedAvatar | undefined>;
  put(record: SavedAvatar): Promise<void>;
  remove(id: string): Promise<void>;
}

export const prompts: AvatarPrompts;
export const AvatarMaker: AvatarMakerApi;
export const AvatarStore: AvatarStoreApi;

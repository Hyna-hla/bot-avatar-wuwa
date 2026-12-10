// Types for @bot-avatar/maker.
import type { AvatarPack } from '@bot-avatar/core';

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
}

/** Picture sources: a File / Blob, an image URL, or an already loaded image element. */
export type MakerSource = Blob | string | HTMLImageElement | ImageBitmap;

export interface LayersSource {
  /** Picture ① (front view with bangs, eyes, and full silhouette). */
  flat: MakerSource;
  /** Back hair layer (face & ears removed from ②). */
  back?: MakerSource | null;
  /** Face layer (only skin & blush, eyes painted out). */
  face: MakerSource;
  /** Front hair layer (only bangs & side locks removed in ②). */
  hair?: MakerSource | null;
  /** Optional eye layer; when omitted (or `drawEyes: true`), eyes are extracted from ① and vector-drawn sharply. */
  eyes?: MakerSource | null;
}

export interface LayersOptions {
  /** Shown in the saved list and written to the pack. */
  name?: string;
  /** Extract eyes from ① and draw crisp vector ovals (defaults to true when `src.eyes` is omitted). */
  drawEyes?: boolean;
  /** Run automatic alignment/color-match/repair passes (default true). */
  repair?: boolean;
  /** Also return diagnostic stack / restDiff pictures in `pack.debug`. */
  debug?: boolean;
  /** Called with a short (Chinese) progress message at every step. */
  onProgress?: (message: string) => void;
}

export type SvgLayerRole = 'back' | 'face' | 'eyes' | 'hair' | 'ignore';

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
  /** Also return diagnostic stack / restDiff pictures in `pack.debug`. */
  debug?: boolean;
  /** Called with a short (Chinese) progress message at every step. */
  onProgress?: (message: string) => void;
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
   * bottom-to-top Z-order with automatic role classification (`back` / `face` / `eyes` / `hair`).
   */
  parseSvgLayers(svg: Blob | string): Promise<ParsedSvg>;
  /**
   * Build a pack directly from parsed native-RGBA SVG layers (zero green-screen keying, zero alignment).
   */
  buildFromSvgLayers(layers: SvgLayer[], options?: SvgBuildOptions): Promise<AvatarPack & { debug?: Record<string, string> }>;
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
}

export interface SavedAvatar {
  id: string;
  name: string;
  created: string;
  pack: AvatarPack;
  /** The source pictures, kept so the avatar can be rebuilt with other settings. */
  sources?:
    | { mode?: 'classic'; front: Blob; nofront: Blob; recolor?: Blob }
    | { mode: 'layers'; front: Blob; back: Blob; face: Blob; hair?: Blob }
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

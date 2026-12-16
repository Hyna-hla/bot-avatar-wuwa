// Types for the <bot-avatar> element and avatar packs.
//   import '@bot-avatar/core'      → registers <bot-avatar> (browser only; a no-op in Node)
//   import '@bot-avatar/vue'       → <BotAvatar> for Vue 3
//   import '@bot-avatar/react'     → <BotAvatar> for React 18 / 19

/** Eye rendering style: 'wuwa' adds gradient + micro-parallax catchlights; 'solid' is the v1 default. */
export type AvatarEyeStyle = 'wuwa' | 'solid';

/** Extended rig fields for v2 6-layer avatars (backward-compatible with v1 rigs). */
export interface WuwaRig {
  supersample?: number;
  smoothShade?: boolean;
  faceShade?: number;
  backExtraDepth?: number;
  backExtra?: { lag?: number; unlit?: boolean };
  frontExtraDepth?: number;
  frontExtra?: { mode?: 'veil' | 'crown'; opacity?: number; swingScale?: number; ramp?: [number, number]; side?: [number, number] };
  backShell?: { depth?: number; taper?: [number, number]; uv?: number; minDepth?: number; chinInset?: number; rimFeather?: number; fade?: number; flow?: number };
  extraExtent?: number;
  eyes?: { style?: AvatarEyeStyle; [key: string]: unknown };
  [key: string]: unknown;
}

/** A rig: head shape, bumps, side locks, eye range… (see docs/en/rig.md). */
export type AvatarRig = WuwaRig;

/** One avatar in one JSON file, made by the playground's maker / @bot-avatar/maker. */
export interface AvatarPack {
  format: 'bot-avatar-pack';
  version: 1 | 2 | (number & {});
  name?: string;
  created?: string;
  rig: AvatarRig;
  /** Image URLs (usually WebP data URLs). */
  layers: { face: string; back?: string; hair?: string; eyes?: string; backExtra?: string; frontExtra?: string; flat?: string };
  meta?: {
    skin?: [number, number, number];
    dark?: [number, number, number];
    skinTolerance?: number;
    notes?: string[];
    [key: string]: unknown;
  };
}

export type AvatarTrack = 'hover' | 'page';

/** Held expressions (the built-in ones; more can be added to BotAvatar.expressions). */
export type AvatarExpression = 'neutral' | 'happy' | 'angry' | 'sleepy' | 'wink' | 'starry';

/** Built-in actions for el.play() (more can be added to BotAvatar.clips). */
export type AvatarAction =
  | 'blink'
  | 'blink2'
  | 'nod'
  | 'shake'
  | 'happy'
  | 'angry'
  | 'curious'
  | 'doze'
  | 'surprised'
  | 'cheer'
  | 'wink'
  | 'starry'
  | 'shy'
  | 'dizzy'
  | 'greet'
  | 'poke'
  | 'flutter';

/**
 * What a clip animates. Eyes (absolute): lid 1 open → 0 closed, bend 0 → 1 (closed line → ^),
 * cut 0 → 1 (angry slant), wink 0 → 1 (right eye ^), star 0 → 1 (Tacet-Star glint),
 * squeeze 0 → 1 (> < chevron), shy 0 → 1 (rosy cheek flush). Head (added to the pointer-following
 * pose): yaw / pitch / roll in degrees, x / y offset (1 = the avatar's width, +y up), sy squash.
 */
export type AvatarChannel = 'lid' | 'bend' | 'cut' | 'wink' | 'star' | 'squeeze' | 'shy' | 'yaw' | 'pitch' | 'roll' | 'x' | 'y' | 'sy';

/** Easing of the segment that ends at a key: a name or cubic-bezier [x1, y1, x2, y2]. */
export type AvatarEase = 'linear' | 'in' | 'out' | 'inOut' | 'outBack' | [number, number, number, number];

/**
 * A key: [time (s), value, ease = 'inOut']. Eye channels may use 'base' (the value under
 * this clip, e.g. the held expression) or 'from' (the value when the clip started).
 */
export type AvatarKey = [number, number | 'base' | 'from'] | [number, number | 'base' | 'from', AvatarEase];

/** A keyframed action. End every track where it started (0 / 'base'). */
export interface AvatarClip {
  /** 'blink' clips play over other actions; any other clip replaces the one playing. */
  layer?: 'action' | 'blink';
  tracks: Partial<Record<AvatarChannel, AvatarKey[]>>;
}

export interface BotAvatarElement extends HTMLElement {
  /** Frame cap for the first data-direct-webgl surface. Zero follows the display. */
  maxFps?: number;
  /** Pause animation and blink scheduling while the host is inactive. */
  setSuspended(value: boolean): void;
  /** Rig id: a built-in one ('rin') or one registered with BotAvatar.define(). */
  rig: string | null;
  /** URL of a pack .json (fetched once, shared by every element using it). */
  pack: string | null;
  track: AvatarTrack | null;
  /** "yaw pitch" in degrees (set an array [yaw, pitch] or a string); null = follow the pointer. */
  pose: string | null;
  /**
   * Where it looks while not following the pointer: "yaw pitch" in degrees (set an array or a
   * string). yaw > 0 = the viewer's right, pitch < 0 = up. null = the rig's idle pose ("12 -9").
   */
  idle: string | null;
  src: string | null;
  eyes: string | null;
  hair: string | null;
  back: string | null;
  backExtra: string | null;
  frontExtra: string | null;
  eyeStyle: AvatarEyeStyle | (string & {}) | null;
  fallback: string | null;
  /** Held expression; switching goes through a blink. null = 'neutral'. */
  expression: AvatarExpression | (string & {}) | null;
  /** 'off': no idle blinking (it also doesn't blink with `pose` or reduced motion). */
  blink: 'off' | null;
  /** Play an action on top of the pointer following; resolves when it's over (or replaced). */
  play(action: AvatarAction | (string & {}) | AvatarClip): Promise<void>;
  /** Mouthless chibi jelly poke: volume-keeping squash & stretch + blush warmth + bounded wing/twinkle afterglow. */
  poke(strength?: number): void;
  /** Feed a 0..1 real-time voice/music amplitude envelope (mouthless jelly breathing, no lip-sync). */
  setVoiceAmplitude(amp: number): void;
  /** AI assistant state: 'thinking' shows rotating star-orbit bean eyes; 'speaking' keeps a soft shimmer. */
  setAgentState(state: 'idle' | 'thinking' | 'speaking'): void;
  /** Optional BPM groove (0 = off, default): soft jelly nod per beat + ±3.2° roll sway; 0 settles back in ~0.3s. */
  setGrooveBpm(bpm?: number): void;
}

export interface BotAvatarStatic {
  /** Register (or live-update) a pack under an id: <bot-avatar rig="id">. */
  define(id: string, pack: AvatarPack): void;
  /** Forget a pack and free its GPU memory once no element shows it. */
  undefine(id: string): void;
  readonly rigs: Record<string, AvatarRig>;
  /** Actions for el.play(name); add your own. */
  readonly clips: Record<string, AvatarClip>;
  /** Expressions for el.expression; add your own, e.g. { lid: 0.35, bend: 0, cut: 0 }. */
  readonly expressions: Record<string, { lid: number; bend: number; cut: number }>;
}

declare global {
  interface Window {
    BotAvatar: BotAvatarStatic;
  }
  interface HTMLElementTagNameMap {
    'bot-avatar': BotAvatarElement;
  }
}

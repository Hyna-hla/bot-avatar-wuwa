import type { DefineComponent, Plugin, Ref } from 'vue';
import type { AvatarAction, AvatarClip, AvatarExpression, AvatarEyeStyle, AvatarPack, AvatarRig, AvatarTrack, BotAvatarElement, WuwaRig } from '@bot-avatar/core';

export type { AvatarAction, AvatarClip, AvatarExpression, AvatarEyeStyle, AvatarPack, AvatarRig, AvatarTrack, BotAvatarElement, WuwaRig } from '@bot-avatar/core';

export interface BotAvatarProps {
  /** An avatar pack object (from the playground maker) or the URL of its .json. */
  pack?: AvatarPack | string;
  /** A rig registered with defineAvatar(), when not using `pack`. */
  rig?: string;
  /** 'hover' (default): follow the pointer inside the closest [data-bot-zone]; 'page': everywhere. */
  track?: AvatarTrack;
  /** Freeze the gaze: [yaw, pitch] in degrees or "yaw pitch". */
  pose?: [number, number] | string;
  /** Where it looks while not following the pointer: [yaw, pitch] in degrees or "yaw pitch" (default: the rig's, "12 -9"). */
  idle?: [number, number] | string;
  /** Held expression: 'neutral' (default) | 'happy' | 'angry'. Play actions with ref → play(). */
  expression?: AvatarExpression | (string & {});
  /** 'off': no idle blinking. */
  blink?: 'off';
  src?: string;
  eyes?: string;
  hair?: string;
  back?: string;
  backExtra?: string;
  frontExtra?: string;
  eyeStyle?: AvatarEyeStyle | (string & {});
  fallback?: string;
}

export declare const BotAvatar: DefineComponent<
  BotAvatarProps,
  { el: Ref<BotAvatarElement | null>; play(action: AvatarAction | (string & {}) | AvatarClip): Promise<void> },
  {},
  {},
  {},
  {},
  {},
  { load: (e: Event) => void }
>;

/** Register a pack globally (client only): <BotAvatar rig="id">. */
export declare function defineAvatar(id: string, pack: AvatarPack): void;

/** app.use(BotAvatarPlugin) → <BotAvatar> in every template. */
export declare const BotAvatarPlugin: Plugin;

export default BotAvatar;

import type { ForwardRefExoticComponent, HTMLAttributes, RefAttributes } from 'react';
import type { AvatarAction, AvatarClip, AvatarExpression, AvatarEyeStyle, AvatarPack, AvatarRig, AvatarTrack, BotAvatarElement, WuwaRig } from '@bot-avatar/core';

export type { AvatarAction, AvatarClip, AvatarExpression, AvatarEyeStyle, AvatarPack, AvatarRig, AvatarTrack, BotAvatarElement, WuwaRig } from '@bot-avatar/core';

export interface BotAvatarProps extends Omit<HTMLAttributes<HTMLElement>, 'onLoad'> {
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
  /** The layers are loaded and the avatar is drawn. */
  onLoad?: (e: Event) => void;
}

export declare const BotAvatar: ForwardRefExoticComponent<BotAvatarProps & RefAttributes<BotAvatarElement>>;

/** Register a pack globally (client only): <BotAvatar rig="id" />. */
export declare function defineAvatar(id: string, pack: AvatarPack): void;

export default BotAvatar;

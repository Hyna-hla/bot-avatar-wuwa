// The code shown under the playground: the same avatar written for Vue, React or plain HTML.
import type { AvatarExpression, AvatarEyeStyle, AvatarTrack } from '@bot-avatar/core';

export type Framework = 'vue' | 'react' | 'html';
export interface AvatarOptions {
  track: AvatarTrack;
  expression: AvatarExpression;
  eyeStyle?: AvatarEyeStyle;
  blink: boolean;
  size: number;
}

export function avatarSnippet(fw: Framework, o: AvatarOptions): string {
  const attrs: string[] = [];
  if (fw === 'vue') attrs.push(':pack="myAvatar"', 'ref="avatar"');
  else if (fw === 'react') attrs.push('pack={myAvatar}', 'ref={avatar}');
  else attrs.push('pack="my-avatar.json"');
  if (o.track === 'page') attrs.push('track="page"');
  if (o.expression !== 'neutral') attrs.push(`expression="${o.expression}"`);
  if (o.eyeStyle === 'wuwa') attrs.push(fw === 'react' ? 'eyeStyle="wuwa"' : 'eye-style="wuwa"');
  if (!o.blink) attrs.push('blink="off"');
  attrs.push(fw === 'react' ? `style={{ width: ${o.size} }}` : `style="width: ${o.size}px"`);

  const tag = fw === 'html' ? 'bot-avatar' : 'BotAvatar';
  const hover = o.track === 'hover';
  const pad = hover ? '  ' : '';
  const body = [`${pad}<${tag}`, ...attrs.map((a) => `${pad}  ${a}`), fw === 'html' ? `${pad}></bot-avatar>` : `${pad}/>`];
  // track="hover" (the default) follows the pointer inside the closest [data-bot-zone]
  return (hover ? ['<div data-bot-zone>', ...body, '</div>'] : body).join('\n');
}

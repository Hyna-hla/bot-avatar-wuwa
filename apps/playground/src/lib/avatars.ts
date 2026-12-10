// The avatars the site can show: the built-in Rin, the example pack and the ones saved in
// this browser (IndexedDB, made with the Maker).
import { computed } from 'vue';
import type { AvatarAction, AvatarExpression } from '@bot-avatar/core';
import { rinProps } from './rin';
import { saved } from './saved';
import { t } from '../i18n';
// The example pack (made with the maker): fetched by URL, not bundled into the page's JS.
import nadeshikoUrl from '../../../../avatars/nadeshiko.json?url';

export interface DemoAvatar {
  id: string;
  name: string;
  /** Props for <BotAvatar>. */
  bind: Record<string, unknown>;
}

export const nadeshiko = { pack: nadeshikoUrl };

export const demoAvatars = computed<DemoAvatar[]>(() => [
  { id: 'rin', name: 'Rin', bind: rinProps },
  { id: 'nadeshiko', name: t('home.list.rows.nadeshiko.name'), bind: nadeshiko },
  ...saved.value.map((r) => ({ id: r.id, name: r.name, bind: { pack: r.pack } })),
]);

export const ACTIONS: AvatarAction[] = ['blink', 'nod', 'shake', 'happy', 'angry'];
export const EXPRESSIONS: AvatarExpression[] = ['neutral', 'happy', 'angry'];

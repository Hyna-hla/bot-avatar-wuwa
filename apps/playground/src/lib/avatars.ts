// The avatars the site can show: the 7 Wuthering Waves desktop-pet packs, the built-in Rin,
// the example Nadeshiko pack, and the ones saved in this browser (IndexedDB, made with the Maker).
import { computed } from 'vue';
import type { AvatarAction, AvatarExpression } from '@bot-avatar/core';
import { rinProps } from './rin';
import { saved } from './saved';
import { t } from '../i18n';
// Packs fetched by URL on demand rather than bundled inline into the initial JS chunk.
import nadeshikoUrl from '../../../../avatars/nadeshiko.json?url';

const wuwaPackUrls = import.meta.glob<string>('../../../../avatars/wuwa/*.json', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const WUWA_AVATAR_IDS = [
  'shorekeeper',
  'rover-male',
  'rover-female',
  'denia',
  'aemeath',
  'qingxiao',
  'lily',
] as const;

export type WuwaAvatarId = (typeof WUWA_AVATAR_IDS)[number];

export interface DemoAvatar {
  id: string;
  name: string;
  /** Props for <BotAvatar>. */
  bind: Record<string, unknown>;
}

export function resolveWuwaPackUrl(id: WuwaAvatarId): string {
  return wuwaPackUrls[`../../../../avatars/wuwa/${id}.json`] ?? `${import.meta.env.BASE_URL}avatars/wuwa/${id}.json`;
}

export const nadeshiko = { pack: nadeshikoUrl };

export const demoAvatars = computed<DemoAvatar[]>(() => [
  ...WUWA_AVATAR_IDS.map((id) => ({
    id,
    name: t(`home.wuwa.${id}`),
    bind: { pack: resolveWuwaPackUrl(id) },
  })),
  { id: 'rin', name: 'Rin', bind: rinProps },
  { id: 'nadeshiko', name: t('home.list.rows.nadeshiko.name'), bind: nadeshiko },
  ...saved.value.map((r) => ({ id: r.id, name: r.name, bind: { pack: r.pack } })),
]);

export const ACTIONS: AvatarAction[] = [
  'wink',
  'starry',
  'happy',
  'cheer',
  'greet',
  'curious',
  'shy',
  'surprised',
  'dizzy',
  'doze',
  'nod',
  'shake',
  'angry',
  'blink',
];
export const EXPRESSIONS: AvatarExpression[] = ['neutral', 'happy', 'wink', 'starry', 'sleepy', 'angry'];

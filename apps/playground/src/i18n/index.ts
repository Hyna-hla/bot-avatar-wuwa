// A tiny i18n: one reactive language, typed message keys, {name} placeholders.
// The language is remembered per browser; the first visit follows the browser's language.
import { ref, watchEffect } from 'vue';
import zh, { type Messages } from './zh';
import en from './en';

export type Lang = 'zh' | 'en';
const messages: Record<Lang, Messages> = { zh, en };
const KEY = 'bot-avatar:lang';

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];
export type MsgKey = Leaves<Messages>;

function initial(): Lang {
  try {
    const s = localStorage.getItem(KEY);
    if (s === 'zh' || s === 'en') return s;
  } catch {
    /* storage blocked: fall through */
  }
  return /^zh\b/i.test(navigator.language || '') ? 'zh' : 'en';
}

export const lang = ref<Lang>(initial());

export function setLang(l: Lang) {
  lang.value = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* not remembered, fine */
  }
}

watchEffect(() => {
  document.documentElement.lang = lang.value === 'zh' ? 'zh-CN' : 'en';
  document.title = t('site.title');
});

export function t(key: MsgKey, params?: Record<string, string | number>): string {
  const find = (m: Messages) => key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], m);
  let s = find(messages[lang.value]) ?? find(zh);
  if (typeof s !== 'string') return key;
  if (params) for (const [k, v] of Object.entries(params)) s = (s as string).split(`{${k}}`).join(String(v));
  return s as string;
}

/** "5 分钟" / "5m": how long ago an ISO date was. */
export function ago(iso: string) {
  const m = Math.round((Date.now() - +new Date(iso)) / 60000);
  if (m < 1) return t('ago.now');
  if (m < 60) return t('ago.m', { n: m });
  if (m < 1440) return t('ago.h', { n: Math.round(m / 60) });
  return t('ago.d', { n: Math.round(m / 1440) });
}

export const useI18n = () => ({ t, lang, setLang });

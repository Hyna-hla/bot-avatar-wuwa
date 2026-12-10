<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '../ui/Icon.vue';
import { DOC_PAGES, docMeta } from '../../lib/docs';
import { lang, t } from '../../i18n';
import { searchOpen } from '../../composables/search';

// Search over the docs' titles and section headings in the current language.
const router = useRouter();
const q = ref('');
const active = ref(0);
const input = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);

interface Hit { page: string; id?: string; title: string; text: string }

const entries = computed<Hit[]>(() =>
  DOC_PAGES.flatMap((page) => {
    const m = docMeta(lang.value, page);
    if (!m) return [];
    return [{ page, title: m.title, text: m.title }, ...m.headings.map((h) => ({ page, id: h.id, title: m.title, text: h.text }))];
  }),
);

const hits = computed(() => {
  const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries.value.filter((e) => !e.id);
  return entries.value
    .map((e) => {
      const hay = `${e.text} ${e.title}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return null;
      const score = (e.text.toLowerCase().startsWith(words[0]) ? 0 : 1) + (e.id ? 0.5 : 0);
      return { e, score };
    })
    .filter((x): x is { e: Hit; score: number } => !!x)
    .sort((a, b) => a.score - b.score)
    .slice(0, 30)
    .map((x) => x.e);
});

watch(q, () => (active.value = 0));
watch(searchOpen, async (open) => {
  if (!open) return;
  q.value = '';
  active.value = 0;
  await nextTick();
  input.value?.focus();
});

function go(h: Hit | undefined) {
  if (!h) return;
  searchOpen.value = false;
  router.push({ path: `/docs/${h.page}`, hash: h.id ? `#${h.id}` : '' });
}
function move(d: number) {
  const n = hits.value.length;
  if (!n) return;
  active.value = (active.value + d + n) % n;
  nextTick(() => list.value?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }));
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') (e.preventDefault(), move(1));
  else if (e.key === 'ArrowUp') (e.preventDefault(), move(-1));
  else if (e.key === 'Enter') (e.preventDefault(), go(hits.value[active.value]));
  else if (e.key === 'Escape') searchOpen.value = false;
}

// ⌘K / Ctrl+K anywhere, "/" when not typing
function onGlobalKey(e: KeyboardEvent) {
  const typing = (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable="true"]');
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !searchOpen.value)) {
    e.preventDefault();
    searchOpen.value = !searchOpen.value;
  }
}
onMounted(() => addEventListener('keydown', onGlobalKey));
onBeforeUnmount(() => removeEventListener('keydown', onGlobalKey));
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="searchOpen" class="backdrop" @mousedown.self="searchOpen = false">
        <div class="panel" role="dialog" aria-modal="true" :aria-label="t('nav.search')">
          <div class="field">
            <Icon name="search" :size="18" />
            <input ref="input" v-model="q" type="search" :placeholder="t('search.placeholder')" autocomplete="off" spellcheck="false" @keydown="onKey" />
            <kbd>Esc</kbd>
          </div>
          <ul ref="list" class="hits" role="listbox">
            <li v-if="!hits.length" class="empty">{{ t('search.empty') }}</li>
            <li
              v-for="(h, i) in hits" :key="h.page + (h.id ?? '')" role="option" :aria-selected="i === active"
              :class="{ on: i === active }" @mousemove="active = i" @click="go(h)"
            >
              <span class="kind">{{ h.id ? '#' : '' }}<Icon v-if="!h.id" name="book" :size="14" /></span>
              <span class="txt">
                <span class="main">{{ h.text }}</span>
                <span v-if="h.id" class="sub">{{ h.title }}</span>
              </span>
              <Icon name="arrow-right" :size="14" class="go" />
            </li>
          </ul>
          <div class="foot">{{ t('search.keys') }}</div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.backdrop {
  position: fixed; inset: 0; z-index: 80; display: grid; justify-items: center; align-items: start;
  padding: min(12vh, 120px) 16px 16px; background: rgba(10, 10, 20, 0.35); backdrop-filter: blur(6px);
}
.panel {
  width: min(600px, 100%); max-height: min(70vh, 560px); display: grid; grid-template-rows: auto 1fr auto;
  background: var(--surface); border: 1px solid var(--border-strong); border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg); overflow: hidden;
}
.field { display: flex; align-items: center; gap: 10px; padding: 0 14px; border-bottom: 1px solid var(--border); color: var(--text-3); }
.field input { flex: 1; height: 54px; border: 0; background: none; box-shadow: none !important; padding: 0; font-size: 16px; }
.hits { list-style: none; margin: 0; padding: 8px; overflow-y: auto; }
.hits li { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: var(--radius-sm); cursor: pointer; }
.hits li.on { background: var(--brand-soft); }
.hits li.empty { color: var(--text-3); justify-content: center; padding: 28px; cursor: default; }
.kind { width: 18px; display: grid; place-items: center; color: var(--text-3); font-weight: 700; }
.txt { flex: 1; min-width: 0; display: grid; }
.main { color: var(--text); font-size: 14.5px; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sub { color: var(--text-3); font-size: 12.5px; }
.go { color: var(--brand-text); opacity: 0; }
.on .go { opacity: 1; }
.foot { padding: 9px 16px; border-top: 1px solid var(--border); font-size: 12px; color: var(--text-3); background: var(--bg-soft); }
.fade-enter-active, .fade-leave-active { transition: opacity 0.15s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
@media (hover: none) { .foot { display: none; } }
</style>

<script setup lang="ts">
import { computed } from 'vue';
import Icon from '../ui/Icon.vue';
import { DOC_PAGES, docMeta } from '../../lib/docs';
import { lang, t } from '../../i18n';

/** Previous / next page, in sidebar order. */
const props = defineProps<{ page: string }>();
const i = computed(() => DOC_PAGES.indexOf(props.page));
const link = (p: string | undefined) => (p ? { page: p, title: docMeta(lang.value, p)?.title ?? p } : null);
const prev = computed(() => link(DOC_PAGES[i.value - 1]));
const next = computed(() => link(DOC_PAGES[i.value + 1]));
</script>

<template>
  <nav class="pager">
    <RouterLink v-if="prev" :to="`/docs/${prev.page}`" class="prev">
      <small><Icon name="chevron-left" :size="13" />{{ t('docs.prev') }}</small>
      <span>{{ prev.title }}</span>
    </RouterLink>
    <span v-else />
    <RouterLink v-if="next" :to="`/docs/${next.page}`" class="next">
      <small>{{ t('docs.next') }}<Icon name="chevron-right" :size="13" /></small>
      <span>{{ next.title }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.pager { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 56px; }
a {
  display: grid; gap: 4px; padding: 14px 18px; border: 1px solid var(--border); border-radius: var(--radius);
  transition: border-color 0.15s, background-color 0.15s;
}
a:hover { border-color: var(--brand-line); background: var(--brand-soft); }
.next { text-align: right; justify-items: end; }
small { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; color: var(--text-3); }
span { font-size: 15px; font-weight: 600; color: var(--brand-text); }
@media (max-width: 520px) { .pager { grid-template-columns: 1fr; } }
</style>

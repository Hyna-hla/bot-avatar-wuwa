<script setup lang="ts">
import { DOC_GROUPS, docMeta } from '../../lib/docs';
import { lang, t } from '../../i18n';

defineProps<{ page: string }>();
defineEmits<{ navigate: [] }>();
const title = (p: string) => docMeta(lang.value, p)?.title ?? p;
</script>

<template>
  <nav class="side" :aria-label="t('docs.menu')">
    <div v-for="g in DOC_GROUPS" :key="g.title" class="group">
      <h4>{{ t(g.title) }}</h4>
      <RouterLink
        v-for="p in g.pages" :key="p" :to="`/docs/${p}`" :class="{ on: p === page }" :aria-current="p === page ? 'page' : undefined"
        @click="$emit('navigate')"
      >{{ title(p) }}</RouterLink>
    </div>
  </nav>
</template>

<style scoped>
.side { display: grid; gap: 26px; }
.group { display: grid; gap: 2px; }
h4 { font-size: 12px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text); margin: 0 0 8px 12px; }
a {
  display: block; padding: 6px 12px; border-radius: var(--radius-sm); font-size: 14px; color: var(--text-2);
  border-left: 2px solid transparent; transition: color 0.15s, background-color 0.15s;
}
a:hover { color: var(--text); background: var(--surface-2); }
a.on { color: var(--brand-text); background: var(--brand-soft); font-weight: 600; }
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { DocHeading } from '../../lib/docs';
import { t } from '../../i18n';

/** "On this page": the page's sections, with the one being read highlighted. */
const props = defineProps<{ page: string; headings: DocHeading[] }>();
const active = ref('');

// the last heading above the top quarter of the window is the one being read
function update() {
  const line = innerHeight * 0.25;
  let cur = props.headings[0]?.id ?? '';
  for (const h of props.headings) {
    const el = document.getElementById(h.id);
    if (el && el.getBoundingClientRect().top < line) cur = h.id;
  }
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4 && props.headings.length) cur = props.headings[props.headings.length - 1].id;
  active.value = cur;
}
let raf = 0;
const onScroll = () => {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(update);
};
onMounted(() => {
  addEventListener('scroll', onScroll, { passive: true });
  update();
});
onBeforeUnmount(() => removeEventListener('scroll', onScroll));
watch(() => props.headings, () => requestAnimationFrame(update));
</script>

<template>
  <nav v-if="headings.length" class="toc" :aria-label="t('docs.onThisPage')">
    <h4>{{ t('docs.onThisPage') }}</h4>
    <RouterLink
      v-for="h in headings" :key="h.id" :to="{ path: `/docs/${page}`, hash: `#${h.id}` }"
      :class="['d' + h.depth, { on: h.id === active }]"
    >{{ h.text }}</RouterLink>
  </nav>
</template>

<style scoped>
.toc { display: grid; gap: 1px; border-left: 1px solid var(--border); padding-left: 2px; }
h4 { font-size: 12px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--text); margin: 0 0 8px 14px; }
a {
  position: relative; display: block; padding: 4px 0 4px 14px; font-size: 13px; line-height: 1.5; color: var(--text-3);
  transition: color 0.15s;
}
a.d3 { padding-left: 26px; font-size: 12.5px; }
a:hover { color: var(--text); }
a.on { color: var(--brand-text); }
a.on::before { content: ""; position: absolute; left: -3px; top: 6px; bottom: 6px; width: 2px; border-radius: 2px; background: var(--brand); }
</style>

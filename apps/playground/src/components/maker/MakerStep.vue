<script setup lang="ts">
/** One numbered step of the Maker; the steps are joined by a line down the left. */
defineProps<{ n?: number; title: string }>();
</script>

<template>
  <section class="step" :class="{ plain: !n }">
    <span v-if="n" class="num" aria-hidden="true">{{ n }}</span>
    <div class="body">
      <h2>{{ title }}</h2>
      <slot />
    </div>
  </section>
</template>

<style scoped>
.step { position: relative; display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 18px; padding-bottom: 36px; }
.step:not(:last-child)::before {
  content: ""; position: absolute; left: 15.5px; top: 40px; bottom: 6px; width: 1px; background: var(--border);
}
.plain { grid-template-columns: minmax(0, 1fr); }
.num {
  width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; font-size: 14px; font-weight: 700;
  background: var(--brand-soft); color: var(--brand-text); border: 1px solid var(--brand-line);
}
.body { min-width: 0; display: grid; gap: 14px; align-content: start; padding-top: 3px; }
h2 { font-size: 19px; font-weight: 700; letter-spacing: -0.015em; }
.body :deep(p) { color: var(--text-2); }
.body :deep(.hint) { color: var(--text-3); font-size: 13px; }
@media (max-width: 520px) {
  .step { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .step::before { display: none; }
  .num { width: 28px; height: 28px; font-size: 13px; }
}
</style>

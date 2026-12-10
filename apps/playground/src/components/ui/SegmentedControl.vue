<script setup lang="ts" generic="T extends string | number">
/** A row of mutually exclusive options (a radio group that looks like tabs). */
defineProps<{ options: { value: T; label: string }[]; label?: string; size?: 'sm' | 'md' }>();
const model = defineModel<T>({ required: true });
</script>

<template>
  <div class="seg" :class="size ?? 'md'" role="radiogroup" :aria-label="label">
    <button
      v-for="o in options" :key="o.value" type="button" role="radio" :aria-checked="model === o.value"
      :class="{ on: model === o.value }" @click="model = o.value"
    >{{ o.label }}</button>
  </div>
</template>

<style scoped>
.seg {
  display: inline-flex; gap: 2px; padding: 3px; border-radius: calc(var(--radius-sm) + 2px);
  background: var(--surface-2); border: 1px solid var(--border); max-width: 100%; overflow-x: auto;
}
button {
  flex: none; height: 28px; padding: 0 12px; border: 0; border-radius: var(--radius-xs); background: transparent;
  font: inherit; font-size: 13px; font-weight: 550; color: var(--text-2); cursor: pointer; white-space: nowrap;
  transition: background-color 0.15s, color 0.15s, box-shadow 0.15s;
}
button:hover { color: var(--text); }
button.on { background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm), 0 0 0 1px var(--border); }
:root[data-theme="dark"] button.on { background: var(--surface-3); }
.sm button { height: 24px; padding: 0 9px; font-size: 12.5px; }
</style>

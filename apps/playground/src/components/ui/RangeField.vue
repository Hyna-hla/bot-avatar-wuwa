<script setup lang="ts">
/** A labeled slider with its value on the right. */
defineProps<{ id: string; label: string; min: number; max: number; step: number; display: string }>();
const model = defineModel<number>({ required: true });
</script>

<template>
  <div class="range">
    <label :for="id">{{ label }}</label>
    <input :id="id" v-model.number="model" type="range" :min="min" :max="max" :step="step" />
    <output :for="id">{{ display }}</output>
  </div>
</template>

<style scoped>
.range { display: grid; grid-template-columns: 6.5em minmax(0, 1fr) 3.6em; align-items: center; gap: 14px; }
label { font-size: 13.5px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
output { font-size: 12.5px; color: var(--text-3); text-align: right; font-variant-numeric: tabular-nums; font-family: var(--font-mono); }
:lang(en) .range { grid-template-columns: 8.5em minmax(0, 1fr) 3.6em; }
@media (max-width: 420px) {
  .range, :lang(en) .range { grid-template-columns: 6.8em minmax(0, 1fr); }
  output { display: none; }
}
</style>

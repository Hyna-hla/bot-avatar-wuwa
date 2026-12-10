<script setup lang="ts">
/** An on/off switch with a label. */
defineProps<{ label: string }>();
const model = defineModel<boolean>({ required: true });
</script>

<template>
  <label class="switch">
    <input v-model="model" type="checkbox" role="switch" />
    <span class="track" aria-hidden="true"><span class="thumb" /></span>
    <span class="text">{{ label }}</span>
  </label>
</template>

<style scoped>
.switch { display: inline-flex; align-items: center; gap: 10px; cursor: pointer; font-size: 14px; color: var(--text-2); }
input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.track {
  position: relative; width: 34px; height: 20px; border-radius: 999px; background: var(--surface-3);
  border: 1px solid var(--border-strong); transition: background-color 0.18s, border-color 0.18s;
}
.thumb {
  position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); transition: transform 0.18s var(--ease);
}
input:checked + .track { background: var(--brand); border-color: var(--brand); }
input:checked + .track .thumb { transform: translateX(14px); }
input:focus-visible + .track { outline: 2px solid var(--brand); outline-offset: 2px; }
</style>

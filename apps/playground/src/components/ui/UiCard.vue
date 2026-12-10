<script setup lang="ts">
/** A bordered surface. */
withDefaults(defineProps<{ tag?: string; pad?: 'none' | 'sm' | 'md' | 'lg' }>(), { tag: 'div', pad: 'md' });
</script>

<template>
  <component :is="tag" class="card" :class="'pad-' + pad"><slot /></component>
</template>

<style scoped>
.card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-lg); min-width: 0; box-shadow: var(--shadow-sm); }
.pad-sm { padding: 14px; }
.pad-md { padding: 20px 22px; }
.pad-lg { padding: 28px; }
@media (max-width: 520px) {
  .pad-md, .pad-lg { padding: 16px; }
}
</style>

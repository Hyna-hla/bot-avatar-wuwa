<script setup lang="ts">
/** A small pill label. */
withDefaults(defineProps<{ tone?: 'neutral' | 'brand' | 'warn' }>(), { tone: 'neutral' });
</script>

<template>
  <span class="badge" :class="tone"><slot /></span>
</template>

<style scoped>
.badge {
  display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 9px; border-radius: 999px;
  font-size: 12px; font-weight: 600; line-height: 1; white-space: nowrap; border: 1px solid transparent;
}
.neutral { background: var(--surface-2); color: var(--text-2); border-color: var(--border); }
.brand { background: var(--brand-soft); color: var(--brand-text); border-color: var(--brand-line); }
.warn { background: color-mix(in srgb, var(--accent) 16%, transparent); color: color-mix(in srgb, var(--accent) 60%, var(--text)); }
</style>

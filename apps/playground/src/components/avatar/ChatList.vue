<script setup lang="ts">
/** A chat-list panel (search pill + rows), like the conversation list of a chat app. */
defineProps<{ search: string }>();
</script>

<template>
  <div class="list">
    <div class="search" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></svg>
      {{ search }}
    </div>
    <div class="rows"><slot /></div>
    <div v-if="$slots.footer" class="footer"><slot name="footer" /></div>
  </div>
</template>

<style scoped>
.list {
  border: 1px solid var(--border); border-radius: var(--radius-xl); background: var(--surface);
  padding: 10px; box-shadow: var(--shadow); min-width: 0;
}
.search {
  height: 42px; margin: 2px 2px 10px; border-radius: 999px; background: var(--surface-2);
  display: flex; align-items: center; gap: 8px; padding: 0 16px; color: var(--text-3); font-size: 14px;
}
.search svg { width: 16px; height: 16px; }
.rows { display: grid; gap: 2px; }
.footer { padding: 10px 14px 6px; border-top: 1px solid var(--border); margin-top: 8px; }
</style>

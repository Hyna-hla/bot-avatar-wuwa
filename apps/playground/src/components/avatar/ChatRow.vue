<script setup lang="ts">
/**
 * A chat-list row: avatar, name, time and a one-line preview. The row is a `data-bot-zone`,
 * so a <BotAvatar> inside it (track="hover") looks at the pointer while it's over the row.
 */
withDefaults(defineProps<{ name: string; text?: string; time?: string; verified?: boolean; pinned?: boolean; zone?: boolean; size?: 'md' | 'sm' }>(), {
  zone: true,
  size: 'md',
});
defineEmits<{ select: [] }>();
</script>

<template>
  <div class="row" :class="size" :data-bot-zone="zone ? '' : undefined" tabindex="0" @click="$emit('select')" @keydown.enter="$emit('select')">
    <div class="av"><slot name="avatar" /></div>
    <div class="meta">
      <div class="line">
        <span class="name">{{ name }}</span>
        <svg v-if="verified" class="star" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" /></svg>
        <span v-if="time" class="time">{{ time }}</span>
      </div>
      <div v-if="text || pinned" class="line">
        <span class="text">{{ text }}</span>
        <svg v-if="pinned" class="pin" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" /></svg>
      </div>
    </div>
  </div>
</template>

<style scoped>
.row {
  display: flex; align-items: center; gap: 14px; padding: 11px 14px 11px 12px; border-radius: var(--radius-lg);
  cursor: default; transition: background-color 0.15s; outline: none;
}
.row:hover, .row:focus-visible { background: var(--surface-2); }
.av { flex: none; width: 50px; display: grid; }
.av :deep(bot-avatar), .av :deep(.emoji) { width: 50px; }
.sm .av, .sm .av :deep(bot-avatar), .sm .av :deep(.emoji) { width: 40px; }
.meta { flex: 1; min-width: 0; display: grid; gap: 2px; }
.line { display: flex; align-items: center; gap: 7px; min-width: 0; }
.name { font-weight: 650; font-size: 16px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sm .name { font-size: 15px; }
.star { width: 16px; height: 16px; flex: none; color: var(--accent); }
.time { margin-left: auto; padding-left: 8px; color: var(--text-3); font-size: 13px; white-space: nowrap; }
.text { flex: 1; min-width: 0; color: var(--text-2); font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pin { width: 14px; height: 14px; flex: none; color: var(--text-3); }
</style>

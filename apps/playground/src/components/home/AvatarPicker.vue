<script setup lang="ts">
import type { DemoAvatar } from '../../lib/avatars';

/** Pick one of the demo avatars; each choice shows the avatar itself, small. */
defineProps<{ avatars: DemoAvatar[]; label: string }>();
const model = defineModel<string>({ required: true });
</script>

<template>
  <div class="picker" role="radiogroup" :aria-label="label">
    <button
      v-for="a in avatars" :key="a.id" type="button" role="radio" :aria-checked="model === a.id"
      :class="{ on: model === a.id }" data-bot-zone @click="model = a.id"
    >
      <BotAvatar v-bind="a.bind" />
      <span>{{ a.name }}</span>
    </button>
  </div>
</template>

<style scoped>
.picker { display: flex; flex-wrap: wrap; gap: 8px; }
button {
  display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px 0 6px; max-width: 180px;
  border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--text-2);
  font: inherit; font-size: 13.5px; font-weight: 550; cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s, color 0.15s;
}
button:hover { border-color: var(--border-strong); color: var(--text); }
button.on { border-color: var(--brand); background: var(--brand-soft); color: var(--text); }
button :deep(bot-avatar) { width: 28px; flex: none; }
span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>

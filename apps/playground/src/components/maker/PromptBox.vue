<script setup lang="ts">
import { ref } from 'vue';
import CopyButton from '../ui/CopyButton.vue';
import Icon from '../ui/Icon.vue';
import { t } from '../../i18n';

/** A prompt to copy, with a smooth animated drawer to peek at its text without shifting the button. */
withDefaults(
  defineProps<{ text: string; label: string; size?: 'sm' | 'md'; variant?: 'primary' | 'secondary' | 'soft'; spread?: boolean }>(),
  { size: 'md', variant: 'primary', spread: false },
);

const open = ref(false);
</script>

<template>
  <div class="prompt">
    <div class="bar" :class="{ spread }">
      <CopyButton :text="text" :label="label" :variant="variant" :size="size" />
      <button type="button" class="toggle" :aria-expanded="open" @click="open = !open">
        <Icon name="chevron-right" :size="14" class="chev" :class="{ open }" />
        <span>{{ t('maker.step1.view') }}</span>
      </button>
    </div>
    <div class="drawer" :class="{ open }" :aria-hidden="!open">
      <div class="drawer-inner">
        <pre>{{ text }}</pre>
      </div>
    </div>
  </div>
</template>

<style scoped>
.prompt { display: grid; }
.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.bar.spread { justify-content: space-between; }
.toggle {
  display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 10px;
  border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent;
  color: var(--text-3); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer;
  user-select: none; white-space: nowrap;
  transition: color 0.15s, background-color 0.15s, border-color 0.15s;
}
.toggle:hover { color: var(--text); background: var(--surface-2); border-color: var(--border); }
.toggle[aria-expanded='true'] { color: var(--text-2); background: var(--surface-2); }
.chev {
  opacity: 0; transform: translateX(-2px);
  transition: opacity 0.16s ease, transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
}
.toggle:hover .chev, .toggle:focus-visible .chev { opacity: 1; transform: translateX(0); }
.chev.open, .toggle:hover .chev.open, .toggle:focus-visible .chev.open { opacity: 1; transform: rotate(90deg); }

.drawer {
  display: grid; grid-template-rows: 0fr; opacity: 0;
  transition: grid-template-rows 0.26s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}
.drawer.open { grid-template-rows: 1fr; opacity: 1; }
.drawer-inner { overflow: hidden; }

pre {
  margin: 10px 0 0; padding: 14px 16px; max-height: 280px; overflow: auto; white-space: pre-wrap;
  background: var(--code-bg); border: 1px solid var(--border); border-radius: var(--radius);
  font-size: 12.5px; line-height: 1.6; color: var(--code-text);
}

@media (prefers-reduced-motion: reduce) {
  .chev, .drawer { transition: none; }
}
</style>

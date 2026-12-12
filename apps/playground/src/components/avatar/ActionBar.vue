<script setup lang="ts">
import { ref } from 'vue';
import type { AvatarAction } from '@bot-avatar/core';
import { ACTIONS } from '../../lib/avatars';
import { t } from '../../i18n';

/** Expressive action bar with tactile glyph badges & active playing state. */
const props = defineProps<{ target: { play(a: AvatarAction): unknown } | null; center?: boolean }>();

const GLYPHS: Partial<Record<AvatarAction, string>> = {
  wink: '😉',
  starry: '✦',
  happy: '^^',
  cheer: '♪',
  greet: '👋',
  curious: '?',
  shy: '//',
  surprised: '!',
  dizzy: '><',
  doze: 'zZ',
  nod: '↓',
  shake: '↔',
  angry: '💢',
  blink: '◡',
};

const active = ref<AvatarAction | null>(null);
let clearTimer = 0;

function trigger(a: AvatarAction) {
  active.value = a;
  clearTimeout(clearTimer);
  const p = props.target?.play(a);
  if (p && typeof (p as Promise<void>).finally === 'function') {
    (p as Promise<void>).finally(() => {
      if (active.value === a) active.value = null;
    });
  } else {
    clearTimer = window.setTimeout(() => {
      if (active.value === a) active.value = null;
    }, 1200);
  }
}
</script>

<template>
  <div class="acts" :class="{ center }" role="group" :aria-label="t('common.actions')">
    <button
      v-for="a in ACTIONS"
      :key="a"
      type="button"
      class="act-chip"
      :class="{ playing: active === a }"
      @click="trigger(a)"
    >
      <span v-if="GLYPHS[a]" class="glyph" aria-hidden="true">{{ GLYPHS[a] }}</span>
      <span>{{ t(`common.action.${a}`) }}</span>
    </button>
  </div>
</template>

<style scoped>
.acts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-width: 560px;
}
.center {
  justify-content: center;
}
.act-chip {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-2);
  font: inherit;
  font-size: 12.5px;
  font-weight: 560;
  cursor: pointer;
  transition:
    transform 140ms var(--ease-out),
    border-color 140ms var(--ease-out),
    background-color 140ms var(--ease-out),
    color 140ms var(--ease-out);
}
:global(.bg-dark) .act-chip {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.12);
  color: rgba(242, 245, 255, 0.86);
}
:global(.bg-light) .act-chip {
  background: rgba(255, 255, 255, 0.82);
  border-color: rgba(20, 24, 38, 0.12);
  color: #252936;
}
@media (hover: hover) and (pointer: fine) {
  .act-chip:hover {
    border-color: var(--brand);
    color: var(--text);
    transform: translateY(-1px);
  }
  :global(.bg-dark) .act-chip:hover {
    border-color: rgba(165, 150, 255, 0.72);
    background: rgba(149, 131, 255, 0.18);
    color: #ffffff;
  }
}
.act-chip:active {
  transform: scale(0.96);
}
.act-chip.playing {
  border-color: var(--brand);
  background: var(--brand-soft);
  color: var(--text);
}
:global(.bg-dark) .act-chip.playing {
  border-color: #a796ff;
  background: rgba(149, 131, 255, 0.28);
  color: #ffffff;
}
.glyph {
  font-size: 11px;
  opacity: 0.82;
  font-weight: 700;
}
@media (prefers-reduced-motion: reduce) {
  .act-chip {
    transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
  }
  .act-chip:hover,
  .act-chip:active {
    transform: none;
  }
}
</style>

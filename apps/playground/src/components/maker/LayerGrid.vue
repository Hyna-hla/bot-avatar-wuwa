<script setup lang="ts">
import { t } from '../../i18n';

export type LayerPreviewKey = 'backExtra' | 'back' | 'face' | 'hair' | 'eyes' | 'frontExtra';

/** The layers the maker split the pictures into, on a checkerboard. */
defineProps<{ layers: { key: LayerPreviewKey; src: string }[] }>();
</script>

<template>
  <div id="layers" class="layers" :class="{ six: layers.length > 4 }">
    <figure v-for="l in layers" :key="l.key" :data-layer-key="l.key">
      <img :src="l.src" :alt="t(`maker.layer.${l.key}`)" />
      <figcaption>{{ t(`maker.layer.${l.key}`) }}</figcaption>
    </figure>
  </div>
</template>

<style scoped>
.layers { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.layers.six { grid-template-columns: repeat(3, minmax(0, 1fr)); }
figure { margin: 0; display: grid; gap: 5px; justify-items: center; }
img {
  width: 100%; aspect-ratio: 1; border-radius: var(--radius-sm); border: 1px solid var(--border);
  background: repeating-conic-gradient(var(--checker-a) 0 25%, var(--checker-b) 0 50%) 0 0 / 12px 12px;
}
figcaption { color: var(--text-3); font-size: 12px; text-align: center; }
</style>

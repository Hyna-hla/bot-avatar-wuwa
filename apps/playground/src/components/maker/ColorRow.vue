<script setup lang="ts">
/**
 * One row of the Maker's color card, the same for every color: a label, a swatch, what the
 * color is (detected or picked by hand), then the buttons (default slot). Optional hint below.
 * Two colors (eyes of two colors: left, right) split the swatch down the middle.
 */
import { computed } from 'vue';

const props = defineProps<{ label: string; color: string | [string, string]; status: string; swatchId?: string; statusId?: string }>();
const bg = computed(() => (typeof props.color === 'string' ? props.color : `linear-gradient(90deg, ${props.color[0]} 50%, ${props.color[1]} 50%)`));
const named = computed(() => (typeof props.color === 'string' ? props.color : props.color.join(' / ')));
</script>

<template>
  <div class="row" :class="{ 'has-hint': $slots.hint }">
    <span class="label">{{ label }}</span>
    <span :id="swatchId" class="swatch" :style="{ background: bg }" role="img" :aria-label="`${label}: ${named}`" />
    <span :id="statusId" class="status">{{ status }}</span>
    <span class="actions"><slot /></span>
    <p v-if="$slots.hint" class="hint"><slot name="hint" /></p>
  </div>
</template>

<style scoped>
.row {
  display: grid; align-items: center; gap: 8px 12px;
  grid-template-columns: 6.5em 26px minmax(0, 1fr) auto;
  grid-template-areas: 'label swatch status actions';
}
.row.has-hint {
  grid-template-areas: 'label swatch status actions' '. . hint hint';
}
.label { grid-area: label; font-size: 13.5px; color: var(--text-2); }
.swatch {
  grid-area: swatch; width: 26px; height: 26px; border-radius: 50%;
  border: 1px solid var(--border-strong); box-shadow: var(--shadow-sm);
}
.status { grid-area: status; font-size: 13px; color: var(--text-3); }
.actions { grid-area: actions; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.hint { grid-area: hint; margin: 0; }
/* Phone: the swatch and label on one line, then what it is, the buttons and the hint. */
@media (max-width: 560px) {
  .row {
    grid-template-columns: 26px minmax(0, 1fr);
    grid-template-areas: 'swatch label' '. status' '. actions';
  }
  .row.has-hint {
    grid-template-areas: 'swatch label' '. status' '. actions' '. hint';
  }
  .label { color: var(--text); font-weight: 550; }
  .actions { justify-content: flex-start; }
}
</style>

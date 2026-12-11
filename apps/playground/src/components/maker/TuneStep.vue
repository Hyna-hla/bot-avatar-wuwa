<script setup lang="ts">
import { computed } from 'vue';
import MakerStep from './MakerStep.vue';
import FaceColorField from './FaceColorField.vue';
import EyeColorField from './EyeColorField.vue';
import SkinColorField from './SkinColorField.vue';
import RangeField from '../ui/RangeField.vue';
import SegmentedControl from '../ui/SegmentedControl.vue';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

const m = useMaker();

const eyeStyleOptions = computed(() => [
  { value: 'wuwa' as const, label: t('maker.step3.eyeStyleWuwa') },
  { value: 'solid' as const, label: t('maker.step3.eyeStyleSolid') },
]);
const frontModeOptions = computed(() => [
  { value: 'veil' as const, label: t('maker.step3.frontModeVeil') },
  { value: 'crown' as const, label: t('maker.step3.frontModeCrown') },
]);
</script>

<template>
  <MakerStep id="tune" :n="3" :title="t('maker.step3.title')">
    <div v-if="m.current.value" class="modes">
      <div v-if="m.hasEyes.value" class="mode-field">
        <span class="mode-label">{{ t('maker.step3.eyeStyle') }}</span>
        <SegmentedControl v-model="m.eyeStyle.value" :options="eyeStyleOptions" size="sm" :label="t('maker.step3.eyeStyle')" />
      </div>
      <div v-if="m.hasFrontExtra.value" class="mode-field">
        <span class="mode-label">{{ t('maker.step3.frontMode') }}</span>
        <SegmentedControl v-model="m.frontExtraMode.value" :options="frontModeOptions" size="sm" :label="t('maker.step3.frontMode')" />
      </div>
    </div>
    <div v-if="m.canFaceTint.value || m.canTint.value || m.mode.value === 'classic'" class="colors">
      <FaceColorField v-if="m.canFaceTint.value" />
      <EyeColorField v-if="m.canTint.value" />
      <SkinColorField v-if="m.mode.value === 'classic'" />
    </div>
    <div class="sliders">
      <RangeField
        v-for="tw in m.visibleTweaks.value" :id="'tw-' + tw.key" :key="tw.key" v-model="m.tweaks[tw.key]"
        :label="t(`tweak.${tw.key}`)" :min="tw.min" :max="tw.max" :step="tw.step" :display="tw.fmt(m.tweaks[tw.key])"
      />
    </div>
  </MakerStep>
</template>

<style scoped>
.modes {
  display: flex; flex-wrap: wrap; gap: 16px 24px; padding: 14px 20px;
  border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface);
}
.mode-field { display: grid; gap: 6px; justify-items: start; }
.mode-label { font-size: 12.5px; font-weight: 600; color: var(--text-2); }
.sliders {
  display: grid; gap: 12px; padding: 18px 20px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface);
}
.colors { display: grid; gap: 14px; padding: 16px 20px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); }
@media (max-width: 420px) {
  .modes, .sliders, .colors { padding: 14px; }
}
</style>

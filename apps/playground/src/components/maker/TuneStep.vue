<script setup lang="ts">
import MakerStep from './MakerStep.vue';
import FaceColorField from './FaceColorField.vue';
import EyeColorField from './EyeColorField.vue';
import SkinColorField from './SkinColorField.vue';
import RangeField from '../ui/RangeField.vue';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

const m = useMaker();
</script>

<template>
  <MakerStep id="tune" :n="3" :title="t('maker.step3.title')">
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
.sliders {
  display: grid; gap: 12px; padding: 18px 20px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface);
}
.colors { display: grid; gap: 14px; padding: 16px 20px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); }
@media (max-width: 420px) {
  .sliders, .colors { padding: 14px; }
}
</style>

<script setup lang="ts">
import ColorRow from './ColorRow.vue';
import UiButton from '../ui/UiButton.vue';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

/** The skin color the maker split hair and face by; can be picked on picture ①. */
const m = useMaker();
</script>

<template>
  <ColorRow
    :label="t('maker.step3.skinColor')" :color="m.skinCss.value" swatch-id="skinSwatch" status-id="skinText"
    :status="m.current.value?.skin ? t('maker.step3.skinManual') : t('maker.step3.skinAuto')"
  >
    <UiButton id="pickSkin" size="sm" :variant="m.picking.value ? 'soft' : 'secondary'" icon="pipette" :pressed="m.picking.value" @click="m.picking.value = !m.picking.value">
      {{ m.picking.value ? t('maker.step3.picking') : t('maker.step3.pick') }}
    </UiButton>
    <UiButton v-if="m.current.value?.skin" id="autoSkin" size="sm" variant="ghost" @click="m.autoSkin">{{ t('maker.step3.reset') }}</UiButton>
    <template #hint>{{ t('maker.step3.skinHint') }}</template>
  </ColorRow>
</template>

<script setup lang="ts">
import ColorRow from './ColorRow.vue';
import UiButton from '../ui/UiButton.vue';
import { toHex, useMaker } from '../../composables/maker';
import { t } from '../../i18n';

/**
 * The eye color: the character's own (detected) or one picked by hand. Eyes of two colors
 * (or split by hand) get one picker per eye, left and right as on the picture.
 */
const m = useMaker();
const hex = (e: 0 | 1) => toHex(m.eyeShown.value[e]);
const pick = (ev: Event, e?: 0 | 1) => m.setEyeHex((ev.target as HTMLInputElement).value, e);
</script>

<template>
  <ColorRow
    :label="t('maker.step3.eyeColor')" :color="m.eyeSplit.value ? [hex(0), hex(1)] : hex(0)"
    :status="m.eyePicked.value ? t('maker.step3.eyeManual') : m.twoEyes.value ? t('maker.step3.eyeAutoTwo') : t('maker.step3.eyeAuto')"
  >
    <!-- the browser's own color picker, opened by the button around it -->
    <template v-if="m.eyeSplit.value">
      <UiButton v-for="e in [0, 1] as const" :key="e" label size="sm" icon="palette" class="pickEye" :title="t(e ? 'maker.step3.eyeRightTip' : 'maker.step3.eyeLeftTip')">
        {{ t(e ? 'maker.step3.eyeRight' : 'maker.step3.eyeLeft') }}<input :id="e ? 'eyeColorR' : 'eyeColorL'" type="color" :value="hex(e)" @input="pick($event, e)" />
      </UiButton>
    </template>
    <template v-else>
      <UiButton label size="sm" icon="palette" class="pickEye">
        {{ t('maker.step3.eyePick') }}<input id="eyeColor" type="color" :value="hex(0)" @input="pick($event)" />
      </UiButton>
    </template>
    <UiButton v-if="m.eyeCanReset.value" id="autoEye" size="sm" variant="ghost" @click="m.eyeTint.value = null">{{ t('maker.step3.reset') }}</UiButton>
  </ColorRow>
</template>

<style scoped>
.pickEye { position: relative; }
.pickEye:has(input:focus-visible) { outline: 2px solid var(--brand); outline-offset: 2px; }
/* Invisible but laid out over the button, so the picker opens right there. */
.pickEye input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; pointer-events: none; }
</style>

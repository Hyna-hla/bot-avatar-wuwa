<script setup lang="ts">
import ColorRow from './ColorRow.vue';
import UiButton from '../ui/UiButton.vue';
import { toHex, useMaker } from '../../composables/maker';
import { t } from '../../i18n';

/** Face skin color: original detected skin, or hand-picked to recolor the face live. */
const m = useMaker();
const pick = (ev: Event) => m.setFaceHex((ev.target as HTMLInputElement).value);
</script>

<template>
  <ColorRow
    :label="t('maker.step3.faceColor')" :color="toHex(m.faceShown.value)" swatch-id="faceSwatch" status-id="faceText"
    :status="m.facePicked.value ? t('maker.step3.faceManual') : t('maker.step3.faceAuto')"
  >
    <UiButton label size="sm" icon="palette" class="pickFace">
      {{ t('maker.step3.facePick') }}<input id="faceColor" type="color" :value="toHex(m.faceShown.value)" @input="pick" />
    </UiButton>
    <UiButton v-if="m.facePicked.value" id="autoFace" size="sm" variant="ghost" @click="m.faceTint.value = null">{{ t('maker.step3.reset') }}</UiButton>
  </ColorRow>
</template>

<style scoped>
.pickFace { position: relative; }
.pickFace:has(input:focus-visible) { outline: 2px solid var(--brand); outline-offset: 2px; }
.pickFace input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; pointer-events: none; }
</style>

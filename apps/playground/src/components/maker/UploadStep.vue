<script setup lang="ts">
import MakerStep from './MakerStep.vue';
import DropZone from './DropZone.vue';
import UiButton from '../ui/UiButton.vue';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

const m = useMaker();
</script>

<template>
  <MakerStep :n="2" :title="t('maker.step2.title')">
    <div class="drops">
      <DropZone
        data-slot="front" :file="m.files.front" :tag="t('maker.step2.frontTag')" :title="t('maker.step2.front')" :picking="m.picking.value"
        @file="m.setFile('front', $event)" @color="m.pickedSkin"
      />
      <DropZone data-slot="nofront" :file="m.files.nofront" :tag="t('maker.step2.nofrontTag')" :title="t('maker.step2.nofront')" @file="m.setFile('nofront', $event)" />
      <DropZone
        data-slot="recolor" :file="m.files.recolor" :tag="t('maker.step2.recolorTag')" :title="t('maker.step2.recolor')" clearable
        @file="m.setFile('recolor', $event)" @clear="m.setFile('recolor', null)"
      />
    </div>
    <div class="actions">
      <UiButton id="build" variant="primary" icon="sparkles" :disabled="!m.canBuild.value || m.building.value" @click="m.build()">{{ t('maker.step2.build') }}</UiButton>
      <span v-if="m.stale.value && !m.building.value" id="status" class="hint" role="status">{{ t(m.current.value ? 'maker.step2.changed' : 'maker.step2.ready') }}</span>
      <span v-else id="status" :class="{ error: m.status.value.error, busy: m.building.value }" role="status">{{ m.statusText.value }}</span>
    </div>
    <ul v-if="m.notesText.value.length" id="notes" class="notes">
      <li v-for="n in m.notesText.value" :key="n">{{ n }}</li>
    </ul>
  </MakerStep>
</template>

<style scoped>
.drops { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; max-width: 800px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
#status { color: var(--text-3); font-size: 13.5px; }
#status.busy, #status.hint { color: var(--brand-text); }
#status.error { color: var(--danger); }
.notes {
  margin: 0; padding: 12px 16px 12px 32px; display: grid; gap: 4px; font-size: 13px;
  color: color-mix(in srgb, var(--accent) 55%, var(--text)); border-radius: var(--radius);
  background: color-mix(in srgb, var(--accent) 10%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
}
@media (max-width: 560px) { .drops { grid-template-columns: 1fr 1fr; } }
@media (max-width: 420px) { .drops { gap: 8px; } }
</style>

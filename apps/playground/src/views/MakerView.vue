<script setup lang="ts">
import { computed } from 'vue';
import NewPromptStep from '../components/maker/NewPromptStep.vue';
import NewUploadStep from '../components/maker/NewUploadStep.vue';
import PromptStep from '../components/maker/PromptStep.vue';
import UploadStep from '../components/maker/UploadStep.vue';
import TuneStep from '../components/maker/TuneStep.vue';
import SaveStep from '../components/maker/SaveStep.vue';
import SavedAvatars from '../components/maker/SavedAvatars.vue';
import MakerPreview from '../components/maker/MakerPreview.vue';
import SectionHeading from '../components/ui/SectionHeading.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import UiButton from '../components/ui/UiButton.vue';
import { createMaker, provideMaker, type MakerMode } from '../composables/maker';
import { t } from '../i18n';

const maker = createMaker('svg');
provideMaker(maker);

const modeOptions = computed<{ value: MakerMode; label: string }[]>(() => [
  { value: 'svg', label: t('maker.modeSvg') },
  { value: 'classic', label: t('maker.modeClassic') },
]);
</script>

<template>
  <div class="container page">
    <SectionHeading
      tag="h1" :eyebrow="t('maker.eyebrow')" :title="t('maker.title')"
      :lead="t(maker.mode.value === 'svg' ? 'newMaker.lead' : 'maker.lead')"
    >
      <div class="meta">
        <SegmentedControl v-model="maker.mode.value" :options="modeOptions" :label="t('maker.modeLabel')" />
        <UiButton to="/docs/maker" size="sm" variant="ghost" icon="book" icon-right="arrow-right">{{ t('maker.docs') }}</UiButton>
      </div>
    </SectionHeading>

    <div class="layout">
      <div class="steps">
        <template v-if="maker.mode.value === 'svg'">
          <NewPromptStep />
          <NewUploadStep />
        </template>
        <template v-else>
          <PromptStep />
          <UploadStep />
        </template>
        <template v-if="maker.current.value">
          <TuneStep />
          <SaveStep />
        </template>
        <SavedAvatars />
      </div>
      <MakerPreview />
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 48px; padding-bottom: 64px; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 8px; }
.layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 380px); gap: 48px; align-items: start; margin-top: 40px; }
.steps { min-width: 0; display: grid; }
.steps > :deep(.card) { margin-top: 4px; }
@media (max-width: 960px) {
  .page { padding-top: 32px; }
  .layout { grid-template-columns: minmax(0, 1fr); gap: 32px; margin-top: 28px; }
  .layout > :deep(.preview) { order: -1; }
}
</style>

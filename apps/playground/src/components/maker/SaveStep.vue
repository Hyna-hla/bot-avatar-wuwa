<script setup lang="ts">
import MakerStep from './MakerStep.vue';
import UiButton from '../ui/UiButton.vue';
import CodeBlock from '../ui/CodeBlock.vue';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

const m = useMaker();
</script>

<template>
  <MakerStep id="saveCard" :n="4" :title="t('maker.step4.title')">
    <div class="actions">
      <input id="name" v-model="m.name.value" type="text" :placeholder="t('maker.step4.name')" maxlength="40" />
      <UiButton id="save" variant="primary" icon="check" @click="m.save">{{ t('maker.step4.save') }}</UiButton>
      <UiButton id="download" icon="download" @click="m.download">{{ t('maker.step4.download') }}</UiButton>
    </div>
    <p v-if="m.saveStatusText.value" id="saveStatus" class="status" :class="{ error: m.saveStatus.value.error }" role="status">{{ m.saveStatusText.value }}</p>
    <details class="embed">
      <summary>{{ t('maker.step4.embed') }}</summary>
      <p class="hint" v-html="t('maker.step4.embedHint')" />
      <CodeBlock id="embedCode" :code="m.embedCode.value" lang="html" />
    </details>
  </MakerStep>
</template>

<style scoped>
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
#name { width: 220px; height: 36px; }
.status { font-size: 13.5px; color: var(--success) !important; }
.status.error { color: var(--danger) !important; }
.embed summary { color: var(--text-2); font-size: 13.5px; cursor: pointer; width: max-content; }
.embed summary:hover { color: var(--text); }
.embed[open] { display: grid; gap: 10px; }
@media (max-width: 520px) { #name { width: 100%; } }
</style>

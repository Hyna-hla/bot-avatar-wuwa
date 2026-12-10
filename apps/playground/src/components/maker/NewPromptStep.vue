<script setup lang="ts">
import { prompts } from '@bot-avatar/maker';
import MakerStep from './MakerStep.vue';
import PromptBox from './PromptBox.vue';
import { t } from '../../i18n';
</script>

<template>
  <MakerStep :n="1" :title="t('newMaker.step1.title')">
    <div class="substeps">
      <div class="substep">
        <h3>{{ t('newMaker.step1.sub1Title') }}</h3>
        <p v-html="t('newMaker.step1.sub1Desc')" />
        <PromptBox :text="prompts.svg.front" :label="t('newMaker.step1.copy1')" size="sm" spread />
      </div>

      <div class="substep">
        <h3>{{ t('newMaker.step1.sub2Title') }}</h3>
        <p v-html="t('newMaker.step1.sub2Desc')" />
        <PromptBox :text="prompts.svg.split" :label="t('newMaker.step1.copy2')" size="sm" spread />
      </div>
    </div>
  </MakerStep>
</template>

<style scoped>
.substeps { display: grid; gap: 12px; }
.substep {
  display: grid; gap: 10px; padding: 16px 18px;
  border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface);
}
h3 { font-size: 15px; font-weight: 650; color: var(--text); letter-spacing: -0.01em; }
.substep p { font-size: 13.5px; line-height: 1.6; color: var(--text-2); margin: 0; }

@media (max-width: 480px) {
  .substep { padding: 14px; }
}
</style>

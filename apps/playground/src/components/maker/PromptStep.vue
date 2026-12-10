<script setup lang="ts">
import { prompts } from '@bot-avatar/maker';
import MakerStep from './MakerStep.vue';
import PromptBox from './PromptBox.vue';
import { t } from '../../i18n';
</script>

<template>
  <MakerStep :n="1" :title="t('maker.step1.title')">
    <div class="substeps">
      <div class="substep">
        <h3>{{ t('maker.step1.sub1Title') }}</h3>
        <p v-html="t('maker.step1.intro')" />
        <PromptBox :text="prompts.front" :label="t('maker.step1.copy1')" size="sm" spread />
      </div>

      <div class="substep">
        <h3>{{ t('maker.step1.sub2Title') }}</h3>
        <p v-html="t('maker.step1.then')" />
        <PromptBox :text="prompts.noFrontHair" :label="t('maker.step1.copy2')" size="sm" spread />
      </div>

      <div class="substep optional">
        <h3>{{ t('maker.step1.sub3Title') }}</h3>
        <p v-html="t('maker.step1.optional')" />
        <PromptBox :text="prompts.recolor" :label="t('maker.step1.copy3')" size="sm" variant="secondary" spread />
      </div>
    </div>

    <ul class="tips">
      <li v-html="t('maker.step1.tip1')" />
      <li v-html="t('maker.step1.tip2')" />
      <li v-html="t('maker.step1.tip3')" />
    </ul>
  </MakerStep>
</template>

<style scoped>
.substeps { display: grid; gap: 12px; }
.substep {
  display: grid; gap: 10px; padding: 16px 18px;
  border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface);
}
.substep.optional { background: var(--bg-soft); border-style: dashed; }
h3 { font-size: 15px; font-weight: 650; color: var(--text); letter-spacing: -0.01em; }
.substep p { font-size: 13.5px; line-height: 1.6; color: var(--text-2); margin: 0; }

.tips {
  margin: 0; padding: 13px 16px 13px 34px; display: grid; gap: 6px; font-size: 13px; color: var(--text-2);
  background: var(--bg-soft); border: 1px solid var(--border); border-radius: var(--radius);
}
.tips li::marker { color: var(--brand-text); }

@media (max-width: 480px) {
  .substep { padding: 14px; }
}
</style>

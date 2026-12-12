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
      <UiButton id="qaRun" :disabled="!m.draft.value || m.qaRunning.value" @click="m.runQa">
        {{ m.qaRunning.value ? '质检中…' : '9 宫格质检' }}
      </UiButton>
      <UiButton id="pushDesktop" icon="upload" :disabled="!m.draft.value || m.pushingDesktop.value" @click="m.pushToDesktop">
        {{ m.pushingDesktop.value ? '等待桌面端确认…' : '🚀 推送到桌面桌宠' }}
      </UiButton>
    </div>
    <p v-if="m.saveStatusText.value" id="saveStatus" class="status" :class="{ error: m.saveStatus.value.error }" role="status">{{ m.saveStatusText.value }}</p>
    <p v-if="m.pushStatusText.value" id="pushStatus" class="status push-status" role="status">{{ m.pushStatusText.value }}</p>
    <div v-if="m.qaReport.value" class="qa-panel">
      <p class="qa-summary" :class="{ bad: !m.qaReport.value.ok }">
        {{ m.qaReport.value.ok ? '极限视角质检通过' : '极限视角质检未通过' }}
        · 边界裁切 {{ m.qaReport.value.borderClipPx }}px
        · 下巴暗碗 {{ m.qaReport.value.chinDarkBowlRatio }}
      </p>
      <div class="qa-grid">
        <figure v-for="c in m.qaReport.value.cells" :key="`${c.yaw},${c.pitch}`" :class="{ bad: c.clipPx > 0 }">
          <img :src="c.previewUrl" :alt="`yaw ${c.yaw} pitch ${c.pitch}`" loading="lazy" />
          <figcaption>{{ c.yaw }}° / {{ c.pitch }}°<template v-if="c.clipPx"> · {{ c.clipPx }}px</template></figcaption>
        </figure>
      </div>
    </div>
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
.qa-panel { display: grid; gap: 8px; }
.qa-summary { font-size: 13px; color: var(--success); }
.qa-summary.bad { color: var(--danger); }
.qa-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.qa-grid figure { margin: 0; display: grid; gap: 2px; border: 1px solid var(--border); border-radius: 8px; padding: 4px; background: var(--surface); }
.qa-grid figure.bad { border-color: var(--danger); }
.qa-grid img { width: 100%; aspect-ratio: 1; object-fit: contain; background: repeating-conic-gradient(rgba(128,128,128,0.12) 0% 25%, transparent 0% 50%) 50% / 12px 12px; border-radius: 4px; }
.qa-grid figcaption { font-size: 11px; color: var(--text-3); text-align: center; }
@media (max-width: 520px) { #name { width: 100%; } }
</style>

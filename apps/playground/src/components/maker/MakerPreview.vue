<script setup lang="ts">
import { ref } from 'vue';
import { BotAvatar } from '@bot-avatar/vue';
import AvatarStage from '../avatar/AvatarStage.vue';
import ActionBar from '../avatar/ActionBar.vue';
import ChatRow from '../avatar/ChatRow.vue';
import UiBadge from '../ui/UiBadge.vue';
import LayerGrid from './LayerGrid.vue';
import { rinProps } from '../../lib/rin';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

/** The live preview: big (following the page), in a list row, and the split layers. */
const m = useMaker();
const big = ref<InstanceType<typeof BotAvatar> | null>(null);
</script>

<template>
  <aside class="preview" :aria-label="t('maker.preview.label')">
    <AvatarStage>
      <BotAvatar v-if="m.draft.value" id="big" ref="big" :pack="m.draft.value" track="page" />
      <BotAvatar v-else id="big" ref="big" v-bind="rinProps" track="page" />
      <template #footer>
        <ActionBar :target="big" center />
        <p id="stageText" class="caption">
          <template v-if="!m.current.value">{{ t('maker.preview.sample') }}</template>
          <template v-else>
            {{ m.current.value.name || t('maker.preview.yourAvatar') }}
            <UiBadge v-if="!m.isSaved.value" tone="warn">{{ t('maker.preview.unsaved') }}</UiBadge>
          </template>
        </p>
      </template>
    </AvatarStage>

    <div class="row-card">
      <ChatRow :name="m.displayName.value" :text="t('maker.preview.rowSub')">
        <template #avatar>
          <BotAvatar v-if="m.draft.value" id="small" :pack="m.draft.value" />
          <BotAvatar v-else id="small" v-bind="rinProps" />
        </template>
      </ChatRow>
    </div>

    <div v-if="m.layers.value.length" class="layers-card">
      <h3>{{ t('maker.preview.layers') }}</h3>
      <LayerGrid :layers="m.layers.value" />
    </div>
  </aside>
</template>

<style scoped>
.preview { position: sticky; top: calc(var(--header-h) + 20px); display: grid; gap: 14px; min-width: 0; }
.preview :deep(.stage) { min-height: 0; }
.preview :deep(.content) { padding-top: 36px; }
.preview :deep(#big) { width: min(220px, 56vw); }
.caption { display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--text-3); font-size: 13px; text-align: center; }
.row-card, .layers-card { border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface); padding: 4px; }
.layers-card { padding: 14px; display: grid; gap: 10px; }
h3 { font-size: 13px; font-weight: 650; color: var(--text-2); }
@media (max-width: 960px) {
  .preview { position: static; }
}
</style>

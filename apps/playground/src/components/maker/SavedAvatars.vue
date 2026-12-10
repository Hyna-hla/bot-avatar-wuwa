<script setup lang="ts">
import UiButton from '../ui/UiButton.vue';
import UiCard from '../ui/UiCard.vue';
import { saved } from '../../lib/saved';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

/** The avatars saved in this browser: open one to edit it, delete it, or import a .json. */
const m = useMaker();
function onImport(e: Event) {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  if (f) m.importFile(f);
  input.value = '';
}
</script>

<template>
  <UiCard tag="section" class="saved">
    <header>
      <h2>{{ t('maker.saved.title') }}</h2>
      <UiButton label size="sm" icon="upload">
        {{ t('maker.saved.import') }}<input id="importJson" type="file" accept=".json,application/json" hidden @change="onImport" />
      </UiButton>
    </header>
    <ul id="savedList">
      <li v-if="!saved.length" class="empty">{{ t('maker.saved.empty') }}</li>
      <li v-for="rec in saved" :key="rec.id" data-bot-zone>
        <BotAvatar :pack="rec.pack" />
        <span class="nm">{{ rec.name }}<small>{{ new Date(rec.created).toLocaleDateString() }}</small></span>
        <UiButton size="sm" variant="soft" icon="pencil" @click="m.openRecord(rec)">{{ t('maker.saved.edit') }}</UiButton>
        <UiButton size="sm" variant="danger" icon="trash" @click="m.remove(rec)">{{ t('maker.saved.remove') }}</UiButton>
      </li>
    </ul>
  </UiCard>
</template>

<style scoped>
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
h2 { font-size: 16px; font-weight: 700; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
li { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: var(--radius); }
li:not(.empty):hover { background: var(--surface-2); }
li :deep(bot-avatar) { width: 40px; flex: none; }
.nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.nm small { color: var(--text-3); margin-left: 8px; font-weight: 400; }
.empty { color: var(--text-3); font-size: 13.5px; padding: 6px 0; }
@media (max-width: 420px) {
  li :deep(.btn) { padding: 0 8px; }
}
</style>

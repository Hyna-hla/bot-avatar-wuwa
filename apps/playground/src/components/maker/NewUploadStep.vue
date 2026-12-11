<script setup lang="ts">
import { computed, ref } from 'vue';
import type { SvgLayerRole } from '@bot-avatar/maker';
import MakerStep from './MakerStep.vue';
import Icon from '../ui/Icon.vue';
import { useMaker } from '../../composables/maker';
import { t } from '../../i18n';

const m = useMaker();
const over = ref(false);
const input = ref<HTMLInputElement | null>(null);

const ROLES: { key: SvgLayerRole; label: 'backExtra' | 'back' | 'face' | 'eyes' | 'hair' | 'frontExtra' | 'ignore' }[] = [
  { key: 'backExtra', label: 'backExtra' },
  { key: 'back', label: 'back' },
  { key: 'face', label: 'face' },
  { key: 'eyes', label: 'eyes' },
  { key: 'hair', label: 'hair' },
  { key: 'frontExtra', label: 'frontExtra' },
  { key: 'ignore', label: 'ignore' },
];

// Display top-to-bottom (designer layer panel order: top layer first, bottom layer last)
const displayLayers = computed(() => [...m.svgLayers.value].reverse());

function onChange() {
  const f = input.value?.files?.[0];
  if (f) m.setSvg(f);
  if (input.value) input.value.value = '';
}
function onDrop(e: DragEvent) {
  over.value = false;
  const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type === 'image/svg+xml' || x.name.toLowerCase().endsWith('.svg'));
  if (f) m.setSvg(f);
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  input.value?.click();
}
</script>

<template>
  <MakerStep :n="2" :title="t('newMaker.step2.title')">
    <label
      class="svg-drop" :class="{ over, filled: !!m.svgFile.value }" tabindex="0"
      @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="onDrop" @keydown="onKey"
    >
      <input ref="input" id="svgInput" type="file" accept=".svg,image/svg+xml" hidden @change="onChange" />
      <span class="ic"><Icon :name="m.svgFile.value ? 'layers' : 'upload'" :size="20" /></span>
      <span class="copy">
        <b v-if="m.svgFile.value">{{ m.svgFileName.value }}</b>
        <b v-else>{{ t('newMaker.step2.dropTitle') }}</b>
        <small v-if="m.svgFile.value">{{ t('newMaker.step2.loaded', { n: m.svgLayers.value.length }) }}</small>
        <small v-else>{{ t('newMaker.step2.dropSub') }}</small>
      </span>
      <span v-if="m.svgFile.value" class="replace">{{ t('newMaker.step2.replace') }}</span>
    </label>

    <div v-if="displayLayers.length" class="layer-list">
      <div class="list-head">
        <span>{{ t('newMaker.step2.layersTitle') }}</span>
        <small>{{ t('newMaker.step2.layersHint') }}</small>
      </div>
      <div v-for="l in displayLayers" :key="l.id" class="layer-row" :class="{ ignored: l.role === 'ignore' }" :data-layer-id="l.id">
        <div class="thumb"><img :src="l.src" :alt="l.name" /></div>
        <div class="info">
          <span class="name">{{ l.name }}</span>
          <span class="lid">{{ l.id }}</span>
        </div>
        <div class="roles" role="group" :aria-label="l.name">
          <button
            v-for="r in ROLES" :key="r.key" type="button"
            class="role" :class="{ on: l.role === r.key, dim: r.key === 'ignore' }"
            :aria-pressed="l.role === r.key"
            @click="m.setSvgRole(l.id, r.key)"
          >
            {{ t(`newMaker.role.${r.label}`) }}
          </button>
        </div>
      </div>
    </div>

    <p v-if="m.statusText.value" id="status" :class="{ error: m.status.value.error, busy: m.building.value || m.svgParsing.value }" role="status">
      {{ m.statusText.value }}
    </p>

    <ul v-if="m.notesText.value.length" id="notes" class="notes">
      <li v-for="n in m.notesText.value" :key="n">{{ n }}</li>
    </ul>
  </MakerStep>
</template>

<style scoped>
.svg-drop {
  display: flex; align-items: center; gap: 14px; padding: 18px 20px;
  border: 1.5px dashed var(--border-strong); border-radius: var(--radius-lg);
  background: var(--bg-soft); cursor: pointer; transition: border-color 0.15s, background-color 0.15s;
}
.svg-drop:hover, .svg-drop.over { border-color: var(--brand); background: var(--brand-soft); }
.svg-drop.filled { border-style: solid; border-color: var(--border); background: var(--surface); }
.ic {
  width: 42px; height: 42px; flex: none; display: grid; place-items: center; border-radius: 50%;
  background: var(--surface); border: 1px solid var(--border); color: var(--brand-text);
}
.svg-drop.filled .ic { background: var(--brand-soft); border-color: transparent; }
.copy { display: grid; gap: 2px; min-width: 0; flex: 1; }
.copy b { font-size: 14.5px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.copy small { font-size: 12.5px; color: var(--text-3); }
.replace {
  flex: none; font-size: 12.5px; font-weight: 550; color: var(--brand-text);
  padding: 5px 10px; border-radius: var(--radius-sm); background: var(--brand-soft);
}

.layer-list {
  display: grid; gap: 6px; padding: 12px 14px;
  border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--surface);
}
.list-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; padding: 0 2px 4px; }
.list-head span { font-size: 13px; font-weight: 650; color: var(--text-2); }
.list-head small { font-size: 12px; color: var(--text-3); }

.layer-row {
  display: flex; align-items: center; gap: 12px; padding: 8px 10px;
  border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-soft);
  transition: opacity 0.15s, border-color 0.15s;
}
.layer-row.ignored { opacity: 0.5; }
.thumb {
  width: 46px; height: 46px; flex: none; border-radius: var(--radius-sm); overflow: hidden;
  border: 1px solid var(--border);
  background: repeating-conic-gradient(var(--surface-2) 0 25%, var(--surface) 0 50%) 0 0 / 12px 12px;
}
.thumb img { width: 100%; height: 100%; object-fit: contain; display: block; }
.info { display: grid; gap: 1px; min-width: 0; flex: 1; }
.name { font-size: 13.5px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lid { font-size: 11.5px; color: var(--text-3); font-family: ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.roles { display: flex; flex-wrap: wrap; gap: 4px; flex: none; }
.role {
  padding: 4px 9px; border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface); color: var(--text-2); font: inherit; font-size: 12px; font-weight: 550;
  cursor: pointer; transition: background-color 0.12s, color 0.12s, border-color 0.12s;
}
.role:hover { border-color: var(--border-strong); color: var(--text); }
.role.on { background: var(--brand); border-color: var(--brand); color: #fff; }
.role.on.dim { background: var(--text-3); border-color: var(--text-3); color: #fff; }

#status { margin: 0; color: var(--text-3); font-size: 13.5px; }
#status.busy { color: var(--brand-text); }
#status.error { color: var(--danger); }
.notes {
  margin: 0; padding: 12px 16px 12px 32px; display: grid; gap: 4px; font-size: 13px;
  color: color-mix(in srgb, var(--accent) 55%, var(--text)); border-radius: var(--radius);
  background: color-mix(in srgb, var(--accent) 10%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
}

@media (max-width: 640px) {
  .layer-row { flex-wrap: wrap; }
  .roles { width: 100%; }
}
</style>

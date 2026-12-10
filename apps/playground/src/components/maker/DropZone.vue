<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue';
import Icon from '../ui/Icon.vue';
import { t } from '../../i18n';

/**
 * A picture slot: click to choose, drop a file in, or paste. Can also pick a color off the
 * picture. An optional slot (`clearable`) gets a button to take its picture out again.
 */
const props = defineProps<{ file: Blob | null; tag: string; title: string; picking?: boolean; clearable?: boolean }>();
const emit = defineEmits<{ file: [Blob]; color: [[number, number, number]]; clear: [] }>();

const over = ref(false);
const url = ref('');
const img = ref<HTMLImageElement | null>(null);
const input = ref<HTMLInputElement | null>(null);

watch(
  () => props.file,
  (f) => {
    if (url.value) URL.revokeObjectURL(url.value);
    url.value = f ? URL.createObjectURL(f) : '';
  },
  { immediate: true },
);
onBeforeUnmount(() => url.value && URL.revokeObjectURL(url.value));

function onChange() {
  const f = input.value?.files?.[0];
  if (f) emit('file', f);
  if (input.value) input.value.value = '';
}
function onDrop(e: DragEvent) {
  over.value = false;
  const f = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (f) emit('file', f);
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  input.value?.click();
}

// Skin-color picking: average of a 5×5 patch under the click, in the picture's own pixels.
function onClick(e: MouseEvent) {
  if (!props.picking) return;
  e.preventDefault();
  const im = img.value;
  if (!im || !im.naturalWidth) return;
  const box = im.getBoundingClientRect();
  const s = Math.min(box.width / im.naturalWidth, box.height / im.naturalHeight);
  const x = (e.clientX - box.left - (box.width - im.naturalWidth * s) / 2) / s;
  const y = (e.clientY - box.top - (box.height - im.naturalHeight * s) / 2) / s;
  if (x < 0 || y < 0 || x >= im.naturalWidth || y >= im.naturalHeight) return;
  const c = document.createElement('canvas');
  c.width = c.height = 5;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(im, x - 2, y - 2, 5, 5, 0, 0, 5, 5);
  const d = ctx.getImageData(0, 0, 5, 5).data;
  const avg = [0, 1, 2].map((k) => Math.round([...Array(25)].reduce((a, _, i) => a + d[i * 4 + k], 0) / 25));
  emit('color', avg as [number, number, number]);
}
</script>

<template>
  <label
    class="drop" :class="{ over, filled: !!file, picking }" tabindex="0"
    @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="onDrop" @keydown="onKey" @click="onClick"
  >
    <input ref="input" type="file" accept="image/*" hidden @change="onChange" />
    <img v-show="file" ref="img" :src="url || undefined" alt="" />
    <span class="tag">{{ tag }}</span>
    <button v-if="clearable && file" type="button" class="clear" :aria-label="t('maker.step2.remove')" :title="t('maker.step2.remove')" @click.prevent.stop="emit('clear')">
      <Icon name="x" :size="14" />
    </button>
    <span class="label">
      <span class="ic"><Icon name="upload" :size="18" /></span>
      <b>{{ title }}</b>
    </span>
  </label>
</template>

<style scoped>
.drop {
  position: relative; aspect-ratio: 1; border: 1.5px dashed var(--border-strong); border-radius: var(--radius-lg);
  display: grid; place-items: center; text-align: center; cursor: pointer; overflow: hidden; color: var(--text-3);
  font-size: 14px; background: var(--bg-soft); transition: border-color 0.15s, background-color 0.15s;
}
.drop:hover, .drop.over { border-color: var(--brand); background: var(--brand-soft); }
.drop.filled { border-style: solid; border-color: var(--border); background: var(--surface); }
.drop img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.drop.filled .label { display: none; }
.label { display: grid; justify-items: center; gap: 4px; padding: 12px; }
.ic {
  width: 38px; height: 38px; display: grid; place-items: center; border-radius: 50%; margin-bottom: 6px;
  background: var(--surface); border: 1px solid var(--border); color: var(--text-2);
}
.label b { color: var(--text); font-weight: 600; font-size: 14px; }
.tag {
  position: absolute; left: 8px; top: 8px; font-size: 12px; background: rgba(0, 0, 0, 0.65); color: #fff;
  padding: 2px 8px; border-radius: 999px; display: none;
}
.drop.filled .tag { display: block; }
.clear {
  position: absolute; right: 8px; top: 8px; width: 26px; height: 26px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.65); color: #fff; cursor: pointer;
}
.clear:hover { background: rgba(0, 0, 0, 0.85); }
.clear:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.drop.picking { cursor: crosshair; border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
</style>

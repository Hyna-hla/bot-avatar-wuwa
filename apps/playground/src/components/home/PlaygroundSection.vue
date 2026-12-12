<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AvatarAction, AvatarExpression, AvatarEyeStyle, AvatarPack, AvatarTrack } from '@bot-avatar/core';
import { AvatarStore } from '@bot-avatar/maker';
import { BotAvatar } from '@bot-avatar/vue';
import SectionHeading from '../ui/SectionHeading.vue';
import SegmentedControl from '../ui/SegmentedControl.vue';
import UiSwitch from '../ui/UiSwitch.vue';
import RangeField from '../ui/RangeField.vue';
import CodeBlock from '../ui/CodeBlock.vue';
import UiCard from '../ui/UiCard.vue';
import AvatarStage, { type StageBackdrop } from '../avatar/AvatarStage.vue';
import ActionBar from '../avatar/ActionBar.vue';
import AvatarPicker from './AvatarPicker.vue';
import { ACTIONS, demoAvatars, EXPRESSIONS } from '../../lib/avatars';
import { newId, refreshSaved } from '../../lib/saved';
import { avatarSnippet, type Framework } from '../../lib/snippet';
import { t } from '../../i18n';

const avatarId = ref('shorekeeper');
const expression = ref<AvatarExpression>('neutral');
const eyeStyle = ref<AvatarEyeStyle>('wuwa');
const backdrop = ref<Exclude<StageBackdrop, 'default'>>('dark');
const track = ref<AvatarTrack>('page');
const blink = ref(true);
const size = ref(240);
const fw = ref<Framework>('vue');

const SIZE_PRESETS = [
  { px: 180, key: 'p180' as const },
  { px: 240, key: 'p240' as const },
  { px: 320, key: 'p320' as const },
  { px: 48, key: 'p48' as const },
];

const avatar = computed(() => demoAvatars.value.find((a) => a.id === avatarId.value) ?? demoAvatars.value[0]);
watch(demoAvatars, (list) => {
  if (!list.some((a) => a.id === avatarId.value)) avatarId.value = list[0]?.id ?? 'rin';
});

const el = ref<InstanceType<typeof BotAvatar> | null>(null);
const importInput = ref<HTMLInputElement | null>(null);
let clickIdx = 0;
function onAvatarClick() {
  const order: AvatarAction[] = ['happy', 'curious', 'cheer', 'nod', 'surprised', 'doze', 'shake', 'angry'];
  const act = order[clickIdx % order.length] ?? ACTIONS[0];
  clickIdx++;
  void el.value?.play(act);
}

async function exportCurrentPack() {
  const cur = avatar.value;
  if (!cur) return;
  let packObj: unknown = null;
  const rawPack = cur.bind.pack;
  if (typeof rawPack === 'string') {
    const res = await fetch(rawPack);
    packObj = await res.json();
  } else if (rawPack && typeof rawPack === 'object') {
    packObj = rawPack;
  } else if (cur.bind.src) {
    packObj = {
      format: 'bot-avatar-pack',
      version: 1,
      name: cur.name,
      rig: (window as unknown as { BotAvatar?: { rigs?: Record<string, unknown> } }).BotAvatar?.rigs?.rin ?? {},
      layers: {
        face: cur.bind.src,
        eyes: cur.bind.eyes,
        hair: cur.bind.hair,
        back: cur.bind.back,
      },
    };
  }
  if (!packObj) return;
  const blob = new Blob([JSON.stringify(packObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${cur.id}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const pack = JSON.parse(text) as AvatarPack;
    if (!pack || !pack.rig || !pack.layers?.face) return;
    const id = newId();
    const name = pack.name || file.name.replace(/\.json$/i, '') || 'Custom';
    await AvatarStore.put({
      id,
      name,
      created: new Date().toISOString(),
      pack,
    });
    await refreshSaved();
    avatarId.value = id;
  } catch (err) {
    console.error(err);
  }
}

const expressionOptions = computed(() => EXPRESSIONS.map((e) => ({ value: e, label: t(`common.expression.${e}`) })));
const eyeStyleOptions = computed(() => [
  { value: 'wuwa' as const, label: t('home.play.eyeStyles.wuwa') },
  { value: 'solid' as const, label: t('home.play.eyeStyles.solid') },
]);
const backdropOptions = computed(() => [
  { value: 'checker' as const, label: t('home.play.backdrops.checker') },
  { value: 'dark' as const, label: t('home.play.backdrops.dark') },
  { value: 'light' as const, label: t('home.play.backdrops.light') },
]);
const trackOptions = computed(() => [
  { value: 'page' as const, label: t('home.play.trackPage') },
  { value: 'hover' as const, label: t('home.play.trackHover') },
]);
const fwOptions: { value: Framework; label: string }[] = [
  { value: 'vue', label: 'Vue' },
  { value: 'react', label: 'React' },
  { value: 'html', label: 'HTML' },
];
const code = computed(() =>
  avatarSnippet(fw.value, {
    track: track.value,
    expression: expression.value,
    eyeStyle: eyeStyle.value,
    blink: blink.value,
    size: size.value,
  }),
);
</script>

<template>
  <section id="playground" class="section">
    <div class="container">
      <SectionHeading :title="t('home.play.title')" :lead="t('home.play.lead')" />
      <div class="grid">
        <div class="stage-wrap" :data-bot-zone="track === 'hover' ? '' : undefined" :class="{ zone: track === 'hover' }">
          <AvatarStage tall :backdrop="backdrop">
            <!-- a fresh element per avatar starts with the right textures -->
            <div class="pet-click" role="button" tabindex="0" :aria-label="t('home.play.clickHint')" @click="onAvatarClick" @keydown.enter.prevent="onAvatarClick" @keydown.space.prevent="onAvatarClick">
              <BotAvatar
                :key="avatar.id" ref="el" v-bind="avatar.bind" :track="track" :expression="expression"
                :eye-style="eyeStyle" :blink="blink ? undefined : 'off'" :style="{ width: size + 'px' }"
              />
            </div>
            <template #footer>
              <ActionBar :target="el" center />
              <p class="hint">{{ track === 'hover' ? t('home.play.hoverHint') : t('home.play.clickHint') }}</p>
            </template>
          </AvatarStage>
        </div>

        <UiCard class="controls" pad="lg">
          <div class="field">
            <span class="label">{{ t('home.play.avatar') }}</span>
            <AvatarPicker v-model="avatarId" :avatars="demoAvatars" :label="t('home.play.avatar')" />
            <div class="pack-io">
              <button type="button" class="preset-pill" @click="exportCurrentPack">
                ⬇ {{ t('home.play.exportPack') }}
              </button>
              <button type="button" class="preset-pill" @click="importInput?.click()">
                ⬆ {{ t('home.play.importPack') }}
              </button>
              <input ref="importInput" type="file" accept=".json,application/json" hidden @change="onImportFile" />
            </div>
            <span class="pack-hint">{{ t('home.play.packHint') }}</span>
          </div>
          <div class="row2">
            <div class="field">
              <span class="label">{{ t('home.play.expression') }}</span>
              <SegmentedControl v-model="expression" :options="expressionOptions" :label="t('home.play.expression')" />
            </div>
            <div class="field">
              <span class="label">{{ t('home.play.eyeStyle') }}</span>
              <SegmentedControl v-model="eyeStyle" :options="eyeStyleOptions" :label="t('home.play.eyeStyle')" />
            </div>
          </div>
          <div class="field">
            <span class="label">{{ t('home.play.backdrop') }}</span>
            <SegmentedControl v-model="backdrop" :options="backdropOptions" :label="t('home.play.backdrop')" />
          </div>
          <div class="row2">
            <div class="field">
              <span class="label">{{ t('home.play.track') }}</span>
              <SegmentedControl v-model="track" :options="trackOptions" :label="t('home.play.track')" />
            </div>
            <div class="field switch-col">
              <span class="label">&nbsp;</span>
              <UiSwitch v-model="blink" :label="t('home.play.blink')" />
            </div>
          </div>
          <div class="size-block">
            <div class="size-presets" role="group" :aria-label="t('home.play.size')">
              <button
                v-for="p in SIZE_PRESETS" :key="p.px" type="button"
                class="preset-pill" :class="{ on: size === p.px }" :data-size-preset="p.px"
                :aria-pressed="size === p.px" @click="size = p.px"
              >
                {{ t(`home.play.sizePresets.${p.key}`) }}
              </button>
            </div>
            <RangeField id="pg-size" v-model="size" :label="t('home.play.size')" :min="48" :max="360" :step="4" :display="size + 'px'" />
          </div>
          <div class="code">
            <SegmentedControl v-model="fw" :options="fwOptions" size="sm" label="Framework" />
            <CodeBlock :code="code" :lang="fw === 'react' ? 'jsx' : fw" />
            <p class="note" v-html="t('home.play.note')" />
          </div>
        </UiCard>
      </div>
    </div>
  </section>
</template>

<style scoped>
.section { padding: 64px 0; }
.grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; margin-top: 36px; align-items: stretch; }
.stage-wrap { display: grid; border-radius: var(--radius-xl); transition: box-shadow 0.2s; }
.stage-wrap.zone { box-shadow: 0 0 0 2px var(--brand-line); }
.stage-wrap :deep(.stage) { height: 100%; }
.stage-wrap :deep(bot-avatar) { max-width: 70vw; }
.pet-click { cursor: pointer; display: inline-grid; place-items: center; border-radius: 50%; outline: none; }
.pet-click:focus-visible { box-shadow: 0 0 0 2px var(--brand); }
.hint { color: var(--text-3); font-size: 12.5px; }
:deep(.bg-dark) .hint { color: rgba(233, 236, 245, 0.72); }
:deep(.bg-light) .hint { color: rgba(28, 32, 43, 0.68); }
.controls { display: grid; gap: 20px; align-content: start; }
.field { display: grid; gap: 8px; justify-items: start; min-width: 0; }
.label { font-size: 12.5px; font-weight: 650; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.04em; }
.row2 { display: flex; flex-wrap: wrap; gap: 18px 28px; }
.switch-col { align-self: end; padding-bottom: 6px; }
.size-block { display: grid; gap: 10px; }
.size-presets { display: flex; flex-wrap: wrap; gap: 6px; }
.preset-pill {
  padding: 5px 11px; border-radius: 999px; border: 1px solid var(--border);
  background: var(--surface); color: var(--text-2); font: inherit; font-size: 12px; font-weight: 550;
  cursor: pointer; transition: border-color 0.15s, background-color 0.15s, color 0.15s;
}
.preset-pill:hover { border-color: var(--border-strong); color: var(--text); }
.preset-pill.on { border-color: var(--brand); background: var(--brand-soft); color: var(--text); }
.pack-io { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.pack-hint { font-size: 12px; color: var(--text-3); }
.code { display: grid; gap: 10px; padding-top: 18px; border-top: 1px solid var(--border); }
.note { font-size: 13px; color: var(--text-3); }
@media (max-width: 900px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
}
</style>

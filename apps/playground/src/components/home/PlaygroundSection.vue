<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AvatarExpression, AvatarTrack } from '@bot-avatar/core';
import { BotAvatar } from '@bot-avatar/vue';
import SectionHeading from '../ui/SectionHeading.vue';
import SegmentedControl from '../ui/SegmentedControl.vue';
import UiSwitch from '../ui/UiSwitch.vue';
import RangeField from '../ui/RangeField.vue';
import CodeBlock from '../ui/CodeBlock.vue';
import UiCard from '../ui/UiCard.vue';
import AvatarStage from '../avatar/AvatarStage.vue';
import ActionBar from '../avatar/ActionBar.vue';
import AvatarPicker from './AvatarPicker.vue';
import { demoAvatars, EXPRESSIONS } from '../../lib/avatars';
import { avatarSnippet, type Framework } from '../../lib/snippet';
import { t } from '../../i18n';

const avatarId = ref('rin');
const expression = ref<AvatarExpression>('neutral');
const track = ref<AvatarTrack>('page');
const blink = ref(true);
const size = ref(200);
const fw = ref<Framework>('vue');

const avatar = computed(() => demoAvatars.value.find((a) => a.id === avatarId.value) ?? demoAvatars.value[0]);
// a saved avatar that was deleted in another tab → back to Rin
watch(demoAvatars, (list) => {
  if (!list.some((a) => a.id === avatarId.value)) avatarId.value = 'rin';
});

const el = ref<InstanceType<typeof BotAvatar> | null>(null);
const expressionOptions = computed(() => EXPRESSIONS.map((e) => ({ value: e, label: t(`common.expression.${e}`) })));
const trackOptions = computed(() => [
  { value: 'page' as const, label: t('home.play.trackPage') },
  { value: 'hover' as const, label: t('home.play.trackHover') },
]);
const fwOptions: { value: Framework; label: string }[] = [
  { value: 'vue', label: 'Vue' },
  { value: 'react', label: 'React' },
  { value: 'html', label: 'HTML' },
];
const code = computed(() => avatarSnippet(fw.value, { track: track.value, expression: expression.value, blink: blink.value, size: size.value }));
</script>

<template>
  <section id="playground" class="section">
    <div class="container">
      <SectionHeading :title="t('home.play.title')" :lead="t('home.play.lead')" />
      <div class="grid">
        <div class="stage-wrap" :data-bot-zone="track === 'hover' ? '' : undefined" :class="{ zone: track === 'hover' }">
          <AvatarStage tall>
            <!-- a fresh element per avatar starts with the right textures -->
            <BotAvatar
              :key="avatar.id" ref="el" v-bind="avatar.bind" :track="track" :expression="expression"
              :blink="blink ? undefined : 'off'" :style="{ width: size + 'px' }"
            />
            <template #footer>
              <ActionBar :target="el" center />
              <p v-if="track === 'hover'" class="hint">{{ t('home.play.hoverHint') }}</p>
            </template>
          </AvatarStage>
        </div>

        <UiCard class="controls" pad="lg">
          <div class="field">
            <span class="label">{{ t('home.play.avatar') }}</span>
            <AvatarPicker v-model="avatarId" :avatars="demoAvatars" :label="t('home.play.avatar')" />
          </div>
          <div class="field">
            <span class="label">{{ t('home.play.expression') }}</span>
            <SegmentedControl v-model="expression" :options="expressionOptions" :label="t('home.play.expression')" />
          </div>
          <div class="row2">
            <div class="field">
              <span class="label">{{ t('home.play.track') }}</span>
              <SegmentedControl v-model="track" :options="trackOptions" :label="t('home.play.track')" />
            </div>
            <div class="field">
              <span class="label">&nbsp;</span>
              <UiSwitch v-model="blink" :label="t('home.play.blink')" />
            </div>
          </div>
          <RangeField id="pg-size" v-model="size" :label="t('home.play.size')" :min="48" :max="260" :step="4" :display="size + 'px'" />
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
.hint { color: var(--text-3); font-size: 12.5px; }
.controls { display: grid; gap: 22px; align-content: start; }
.field { display: grid; gap: 8px; justify-items: start; min-width: 0; }
.label { font-size: 12.5px; font-weight: 650; color: var(--text-3); text-transform: uppercase; letter-spacing: 0.04em; }
.row2 { display: flex; flex-wrap: wrap; gap: 22px 32px; }
.row2 .field:last-child { align-self: end; padding-bottom: 6px; }
.code { display: grid; gap: 10px; padding-top: 18px; border-top: 1px solid var(--border); }
.note { font-size: 13px; color: var(--text-3); }
@media (max-width: 900px) {
  .grid { grid-template-columns: minmax(0, 1fr); }
}
</style>

<script setup lang="ts">
import SectionHeading from '../ui/SectionHeading.vue';
import UiButton from '../ui/UiButton.vue';
import ChatList from '../avatar/ChatList.vue';
import ChatRow from '../avatar/ChatRow.vue';
import { rinProps } from '../../lib/rin';
import { nadeshiko } from '../../lib/avatars';
import { saved } from '../../lib/saved';
import { ago, t } from '../../i18n';
</script>

<template>
  <section class="section">
    <div class="container grid">
      <div class="text">
        <SectionHeading :title="t('home.list.title')" :lead="t('home.list.lead')" />
        <p class="lead2">{{ t('home.list.lead2') }}</p>
        <UiButton to="/maker" variant="ghost" icon="wand" icon-right="arrow-right">{{ t('home.list.make') }}</UiButton>
      </div>

      <ChatList :search="t('home.list.search')">
        <ChatRow :name="t('home.list.rows.rin.name')" :text="t('home.list.rows.rin.text')" :time="t('home.list.rows.rin.time')" verified pinned>
          <template #avatar><BotAvatar v-bind="rinProps" /></template>
        </ChatRow>
        <ChatRow :name="t('home.list.rows.weather.name')" :text="t('home.list.rows.weather.text')" :time="t('home.list.rows.weather.time')">
          <template #avatar><BotAvatar v-bind="rinProps" /></template>
        </ChatRow>
        <ChatRow :name="t('home.list.rows.nadeshiko.name')" :text="t('home.list.rows.nadeshiko.text')" :time="t('home.list.rows.nadeshiko.time')">
          <template #avatar><BotAvatar v-bind="nadeshiko" /></template>
        </ChatRow>
        <ChatRow :name="t('home.list.rows.club.name')" :text="t('home.list.rows.club.text')" :time="t('home.list.rows.club.time')" :zone="false">
          <template #avatar><span class="emoji">⛺</span></template>
        </ChatRow>
        <ChatRow v-for="rec in saved" :key="rec.id" :name="rec.name" :text="t('home.list.savedPreview')" :time="ago(rec.created)">
          <template #avatar><BotAvatar :pack="rec.pack" /></template>
        </ChatRow>
      </ChatList>
    </div>
  </section>
</template>

<style scoped>
.section { padding: 64px 0; }
.grid { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1fr); gap: 56px; align-items: center; }
.text { display: grid; gap: 18px; justify-items: start; }
.lead2 { color: var(--text-2); font-size: 15px; line-height: 1.7; max-width: 36em; }
.text :deep(.btn) { margin-left: -14px; }
.emoji {
  aspect-ratio: 1; border-radius: 50%; display: grid; place-items: center; font-size: 22px;
  background: linear-gradient(135deg, #8fd19e, #3f9a6b);
}
@media (max-width: 900px) {
  .grid { grid-template-columns: minmax(0, 1fr); gap: 32px; }
}
</style>

<script setup lang="ts">
import type { AvatarAction } from '@bot-avatar/core';
import UiButton from '../ui/UiButton.vue';
import { ACTIONS } from '../../lib/avatars';
import { t } from '../../i18n';

/** One button per built-in action, played on `target` (a <BotAvatar> ref). */
defineProps<{ target: { play(a: AvatarAction): unknown } | null; center?: boolean }>();
</script>

<template>
  <div class="acts" :class="{ center }" role="group" :aria-label="t('common.actions')">
    <UiButton v-for="a in ACTIONS" :key="a" size="sm" variant="soft" @click="target?.play(a)">{{ t(`common.action.${a}`) }}</UiButton>
  </div>
</template>

<style scoped>
.acts { display: flex; flex-wrap: wrap; gap: 6px; }
.center { justify-content: center; }
</style>

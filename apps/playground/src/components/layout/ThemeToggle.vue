<script setup lang="ts">
import { theme, toggleTheme } from '../../composables/theme';
import Icon from '../ui/Icon.vue';
import { t } from '../../i18n';
</script>

<template>
  <button type="button" class="icon-btn" :aria-label="theme === 'dark' ? t('nav.toLight') : t('nav.toDark')" :title="theme === 'dark' ? t('nav.toLight') : t('nav.toDark')" @click="toggleTheme">
    <Icon :name="theme === 'dark' ? 'sun' : 'moon'" :size="17" />
  </button>
</template>

<style scoped>
.icon-btn {
  width: 36px; height: 36px; display: grid; place-items: center; border-radius: var(--radius-sm);
  border: 0; background: transparent; color: var(--text-2); cursor: pointer; transition: background-color 0.15s, color 0.15s;
}
.icon-btn:hover { background: var(--surface-2); color: var(--text); }
</style>

<script setup lang="ts">
import Icon from '../ui/Icon.vue';
import { lang, setLang, t } from '../../i18n';
</script>

<template>
  <button type="button" class="lang" :title="t('nav.lang')" :aria-label="t('nav.lang')" @click="setLang(lang === 'zh' ? 'en' : 'zh')">
    <Icon name="languages" :size="16" />
    <span>{{ t('nav.langShort') }}</span>
  </button>
</template>

<style scoped>
.lang {
  height: 36px; display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; border-radius: var(--radius-sm);
  border: 0; background: transparent; color: var(--text-2); cursor: pointer; font: inherit; font-size: 13px; font-weight: 600;
  transition: background-color 0.15s, color 0.15s;
}
.lang:hover { background: var(--surface-2); color: var(--text); }
</style>

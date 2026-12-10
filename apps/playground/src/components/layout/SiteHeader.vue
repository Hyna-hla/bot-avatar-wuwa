<script setup lang="ts">
import { useRoute } from 'vue-router';
import SiteLogo from './SiteLogo.vue';
import ThemeToggle from './ThemeToggle.vue';
import LangSwitch from './LangSwitch.vue';
import Icon from '../ui/Icon.vue';
import { searchOpen } from '../../composables/search';
import { t } from '../../i18n';

const route = useRoute();
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
</script>

<template>
  <header class="header">
    <div class="inner">
      <SiteLogo />
      <nav class="nav" aria-label="Main">
        <RouterLink to="/docs" :class="{ on: route.path.startsWith('/docs') }">{{ t('nav.docs') }}</RouterLink>
        <RouterLink to="/maker" :class="{ on: route.path === '/maker' }">{{ t('nav.maker') }}</RouterLink>
      </nav>
      <div class="tools">
        <button type="button" class="search" :aria-label="t('nav.search')" @click="searchOpen = true">
          <Icon name="search" :size="15" />
          <span class="label">{{ t('nav.search') }}</span>
          <kbd class="keys">{{ isMac ? '⌘' : 'Ctrl' }} K</kbd>
        </button>
        <LangSwitch />
        <ThemeToggle />
        <a
          class="icon-btn" href="https://github.com/Jaciezyt/bot-avatar" target="_blank" rel="noopener noreferrer"
          aria-label="GitHub" title="GitHub"
        >
          <Icon name="github" :size="17" />
        </a>
      </div>
    </div>
  </header>
</template>

<style scoped>
.header {
  position: sticky; top: 0; z-index: 50; height: var(--header-h);
  background: var(--header-bg); backdrop-filter: saturate(1.6) blur(14px); -webkit-backdrop-filter: saturate(1.6) blur(14px);
  border-bottom: 1px solid var(--border);
}
.inner { height: 100%; max-width: var(--page-w); margin: 0 auto; padding: 0 var(--gutter); display: flex; align-items: center; gap: 28px; }
.nav { display: flex; align-items: center; gap: 4px; }
.nav a {
  white-space: nowrap; padding: 6px 10px; border-radius: var(--radius-sm); font-size: 14px; font-weight: 550; color: var(--text-2);
  transition: color 0.15s, background-color 0.15s;
}
.nav a:hover { color: var(--text); background: var(--surface-2); }
.nav a.on { color: var(--text); }
.tools { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.search {
  display: inline-flex; align-items: center; gap: 8px; height: 34px; min-width: 210px; padding: 0 8px 0 11px; margin-right: 6px;
  border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-soft); color: var(--text-3);
  font: inherit; font-size: 13.5px; cursor: pointer; transition: border-color 0.15s, color 0.15s;
}
.search:hover { border-color: var(--border-strong); color: var(--text-2); }
.search .keys { margin-left: auto; }
.icon-btn {
  width: 36px; height: 36px; display: grid; place-items: center; border-radius: var(--radius-sm);
  color: var(--text-2); transition: background-color 0.15s, color 0.15s;
}
.icon-btn:hover { background: var(--surface-2); color: var(--text); }
@media (max-width: 860px) {
  .search { min-width: 0; padding: 0; width: 36px; justify-content: center; border-color: transparent; background: none; margin: 0; }
  .search .label, .search .keys { display: none; }
  .inner { gap: 14px; }
}
@media (max-width: 440px) {
  .inner { gap: 8px; }
  .nav { gap: 0; }
  .nav a { padding: 6px 7px; }
  .tools :deep(.lang span) { display: none; }
  .tools :deep(.lang) { width: 36px; padding: 0; justify-content: center; }
}
</style>

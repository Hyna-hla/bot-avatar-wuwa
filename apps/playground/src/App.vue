<script setup lang="ts">
import { onMounted } from 'vue';
import { useRoute } from 'vue-router';
import SiteHeader from './components/layout/SiteHeader.vue';
import SiteFooter from './components/layout/SiteFooter.vue';
import SearchDialog from './components/layout/SearchDialog.vue';
import { refreshSaved } from './lib/saved';
import { t } from './i18n';
import './composables/theme';

const route = useRoute();
onMounted(refreshSaved);
const skip = () => document.getElementById('main')?.focus();
</script>

<template>
  <a class="skip-link" href="#main" @click.prevent="skip">{{ t('site.skip') }}</a>
  <SiteHeader />
  <main id="main" tabindex="-1">
    <RouterView />
  </main>
  <SiteFooter v-if="route.name !== 'docs'" />
  <SearchDialog />
</template>

<style scoped>
main { outline: none; min-height: calc(100vh - var(--header-h)); }
</style>

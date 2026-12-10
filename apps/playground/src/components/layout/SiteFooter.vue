<script setup lang="ts">
import SiteLogo from './SiteLogo.vue';
import { docMeta } from '../../lib/docs';
import { lang, t } from '../../i18n';

const docLinks = ['getting-started', 'api', 'expressions', 'how-it-works'];
const projectLinks = ['maker', 'rig', 'development', 'pitfalls'];
const moreLinks = projectLinks.slice(1); // the Maker links to its page instead
const title = (page: string) => docMeta(lang.value, page)?.title ?? page;
</script>

<template>
  <footer class="footer">
    <div class="container inner">
      <div class="brand">
        <SiteLogo />
        <p>{{ t('footer.tagline') }}</p>
        <p class="built">{{ t('maker.privacy') }}</p>
        <p class="built">{{ t('footer.built') }}</p>
      </div>
      <nav class="col" :aria-label="t('footer.docs')">
        <h3>{{ t('footer.docs') }}</h3>
        <RouterLink v-for="p in docLinks" :key="p" :to="`/docs/${p}`">{{ title(p) }}</RouterLink>
      </nav>
      <nav class="col" :aria-label="t('footer.project')">
        <h3>{{ t('footer.project') }}</h3>
        <RouterLink to="/maker">{{ t('nav.maker') }}</RouterLink>
        <RouterLink v-for="p in moreLinks" :key="p" :to="`/docs/${p}`">{{ title(p) }}</RouterLink>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.footer { border-top: 1px solid var(--border); background: var(--bg-soft); margin-top: 40px; }
.inner { display: grid; grid-template-columns: 1.6fr 1fr 1fr; gap: 40px; padding-top: 44px; padding-bottom: 52px; }
.brand { display: grid; gap: 10px; align-content: start; }
.brand p { color: var(--text-2); font-size: 14px; }
.brand .built { color: var(--text-3); font-size: 13px; }
.col { display: grid; gap: 9px; align-content: start; }
.col h3 { font-size: 13px; font-weight: 650; color: var(--text); margin-bottom: 4px; }
.col a { font-size: 14px; color: var(--text-2); width: max-content; max-width: 100%; }
.col a:hover { color: var(--brand-text); }
@media (max-width: 720px) {
  .inner { grid-template-columns: 1fr 1fr; gap: 32px 24px; }
  .brand { grid-column: 1 / -1; }
}
</style>

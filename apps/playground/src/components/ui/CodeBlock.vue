<script setup lang="ts">
import { computed, ref } from 'vue';
import { useCodeCopy } from '../../composables/copy';
import { highlightMarkup } from '../../lib/highlight';

/**
 * A copyable code block. Either `html` from a Markdown snippet (already highlighted at build
 * time, see plugins/markdown.ts) or plain `code` (highlighted here, for generated code).
 */
const props = defineProps<{ html?: string; code?: string; lang?: string }>();

const root = ref<HTMLElement | null>(null);
useCodeCopy(root);
const markup = computed(() => (props.code != null ? highlightMarkup(props.code) : ''));
</script>

<template>
  <div ref="root" class="code-wrap">
    <div v-if="html" v-html="html" />
    <div v-else class="code-block">
      <span v-if="lang" class="code-lang">{{ lang }}</span>
      <button type="button" class="code-copy" data-copy aria-label="Copy">
        <svg class="i-copy" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
        <svg class="i-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </button>
      <pre><code v-html="markup" /></pre>
    </div>
  </div>
</template>

<style scoped>
.code-wrap { min-width: 0; }
</style>

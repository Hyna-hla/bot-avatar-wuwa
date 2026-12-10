<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useCodeCopy } from '../../composables/copy';

/** Rendered Markdown. Links to other docs go through the router; code blocks get copy buttons. */
defineProps<{ html: string }>();
const root = ref<HTMLElement | null>(null);
const router = useRouter();
useCodeCopy(root);

function onClick(e: MouseEvent) {
  const a = (e.target as HTMLElement).closest('a');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const href = a.getAttribute('href') ?? '';
  if (!href.startsWith('#/')) return;
  e.preventDefault();
  const [path, hash] = href.slice(1).split('#');
  router.push({ path, hash: hash ? `#${hash}` : '' });
}
</script>

<template>
  <div ref="root" class="prose" @click="onClick" v-html="html" />
</template>

<script setup lang="ts">
/** The heading block of a page section: a small eyebrow, the title and an optional lead. */
withDefaults(defineProps<{ eyebrow?: string; title: string; lead?: string; center?: boolean; tag?: 'h1' | 'h2' }>(), { tag: 'h2' });
</script>

<template>
  <header class="sh" :class="{ center }">
    <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
    <component :is="tag" class="title">{{ title }}</component>
    <p v-if="lead" class="lead" v-html="lead" />
    <slot />
  </header>
</template>

<style scoped>
.sh { display: grid; gap: 12px; max-width: 680px; }
.center { margin: 0 auto; text-align: center; justify-items: center; }
.eyebrow { font-size: 13px; font-weight: 650; letter-spacing: 0.04em; color: var(--brand-text); text-transform: uppercase; }
.title { font-size: clamp(24px, 2.8vw, 30px); font-weight: 680; letter-spacing: -0.02em; color: var(--text); }
:lang(zh-CN) .title { letter-spacing: -0.005em; }
h1.title { font-size: clamp(28px, 4vw, 42px); font-weight: 720; }
.lead { font-size: 16.5px; line-height: 1.7; color: var(--text-2); }
</style>

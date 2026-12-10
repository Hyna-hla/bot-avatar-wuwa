<script setup lang="ts">
import UiButton from './UiButton.vue';
import { useCopy } from '../../composables/copy';
import { t } from '../../i18n';

/** A button that copies `text`; its label turns into "Copied" for a moment. */
const props = withDefaults(defineProps<{ text: string; label?: string; variant?: 'primary' | 'secondary' | 'soft' | 'ghost'; size?: 'sm' | 'md' }>(), {
  variant: 'secondary',
  size: 'md',
});
const { copied, copy } = useCopy();
</script>

<template>
  <UiButton :variant="variant" :size="size" :icon="copied ? 'check' : 'copy'" @click="copy(props.text)">
    <span aria-live="polite">{{ copied ? t('common.copied') : (label ?? t('common.copy')) }}</span>
  </UiButton>
</template>

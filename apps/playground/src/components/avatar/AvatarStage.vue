<script setup lang="ts">
/** A soft glowing backdrop with a dotted grid, for showing an avatar large. */
withDefaults(defineProps<{ tall?: boolean }>(), {});
</script>

<template>
  <div class="stage" :class="{ tall }">
    <div class="dots" aria-hidden="true" />
    <div class="glow" aria-hidden="true" />
    <div class="content"><slot /></div>
    <div v-if="$slots.footer" class="footer"><slot name="footer" /></div>
  </div>
</template>

<style scoped>
.stage {
  position: relative; isolation: isolate; overflow: hidden; display: grid; grid-template-rows: 1fr auto;
  min-height: 340px; border-radius: var(--radius-xl); border: 1px solid var(--border);
  background: linear-gradient(180deg, var(--bg-soft), var(--surface));
}
.tall { min-height: 440px; }
.dots {
  position: absolute; inset: 0; z-index: -2;
  background-image: radial-gradient(var(--dots) 1px, transparent 1.2px);
  background-size: 18px 18px;
  mask-image: radial-gradient(ellipse 70% 60% at 50% 45%, #000 30%, transparent 75%);
}
.glow {
  position: absolute; z-index: -1; left: 50%; top: 44%; width: 70%; aspect-ratio: 1; translate: -50% -50%;
  background: radial-gradient(circle at 45% 45%, var(--glow), transparent 62%),
    radial-gradient(circle at 62% 62%, var(--glow-2), transparent 55%);
  filter: blur(10px);
}
.content { display: grid; place-items: center; padding: 32px 20px 12px; min-width: 0; }
.footer { padding: 0 16px 18px; display: grid; justify-items: center; gap: 10px; }
</style>

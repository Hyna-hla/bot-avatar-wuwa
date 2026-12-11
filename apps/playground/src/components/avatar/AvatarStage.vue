<script setup lang="ts">
export type StageBackdrop = 'default' | 'checker' | 'dark' | 'light';

/** A desktop-pet preview stage with selectable checkerboard, dark, or light desktop backdrop. */
withDefaults(defineProps<{ tall?: boolean; backdrop?: StageBackdrop }>(), {
  backdrop: 'default',
});
</script>

<template>
  <div class="stage" :class="[{ tall }, `bg-${backdrop}`]" :data-backdrop="backdrop">
    <div v-if="backdrop === 'default'" class="dots" aria-hidden="true" />
    <div v-if="backdrop === 'default'" class="glow" aria-hidden="true" />
    <div class="content"><slot /></div>
    <div v-if="$slots.footer" class="footer"><slot name="footer" /></div>
  </div>
</template>

<style scoped>
.stage {
  position: relative; isolation: isolate; overflow: hidden; display: grid; grid-template-rows: 1fr auto;
  min-height: 340px; border-radius: var(--radius-xl); border: 1px solid var(--border);
  background: linear-gradient(180deg, var(--bg-soft), var(--surface));
  transition: background-color 0.2s, color 0.2s;
}
.tall { min-height: 460px; }
.stage.bg-checker {
  background: repeating-conic-gradient(#d8dce6 0 25%, #f4f6fa 0 50%) 0 0 / 22px 22px;
}
:global([data-theme='dark']) .stage.bg-checker {
  background: repeating-conic-gradient(#1f2430 0 25%, #2a3040 0 50%) 0 0 / 22px 22px;
}
.stage.bg-dark {
  background: radial-gradient(circle at 50% 42%, #23293a 0%, #131620 75%);
  color: #e9ecf5;
}
.stage.bg-light {
  background: radial-gradient(circle at 50% 42%, #ffffff 0%, #e9eef6 80%);
  color: #1c202b;
}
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

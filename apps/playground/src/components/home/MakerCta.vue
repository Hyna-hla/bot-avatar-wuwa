<script setup lang="ts">
import UiButton from '../ui/UiButton.vue';
import Icon from '../ui/Icon.vue';
import { nadeshiko } from '../../lib/avatars';
import back from '../../assets/nadeshiko_back.webp';
import face from '../../assets/nadeshiko_face.webp';
import eyes from '../../assets/nadeshiko_eyes.webp';
import hair from '../../assets/nadeshiko_hair.webp';
import { t } from '../../i18n';

const LAYERS = [
  { key: 'back', src: back },
  { key: 'face', src: face },
  { key: 'eyes', src: eyes },
  { key: 'hair', src: hair },
] as const;
</script>

<template>
  <section class="section">
    <div class="container">
      <div class="band" data-bot-zone>
        <div class="text">
          <h2>{{ t('home.cta.title') }}</h2>
          <p class="lead">{{ t('home.cta.lead') }}</p>
          <ol class="steps">
            <li><span>1</span>{{ t('home.cta.s1') }}</li>
            <li><span>2</span>{{ t('home.cta.s2') }}</li>
            <li><span>3</span>{{ t('home.cta.s3') }}</li>
          </ol>
          <UiButton to="/maker" variant="primary" size="lg" icon="wand" icon-right="arrow-right">{{ t('home.cta.button') }}</UiButton>
        </div>
        <div class="flow" aria-hidden="true">
          <div class="svg-card">
            <div class="svg-head">
              <Icon name="layers" :size="13" />
              <span>nadeshiko.svg</span>
            </div>
            <div class="svg-grid">
              <figure v-for="l in LAYERS" :key="l.key">
                <img :src="l.src" alt="" width="72" height="72" />
              </figure>
            </div>
          </div>
          <Icon name="arrow-right" :size="22" class="arrow" />
          <div class="out"><BotAvatar v-bind="nadeshiko" /></div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.section { padding: 48px 0 72px; }
.band {
  position: relative; overflow: hidden; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1fr) auto;
  gap: 40px; align-items: center; padding: 44px; border-radius: 28px; border: 1px solid var(--brand-line);
  background: linear-gradient(135deg, var(--brand-soft), transparent 60%), var(--surface);
}
.band::after {
  content: ""; position: absolute; right: -10%; top: -40%; width: 60%; aspect-ratio: 1; z-index: -1;
  background: radial-gradient(circle, var(--glow), transparent 65%);
}
.text { display: grid; gap: 16px; justify-items: start; }
h2 { font-size: clamp(24px, 2.8vw, 30px); font-weight: 680; letter-spacing: -0.02em; }
:lang(zh-CN) h2 { letter-spacing: -0.005em; }
.lead { color: var(--text-2); font-size: 16px; }
.steps { list-style: none; margin: 4px 0 10px; padding: 0; display: grid; gap: 10px; }
.steps li { display: flex; align-items: center; gap: 12px; color: var(--text-2); font-size: 14.5px; }
.steps span {
  flex: none; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 700;
  background: var(--surface); color: var(--brand-text); border: 1px solid var(--brand-line);
}
.flow { display: flex; align-items: center; gap: 18px; }
.svg-card {
  display: grid; gap: 8px; padding: 10px; border-radius: var(--radius-lg);
  background: var(--surface); border: 1px solid var(--border-strong); box-shadow: var(--shadow);
}
.svg-head {
  display: flex; align-items: center; gap: 6px; padding: 0 2px;
  font-family: var(--font-mono); font-size: 11.5px; color: var(--text-2);
}
.svg-head :deep(svg) { color: var(--brand-text); }
.svg-grid { display: grid; grid-template-columns: repeat(2, 68px); gap: 6px; }
.svg-grid figure { margin: 0; }
.svg-grid img {
  width: 68px; height: 68px; border-radius: var(--radius-sm); border: 1px solid var(--border); object-fit: contain;
  background: repeating-conic-gradient(var(--checker-a) 0 25%, var(--checker-b) 0 50%) 0 0 / 10px 10px;
}
.arrow { color: var(--brand-text); flex: none; }
.out { width: 132px; display: grid; }
.out :deep(bot-avatar) { width: 132px; }
@media (max-width: 1020px) {
  .band { grid-template-columns: minmax(0, 1fr); }
  .flow { justify-content: center; }
}
@media (max-width: 560px) {
  .band { padding: 28px 20px; }
  .svg-grid { grid-template-columns: repeat(2, 54px); gap: 5px; }
  .svg-grid img { width: 54px; height: 54px; }
  .out, .out :deep(bot-avatar) { width: 96px; }
  .flow { gap: 12px; }
}
</style>

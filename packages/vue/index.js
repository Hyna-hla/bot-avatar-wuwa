// Vue 3 wrapper for <bot-avatar>.
//
//   import { BotAvatar } from '@bot-avatar/vue'
//   import mika from './mika.json'            // a pack made in the playground
//
//   <BotAvatar :pack="mika" track="page" style="width: 200px" @load="..." />
//   <BotAvatar pack="/avatars/mika.json" />   // or a URL (fetched, cached)
//   <BotAvatar :pack="mika" expression="happy" ref="av" />  →  av.value.play('nod')
//
// Or register it globally: app.use(BotAvatarPlugin) → <BotAvatar> everywhere.
// SSR-safe (Nuxt): on the server it renders a plain <bot-avatar> tag; it comes alive in the browser.
import * as Vue from 'vue';
import '@bot-avatar/core';

const { defineComponent, h, ref, watch, onUnmounted, toRaw } = Vue;
const ATTRS = ['track', 'expression', 'blink', 'src', 'eyes', 'hair', 'back', 'fallback'];
const KEBAB_ATTRS = { backExtra: 'back-extra', frontExtra: 'front-extra', eyeStyle: 'eye-style' };
let seq = 0;

const core = () => (typeof window !== 'undefined' ? window.BotAvatar : undefined);
const isPack = (p) => !!p && typeof p === 'object';

export const BotAvatar = defineComponent({
  name: 'BotAvatar',
  props: {
    /** An avatar pack object (from the playground maker / @bot-avatar/maker) or the URL of its .json. */
    pack: { type: [Object, String], default: undefined },
    /** A rig registered with BotAvatar.define(), when not using `pack`. */
    rig: { type: String, default: undefined },
    /** 'hover' (default): follow the pointer inside the closest [data-bot-zone]; 'page': everywhere. */
    track: { type: String, default: undefined },
    /** Freeze the gaze: [yaw, pitch] in degrees or "yaw pitch". */
    pose: { type: [String, Array], default: undefined },
    /** Where it looks while not following the pointer: [yaw, pitch] in degrees or "yaw pitch". */
    idle: { type: [String, Array], default: undefined },
    /** Held expression: 'neutral' (default) | 'happy' | 'angry'. */
    expression: { type: String, default: undefined },
    /** 'off': no idle blinking. */
    blink: { type: String, default: undefined },
    src: { type: String, default: undefined },
    eyes: { type: String, default: undefined },
    hair: { type: String, default: undefined },
    back: { type: String, default: undefined },
    backExtra: { type: String, default: undefined },
    frontExtra: { type: String, default: undefined },
    eyeStyle: { type: String, default: undefined },
    fallback: { type: String, default: undefined },
  },
  emits: ['load'],
  setup(props, { emit, expose }) {
    const id = `bot-avatar-vue-${Vue.useId ? Vue.useId() : ++seq}`;
    const el = ref(null);
    // play('blink' | 'nod' | 'shake' | 'happy' | 'angry' | clip) → Promise, see the element
    const play = (action) => (el.value ? el.value.play(action) : Promise.reject(new Error('bot-avatar: not mounted')));
    expose({ el, play });

    // Register the pack before the element mounts, so it starts with the right rig.
    // Deep: editing the pack's rig in place updates the avatar live (it keeps its pose).
    const define = () => {
      const BA = core();
      if (BA && isPack(props.pack)) BA.define(id, toRaw(props.pack));
    };
    define();
    watch(
      () => props.pack,
      (now, before) => {
        if (isPack(now)) define();
        else if (isPack(before)) core()?.undefine(id);
      },
      { deep: true },
    );
    onUnmounted(() => core()?.undefine(id));

    return () => {
      // '^' = always as an attribute (works the same before and after the element upgrades)
      const attrs = { ref: el, onLoad: (e) => emit('load', e) };
      const rig = isPack(props.pack) ? id : props.rig;
      if (rig) attrs['^rig'] = rig;
      if (typeof props.pack === 'string') attrs['^pack'] = props.pack;
      for (const k of ATTRS) if (props[k] != null) attrs['^' + k] = props[k];
      for (const [prop, attr] of Object.entries(KEBAB_ATTRS)) if (props[prop] != null) attrs['^' + attr] = props[prop];
      for (const k of ['pose', 'idle']) if (props[k] != null) attrs['^' + k] = Array.isArray(props[k]) ? props[k].join(' ') : props[k];
      return h('bot-avatar', attrs);
    };
  },
});

/** Register a pack globally (client only): <BotAvatar rig="id"> / <bot-avatar rig="id">. */
export function defineAvatar(id, pack) {
  core()?.define(id, pack);
}

export const BotAvatarPlugin = {
  install(app) {
    app.component('BotAvatar', BotAvatar);
  },
};

export default BotAvatar;

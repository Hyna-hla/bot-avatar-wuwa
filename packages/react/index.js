'use client';
// React wrapper for <bot-avatar> (React 18 and 19).
//
//   import { BotAvatar } from '@bot-avatar/react'
//   import mika from './mika.json'            // a pack made in the playground
//
//   <BotAvatar pack={mika} track="page" style={{ width: 200 }} onLoad={...} />
//   <BotAvatar pack="/avatars/mika.json" />   // or a URL (fetched, cached)
//   <BotAvatar pack={mika} expression="happy" ref={av} />  →  av.current.play('nod')
//
// The ref is the <bot-avatar> element. SSR-safe (Next.js): this is a client component;
// on the server it renders a plain <bot-avatar> tag that comes alive in the browser.
import { createElement, forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import '@bot-avatar/core';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
const core = () => (typeof window !== 'undefined' ? window.BotAvatar : undefined);

export const BotAvatar = forwardRef(function BotAvatar(
  { pack, rig, track, pose, idle, expression, blink, src, eyes, hair, back, backExtra, frontExtra, eyeStyle, fallback, onLoad, className, ...rest },
  ref,
) {
  const el = useRef(null);
  useImperativeHandle(ref, () => el.current, []);
  const id = 'bot-avatar-react-' + useId();
  const packObj = pack && typeof pack === 'object' ? pack : null;

  // Register the pack before the browser paints; a new pack object updates the avatar in
  // place (it keeps its pose). Unregistered when unmounted or switched to a URL / rig.
  useIsoLayoutEffect(() => {
    if (!packObj) return;
    core()?.define(id, packObj);
    return () => core()?.undefine(id);
  }, [id, packObj]);

  // 'load' fires when the layers are on the GPU. Attached by hand (React 18 doesn't wire
  // events on custom elements), and in a layout effect so the first one isn't missed.
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;
  useIsoLayoutEffect(() => {
    const node = el.current;
    const handler = (e) => onLoadRef.current?.(e);
    node.addEventListener('load', handler);
    return () => node.removeEventListener('load', handler);
  }, []);

  return createElement('bot-avatar', {
    ...rest,
    ref: el,
    class: className, // custom elements take `class` in React 18 and 19
    rig: packObj ? id : rig,
    pack: packObj ? undefined : pack,
    track,
    pose: Array.isArray(pose) ? pose.join(' ') : pose,
    idle: Array.isArray(idle) ? idle.join(' ') : idle,
    expression,
    blink,
    src,
    eyes,
    hair,
    back,
    'back-extra': backExtra,
    'front-extra': frontExtra,
    'eye-style': eyeStyle,
    fallback,
  });
});

/** Register a pack globally (client only): <BotAvatar rig="id" /> / <bot-avatar rig="id">. */
export function defineAvatar(id, pack) {
  core()?.define(id, pack);
}

export default BotAvatar;

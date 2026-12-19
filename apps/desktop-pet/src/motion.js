'use strict';

// Pet clips use the rig's action mixer, so changing gestures blends the previous
// pose out and keeps the eye, hair and accessory physics running.
function createPetMotion(pet, syncRect) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const hover = matchMedia('(hover: hover) and (pointer: fine)');
  const ease = getComputedStyle(document.documentElement).getPropertyValue('--ease-out');
  let flight;
  let frame;
  let peek;
  let expanded = false;
  let history = false;
  let size = 220;

  function play(clip) {
    return pet.play(clip);
  }

  function nudge(strength) {
    if (!reduced.matches) pet.poke(strength);
  }

  function cheek(side) {
    play({ tracks: {
      x: [[0, 0], [0.09, -side * 0.028, 'out'], [0.26, side * 0.009], [0.5, 0]],
      roll: [[0, 0], [0.14, side * 8, 'out'], [0.38, -side * 2], [0.64, 0]],
      lid: [[0, 'from'], [0.08, 0], [0.17, 0], [0.36, 'base', 'out']],
      bend: [[0, 'from'], [0.12, 1], [0.28, 'base']],
    } });
    nudge(0.12);
  }

  function cuddle() {
    play({ tracks: {
      lid: [[0, 'from'], [0.16, 0], [1.3, 0], [1.58, 'base']],
      bend: [[0, 'from'], [0.22, 1], [1.25, 1], [1.45, 'base']],
      pitch: [[0, 0], [0.25, -6, 'out'], [1.2, -4], [1.58, 0]],
      roll: [[0, 0], [0.3, -8], [0.64, 6], [0.96, -5], [1.26, 3], [1.58, 0]],
      x: [[0, 0], [0.3, -0.024], [0.64, 0.02], [0.96, -0.015], [1.26, 0.01], [1.58, 0]],
    } });
    nudge(0.08);
  }

  function snack() {
    play({ tracks: {
      pitch: [[0, 0], [0.19, -7], [0.36, 8], [0.54, 0], [0.68, 6], [0.9, -3], [1.34, 0]],
      lid: [[0, 'from'], [0.18, 1], [0.34, 0], [1, 0], [1.26, 'base']],
      bend: [[0, 'from'], [0.38, 1], [1, 1], [1.18, 'base']],
      sy: [[0, 0], [0.2, 0.03], [0.34, -0.052], [0.5, 0.02], [0.67, -0.035], [0.94, 0, 'outBack']],
      y: [[0, 0], [0.2, 0.025], [0.36, -0.01], [0.51, 0.01], [0.66, -0.006], [0.95, 0]],
    } });
  }

  function pose() {
    let x = innerWidth / 2, y = innerHeight / 2, scale = 1;
    if (peek) {
      const { edge, diameter, along } = peek;
      const side = edge === 'left' || edge === 'right';
      const offset = diameter * (expanded ? 0.40 : side ? 0.25 : edge === 'bottom' ? 0.28 : 0.12);
      x = !side ? along : edge === 'left' ? offset : innerWidth - offset;
      y = side ? along : edge === 'top' ? offset : innerHeight - offset;
      scale = diameter * (expanded ? 1.13 : 1) / size;
    } else if (history) {
      const room = innerHeight - 44 - Math.min(238, innerHeight * 0.55);
      y = room / 2;
      scale = Math.min(1, (room - 12) / size);
    }
    return 'translate(' + (x - innerWidth / 2) + 'px,' + (y - innerHeight / 2) + 'px) scale(' + scale + ')';
  }

  // Only rotate the artwork. Use the same center as the hit silhouette.
  function lean() {
    const direction = peek?.edge === 'left' ? 1 : peek?.edge === 'right' ? -1 : 0;
    const tilt = reduced.matches ? 0 : direction * (expanded ? 9 : 17);
    pet.canvas.style.transform = tilt ? 'rotate(' + tilt + 'deg)' : '';
  }

  function settle() {
    cancelAnimationFrame(frame);
    flight = null;
    pet.style.transform = pose();
    // Resize the backing texture only after changing size, never at each interpolated scale.
    if (pet.tex) pet.resize();
    syncRect();
  }

  function layout(animate, shift, duration = 250) {
    const from = getComputedStyle(pet).transform;
    const to = pose();
    flight?.cancel();
    cancelAnimationFrame(frame);
    pet.style.transform = to;
    lean();
    if (!animate || reduced.matches) return settle();
    const start = new DOMMatrix().translate(shift?.x || 0, shift?.y || 0);
    if (from !== 'none') start.multiplySelf(new DOMMatrix(from));
    flight = pet.animate([{ transform: start.toString() }, { transform: to }], { duration, easing: ease });
    const current = flight;
    flight.onfinish = () => { if (flight === current) settle(); };
    // Send only geometry during transitions. No pixel readback.
    function track() {
      syncRect();
      if (flight) frame = requestAnimationFrame(track);
    }
    track();
  }

  function configure(st) {
    const changed = st.peek?.edge !== peek?.edge || st.peek?.diameter !== peek?.diameter;
    const slid = st.peek?.along !== peek?.along;
    const resized = size !== st.size;
    const wasExpanded = expanded;
    if (changed || st.suspended || st.lockedClickThrough) expanded = false;
    size = st.size;
    peek = st.peek;
    if (changed || slid || resized || st.shift || wasExpanded !== expanded) layout(Boolean(st.shift), st.shift);
  }

  function approach(x, y) {
    if (!peek || !hover.matches || reduced.matches) return;
    const { edge, diameter, along } = peek;
    const dx = x - (edge === 'left' ? 0 : edge === 'right' ? innerWidth : along);
    const dy = y - (edge === 'top' ? 0 : edge === 'bottom' ? innerHeight : along);
    const near = Math.hypot(dx, dy) < diameter * (expanded ? 1.42 : 1.12);
    if (near === expanded) return;
    expanded = near;
    layout(true, null, 180);
  }

  function showHistory(show) {
    if (history === show) return;
    history = show;
    layout(true, null, 180);
  }

  // Fractional DPI rounding can emit a resize during a snap.
  window.addEventListener('resize', () => {
    if (!flight) layout(false);
  });
  pet.canvas.addEventListener('transitionend', syncRect);
  reduced.addEventListener('change', () => { expanded = false; layout(false); });
  return { configure, approach, showHistory, play, nudge, cheek, cuddle, snack };
}

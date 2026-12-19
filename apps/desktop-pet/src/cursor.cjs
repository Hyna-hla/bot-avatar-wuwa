'use strict';

function contains(rect, x, y) {
  return rect && x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}

function hitTest({ mask, rect, zones }, x, y) {
  if (zones.some(zone => contains(zone, x, y))) return true;
  if (!mask || !rect) return false;
  if (rect.sin) {
    const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
    const dx = x - cx, dy = y - cy;
    x = cx + rect.cos * dx + rect.sin * dy;
    y = cy - rect.sin * dx + rect.cos * dy;
  }
  if (!contains(rect, x, y)) return false;
  const col = Math.floor((x - rect.left) * 64 / (rect.right - rect.left));
  const row = Math.floor((y - rect.top) * 64 / (rect.bottom - rect.top));
  return mask[row * 64 + col] === 1;
}

// One OS sample for all windows. Geometry and hit data can change under a stationary pointer.
function createCursorRouter({ position, sendCursor, ignoreMouse, follow, locked, activity }) {
  const windows = new Map();
  let last;
  let lastMove = 0;
  let timer;
  let running = false;

  function ignore(target, entry, value) {
    if (entry.ignored === value) return;
    ignoreMouse(target, value);
    entry.ignored = value;
  }

  function sample(now) {
    const pt = position();
    const moved = !last || last.x !== pt.x || last.y !== pt.y;
    if (moved) {
      last = pt;
      lastMove = now;
      activity(now);
    }
    let nearby = false;
    for (const [target, entry] of windows) {
      if (target.isDestroyed() || target.webContents.isCrashed?.()) continue;
      if (moved || entry.dirty) {
        const b = target.getBounds();
        const x = pt.x - b.x;
        const y = pt.y - b.y;
        const inside = x >= 0 && x < b.width && y >= 0 && y < b.height;
        const hit = inside && !locked() && hitTest(entry, x, y);
        ignore(target, entry, !hit);
        if ((follow() && (moved || entry.refresh)) || inside || entry.inside) {
          sendCursor(target, { x, y, inside, hit });
        }
        entry.inside = inside;
        entry.dirty = entry.refresh = false;
      }
      nearby ||= entry.inside;
    }
    return nearby || now - lastMove < 500 ? 16 : 80;
  }

  function tick() {
    timer = setTimeout(tick, sample(Date.now()));
  }

  function start() {
    if (running) return;
    running = true;
    invalidate();
    tick();
  }

  function stop() {
    running = false;
    clearTimeout(timer);
  }

  function invalidate(target) {
    for (const [window, entry] of windows) {
      if (!target || window === target) entry.dirty = entry.refresh = true;
    }
  }

  function attach(target) {
    const entry = { zones: [], dirty: true, refresh: true };
    windows.set(target, entry);
    ignore(target, entry, true);
    target.on('move', () => invalidate(target));
    target.on('resize', () => invalidate(target));
    target.once('closed', () => windows.delete(target));
  }

  function reset(target) {
    const entry = windows.get(target);
    if (!entry || target.isDestroyed()) return;
    entry.mask = null;
    entry.zones = [];
    ignore(target, entry, true);
    invalidate(target);
  }

  function setMask(target, data) {
    const entry = windows.get(target);
    if (!entry) return;
    entry.mask = data?.mask?.length === 4096 ? data.mask : null;
    entry.rect = data?.rect;
    entry.dirty = true;
  }

  function moveMask(target, rect) {
    const entry = windows.get(target);
    if (!entry?.mask) return;
    entry.rect = rect;
    entry.dirty = true;
  }

  function setZones(target, zones) {
    const entry = windows.get(target);
    if (!entry || !Array.isArray(zones)) return;
    entry.zones = zones.slice(0, 3);
    entry.dirty = true;
  }

  return { attach, reset, start, stop, invalidate, setMask, moveMask, setZones, sample };
}

module.exports = { createCursorRouter, hitTest };

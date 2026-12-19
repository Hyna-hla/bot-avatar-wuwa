'use strict';

const edges = ['left', 'right', 'top', 'bottom'];
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function normalizeDock(value) {
  if (!edges.includes(value?.edge) || !Number.isFinite(value.ratio) || !Number.isInteger(value.display)) return null;
  return { edge: value.edge, display: value.display, ratio: clamp(value.ratio, 0, 1) };
}

// Work in Electron DIPs. The transparent margin around the face is not the drag target.
function dockAt(display, center, pointer, size, force = false) {
  const { x, y, width, height } = display.workArea;
  const distances = p => [p.x - x, x + width - p.x, p.y - y, y + height - p.y];
  const near = distances(pointer);
  const face = distances(center);
  const d = near.map((v, i) => Math.min(v - 20, face[i] - size * 0.36));
  const min = Math.min(...d);
  if (!force && min > 0) return null;
  const i = d.indexOf(min);
  const ratio = i < 2 ? (center.y - y) / height : (center.x - x) / width;
  return normalizeDock({ edge: edges[i], ratio, display: display.id });
}

// A drag parallel to an edge should slide the small face along the rail.
// Allow a little hand jitter before detaching it into the full-size pet.
function slideDock(dock, area, start, point) {
  const dx = point.x - start.x, dy = point.y - start.y;
  const side = dock.edge === 'left' || dock.edge === 'right';
  if (Math.abs(side ? dx : dy) > 32) return null;
  const ratio = dock.ratio + (side ? dy / area.height : dx / area.width);
  return { ...dock, ratio: clamp(ratio, 0, 1) };
}

// Keep the window's clipping edge on the actual work area boundary (also on
// shared monitor seams). The other axis can move inside the window near corners.
function dockLayout(dock, area, span, size) {
  const side = dock.edge === 'left' || dock.edge === 'right';
  const near = dock.edge === 'left' || dock.edge === 'top';
  const diameter = clamp(Math.round(size * 0.4), 76, 106);
  const length = side ? area.height : area.width;
  const margin = Math.min(length / 2, Math.ceil(diameter * 0.66));
  const tangent = Math.round(clamp(dock.ratio * length, margin, length - margin));
  const slide = Math.round(clamp(tangent - span / 2, 0, length - span));
  const normal = near ? 0 : (side ? area.width : area.height) - span;
  return {
    x: area.x + (side ? normal : slide),
    y: area.y + (side ? slide : normal),
    peek: { edge: dock.edge, diameter, along: tangent - slide },
  };
}

module.exports = { normalizeDock, dockAt, dockLayout, slideDock };

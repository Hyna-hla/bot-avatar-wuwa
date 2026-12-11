// Sliders of the maker's fine-tune step (their labels are the i18n keys `tweak.<key>`).
// Each one rewrites a copy of the rig as fitted by the maker (`base`), so moving a slider is
// cheap and always starts from the original values.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Rig = any;
export type Tweaks = Record<string, number>;

export interface Tweak {
  key: 'depth' | 'layers' | 'turn' | 'zoom' | 'faceWidth' | 'eyeSize' | 'eyeLight' | 'eyes' | 'lockW' | 'lockL' | 'swing' | 'frontOpacity';
  min: number;
  max: number;
  step: number;
  def: (base: Rig) => number;
  fmt: (v: number) => string;
  /** Hide the slider when the rig has nothing to adjust. */
  needs?: (base: Rig) => boolean;
  apply: (rig: Rig, v: number, base: Rig) => void;
}

const pct = (v: number) => Math.round(v * 100) + '%';
/** rig.eyes.light: one value, or one per eye → the brighter one. */
const lightMax = (l: number | number[] | undefined) => (Array.isArray(l) ? Math.max(...l) : (l ?? 1));

export const TWEAKS: Tweak[] = [
  { key: 'depth', min: 0.6, max: 1.4, step: 0.05, def: () => 1, fmt: pct,
    apply(r, v, b) {
      r.head.depth = b.head.depth * v;
      r.bumps[0].depth = b.bumps[0].depth * v;
      r.backShell.depth = b.backShell.depth * v;
    } },
  { key: 'layers', min: 0, max: 2, step: 0.1, def: () => 1, fmt: pct,
    apply(r, v, b) {
      r.hairDepth = b.hairDepth * v;
      r.backDepth = b.backDepth * v;
    } },
  { key: 'turn', min: 6, max: 26, step: 1, def: (b) => b.headYaw[1], fmt: (v) => `±${v}°`,
    apply(r, v) {
      r.headYaw = [-v, v];
      r.headPitch = [-Math.round((v * 12) / 18), Math.round((v * 8) / 18)];
    } },
  { key: 'zoom', min: 0.8, max: 1.35, step: 0.01, def: (b) => b.zoom ?? 1, fmt: pct,
    apply(r, v) {
      // the whole drawing, about the middle of the box (the maker starts at Rin's face size)
      if (v === 1) delete r.zoom;
      else r.zoom = v;
    } },
  { key: 'faceWidth', min: 0.9, max: 1.3, step: 0.01, def: (b) => b.faceWidth ?? 1, fmt: pct,
    apply(r, v) {
      // stretched sideways about the middle: the face gets wider, the side hair moves out
      if (v === 1) delete r.faceWidth;
      else r.faceWidth = v;
    } },
  { key: 'eyeSize', min: 0.7, max: 1.6, step: 0.05, def: (b) => b.eyes?.scale ?? 1, fmt: pct,
    needs: (b) => !!b.eyes?.at,
    apply: (r, v) => (r.eyes.scale = v) },
  // Eyes of two colors may have one brightness each ([left, right]): the slider shows the
  // brighter one and scales both.
  { key: 'eyeLight', min: 0.3, max: 1.8, step: 0.05, def: (b) => lightMax(b.eyes?.light), fmt: pct,
    needs: (b) => b.eyes?.mode === 'sprite',
    apply(r, v, b) {
      const l = b.eyes.light;
      if (Array.isArray(l)) r.eyes.light = l.map((x: number) => (x * v) / lightMax(l));
      else if (v === 1) delete r.eyes.light;
      else r.eyes.light = v;
    } },
  { key: 'eyes', min: 0, max: 1.6, step: 0.1, def: () => 1, fmt: pct, needs: (b) => !!b.eyes,
    apply(r, v, b) {
      r.eyes.x = b.eyes.x.map((x: number) => x * v);
      r.eyes.y = b.eyes.y.map((y: number) => y * v);
    } },
  { key: 'lockW', min: 0.5, max: 1, step: 0.02, def: (b) => b.locks.width[0], fmt: pct,
    apply: (r, v) => (r.locks.width[0] = v) },
  { key: 'lockL', min: 0.9, max: 1.3, step: 0.02, def: (b) => b.locks.length, fmt: pct,
    apply: (r, v) => (r.locks.length = v) },
  { key: 'swing', min: 0, max: 0.8, step: 0.05, def: (b) => b.locks.swing, fmt: (v) => v.toFixed(2),
    apply: (r, v) => (r.locks.swing = v) },
  { key: 'frontOpacity', min: 0.25, max: 1, step: 0.05, def: (b) => b.frontExtra?.opacity ?? 1, fmt: pct,
    needs: (b) => !!b.frontExtra || b.frontExtraDepth != null,
    apply(r, v) {
      r.frontExtra = { ...(r.frontExtra || { mode: 'crown' }), opacity: v };
    } },
];

export const defaultTweaks = (base: Rig): Tweaks => Object.fromEntries(TWEAKS.map((t) => [t.key, t.def(base)]));

export function applyTweaks(base: Rig, tweaks: Tweaks): Rig {
  const rig = structuredClone(base);
  for (const t of TWEAKS) if (!t.needs || t.needs(base)) t.apply(rig, tweaks[t.key] ?? t.def(base), base);
  return rig;
}

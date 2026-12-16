// Desktop-only art direction. Values are relative to the painted face, not window pixels.
//                     yaw  up  down   eye depth   spacing   lift    zoom
const portraits = {
  denia:             [16, 11,  9,      0.64,      0.97,     0.002,  1.25],
  aemeath:           [15, 10,  9,      0.61,      0.95,     0.001,  1.17],
  shorekeeper:       [15, 10,  9,      0.62,      0.97,     0.000,  1.16],
  qingxiao:          [16, 10,  9,      0.67,      0.96,     0.009,  1.10],
  lily:              [15, 11,  9,      0.66,      0.95,    -0.003,  1.29],
  'rover-female':    [14, 10,  8,      0.58,      0.94,     0.002,  1.10],
  'rover-male':      [15, 10,  8,      0.65,      0.95,     0.001,  1.12],
};

export function stylePortrait(id, pack) {
  if (!Object.hasOwn(portraits, id)) return pack;
  const [yaw, up, down, depth, spacing, lift, zoom] = portraits[id];
  const rig = pack.rig;
  return { ...pack, rig: {
    ...rig, zoom, headYaw: [-yaw, yaw], headPitch: [-up, down],
    portrait: { depth, spacing, lift },
    hairDepth: rig.hairDepth * 0.72, backDepth: rig.backDepth * 0.65,
    backExtraDepth: (rig.backExtraDepth ?? -0.14) * 0.55,
    locks: rig.locks && { ...rig.locks, rootBlur: 0.085 },
  } };
}

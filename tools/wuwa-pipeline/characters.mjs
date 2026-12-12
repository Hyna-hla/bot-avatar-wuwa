/**
 * Canonical character specifications for the 7 launch Wuthering Waves (鸣潮) v2 desktop-pet avatar packs.
 * Aligns strictly with Design Spec Section 5.2 & 5.3.
 */

export const WUWA_CHARACTER_IDS = Object.freeze([
  'shorekeeper',
  'rover-male',
  'rover-female',
  'denia',
  'aemeath',
  'qingxiao',
  'lily',
]);

export const WUWA_CHARACTERS = Object.freeze({
  shorekeeper: {
    id: 'shorekeeper',
    nameZh: '守岸人',
    nameEn: 'The Shorekeeper',
    wikiQueries: {
      huiji: ['守岸人', 'File:守岸人立绘.png', 'File:守岸人头像.png'],
      fandom: ['Shorekeeper', 'The_Shorekeeper'],
      moegirl: ['鸣潮:守岸人', '守岸人'],
    },
    backdrop: '#2B303A',
    preset: 'veil-drape',
    expectedLayers: {
      required: ['face', 'back', 'hair', 'eyes', 'flat'],
      mustHaveExtras: ['frontExtra'],
      optional: ['backExtra'],
    },
    palette: {
      skin: '#FBF1EA',
      hairPrimary: '#BFDDF6',
      hairSecondary: '#EAF5FF',
      hairShadow: '#7498C2',
      eyes: '#E8C574',
      extra: '#D6EEFF',
    },
    rigOverrides: {
      backExtraDepth: -0.13,
      backExtra: { lag: 0.1, unlit: true },
      frontExtra: { mode: 'veil', opacity: 1, swingScale: 0.65 },
    },
    promptDescriptor:
      'Chibi 2.5D head-only front-facing mochi avatar of The Shorekeeper (Wuthering Waves): soft ice-blue to pale-white gradient short bob hair, luminous pale amber-gold irises, signature translucent blue-and-white butterfly-wing head veil with crown butterfly ornament on frontExtra, mouthless plump mochi cheeks, clean empty space directly below chin, flat cel-shaded sticker illustration on solid #2B303A dark slate backdrop.',
  },

  'rover-male': {
    id: 'rover-male',
    nameZh: '男漂泊者',
    nameEn: 'Rover (Male)',
    wikiQueries: {
      huiji: ['漂泊者', '男漂泊者', '漂泊者·男'],
      fandom: ['Rover', 'Male_Rover'],
      moegirl: ['鸣潮:漂泊者', '漂泊者(鸣潮)'],
    },
    backdrop: '#888888',
    preset: 'short-no-locks',
    expectedLayers: {
      required: ['face', 'back', 'hair', 'eyes', 'flat'],
      mustHaveExtras: [],
      optional: ['backExtra', 'frontExtra'],
    },
    palette: {
      skin: '#F8E7DA',
      hairPrimary: '#23262E',
      hairSecondary: '#EEF2F7',
      hairShadow: '#14161C',
      eyes: '#E2A84B',
      extra: '#D8DEE9',
    },
    rigOverrides: {
      locks: { swing: 0, maxSwing: 0 },
    },
    promptDescriptor:
      'Chibi 2.5D head-only front-facing mochi avatar of Male Rover (Wuthering Waves): crisp layered jet-black short hair with iconic bright white highlight streak in the front bangs, bright amber-gold irises, short ear-side hair kept on back layer with no long hanging side locks, mouthless mochi face, clean open space below chin, flat cel-shaded sticker illustration on solid #888888 neutral gray backdrop.',
  },

  'rover-female': {
    id: 'rover-female',
    nameZh: '女漂泊者',
    nameEn: 'Rover (Female)',
    wikiQueries: {
      huiji: ['漂泊者', '女漂泊者', '漂泊者·女'],
      fandom: ['Rover', 'Female_Rover'],
      moegirl: ['鸣潮:漂泊者', '漂泊者(鸣潮)'],
    },
    backdrop: '#888888',
    preset: 'spiral-locks',
    expectedLayers: {
      required: ['face', 'back', 'hair', 'eyes', 'flat'],
      mustHaveExtras: ['frontExtra'],
      optional: ['backExtra'],
    },
    palette: {
      skin: '#FAECE1',
      hairPrimary: '#242730',
      hairSecondary: '#F2F5FA',
      hairShadow: '#15171E',
      eyes: '#E5AE52',
      extra: '#ECE6D8',
    },
    rigOverrides: {
      frontExtra: { mode: 'crown', opacity: 1 },
    },
    promptDescriptor:
      'Chibi 2.5D head-only front-facing mochi avatar of Female Rover (Wuthering Waves): jet-black short-to-medium bob with neat side-bound rear braid silhouette, iconic white highlight streak in front bangs, symmetric cheek-framing side locks, signature white-and-gold wing hair ornament pinned on frontExtra, bright amber-gold irises, mouthless mochi face, strictly empty gap under chin, flat cel-shaded sticker illustration on solid #888888 neutral gray backdrop.',
  },

  denia: {
    id: 'denia',
    nameZh: '达妮娅',
    nameEn: 'Denia',
    wikiQueries: {
      huiji: ['达妮娅'],
      fandom: ['Denia', 'Dania'],
      moegirl: ['鸣潮:达妮娅', '达妮娅'],
    },
    backdrop: '#2B303A',
    preset: 'spiral-locks',
    expectedLayers: {
      required: ['face', 'back', 'hair', 'eyes', 'flat'],
      mustHaveExtras: ['frontExtra'],
      optional: ['backExtra'],
    },
    palette: {
      skin: '#FBEFE6',
      hairPrimary: '#F5E9F7',
      hairSecondary: '#F3B4D8',
      hairShadow: '#7A9BE6',
      eyes: '#B968D8',
      extra: '#5B6EE1',
    },
    rigOverrides: {
      faceWidth: 1.05,
      hairSide: [0.26, 0.38],
      frontExtra: { mode: 'crown', opacity: 1 },
    },
    promptDescriptor:
      'Chibi 2.5D head-only front-facing mochi avatar of Denia (Wuthering Waves): multi-tone pure white to pastel pink to soft lavender gradient hair with inner sky-blue highlight streaks, M-shaped air-intake parted bangs, bouncy twin spiral drill side locks, looped braid half-ponytail silhouette on back layer, deep violet-pink gradient irises, headband and side hairclips on frontExtra, mouthless mochi face, strictly open space directly below chin, flat cel-shaded sticker illustration on solid #2B303A dark slate backdrop.',
  },

  aemeath: {
    id: 'aemeath',
    nameZh: '爱弥斯',
    nameEn: 'Aemeath',
    wikiQueries: {
      huiji: ['爱弥斯'],
      fandom: ['Aemeath', 'Ameth'],
      moegirl: ['鸣潮:爱弥斯', '爱弥斯'],
    },
    backdrop: '#2B303A',
    preset: 'tall-ponytail',
    expectedLayers: {
      required: ['face', 'back', 'hair', 'eyes', 'flat'],
      mustHaveExtras: ['backExtra', 'frontExtra'],
      optional: [],
    },
    palette: {
      skin: '#FBECE3',
      hairPrimary: '#F79AC0',
      hairSecondary: '#FFD0E4',
      hairShadow: '#C76490',
      eyes: '#F2C14E',
      extra: '#8BE9FF',
    },
    rigOverrides: {
      zoom: 1.16,
      backExtraDepth: -0.15,
      backExtra: { lag: 0.14, unlit: true },
      frontExtra: { mode: 'crown', opacity: 1 },
    },
    promptDescriptor:
      'Chibi 2.5D head-only front-facing mochi avatar of Aemeath (Wuthering Waves): bright rose-pink high ponytail with fluffy air-intake bangs and expressive ahoge cowlick, luminous golden irises, white-and-gold sci-fi hairclips on frontExtra, floating geometric sci-fi energy halo ring behind the head isolated on backExtra, mouthless mochi face, clean empty gap directly below chin, flat cel-shaded sticker illustration on solid #2B303A dark slate backdrop.',
  },

  qingxiao: {
    id: 'qingxiao',
    nameZh: '清宵',
    nameEn: 'Qingxiao',
    wikiQueries: {
      huiji: ['清宵'],
      fandom: ['Qingxiao'],
      moegirl: ['鸣潮:清宵', '清宵'],
    },
    backdrop: '#888888',
    preset: 'tall-bun',
    expectedLayers: {
      required: ['face', 'back', 'hair', 'eyes', 'flat'],
      mustHaveExtras: ['backExtra', 'frontExtra'],
      optional: [],
    },
    palette: {
      skin: '#FAF0EA',
      hairPrimary: '#5D8FD6',
      hairSecondary: '#A9CEF5',
      hairShadow: '#33558C',
      eyes: '#4BA3E3',
      extra: '#6FE7F0',
    },
    rigOverrides: {
      hairSide: [0.30, 0.42],
      backExtra: { lag: 0.08, unlit: true },
      frontExtra: { mode: 'crown', opacity: 1 },
      locks: { root: 0.63, full: 0.72, swing: 0.14, maxSwing: 0.06 },
    },
    promptDescriptor:
      'Chibi 2.5D head-only front-facing mochi avatar of Qingxiao (Wuthering Waves): cool azure-blue xianxia bound hair with top bun silhouette truncated cleanly at jawline, clear azure-blue irises, translucent cyan-blue resonance twin horns on frontExtra, diagonally protruding antique long hairpin and xianxia rear ribbon isolated on backExtra, graceful side hair strands, mouthless mochi face, strictly empty space below chin, flat cel-shaded sticker illustration on solid #888888 neutral gray backdrop.',
  },

  lily: {
    id: 'lily',
    nameZh: '莉莉',
    nameEn: 'Lily',
    wikiQueries: {
      huiji: ['莉莉'],
      fandom: ['Lily'],
      moegirl: ['鸣潮:莉莉', '莉莉(鸣潮)'],
    },
    backdrop: '#888888',
    preset: 'veil-drape',
    expectedLayers: {
      required: ['face', 'back', 'hair', 'eyes', 'flat'],
      mustHaveExtras: ['frontExtra'],
      optional: ['backExtra'],
    },
    palette: {
      skin: '#FBF0E9',
      hairPrimary: '#C9A9E8',
      hairSecondary: '#ECAAD6',
      hairShadow: '#8B68B5',
      eyes: '#9B6CE0',
      extra: '#26242E',
    },
    rigOverrides: {
      frontExtra: { mode: 'veil', opacity: 1, swingScale: 0.65 },
    },
    promptDescriptor:
      'Chibi 2.5D head-only front-facing mochi avatar of Lily (Wuthering Waves): soft lavender to rosy-purple gradient wavy hair truncated cleanly at jawline with voluminous curled side locks framing the cheeks and strictly open empty space directly under the chin, gentle violet irises, sheer black translucent head veil adorned with pure white lily blossoms on frontExtra, mouthless mochi face, flat cel-shaded sticker illustration on solid #888888 neutral gray backdrop.',
  },
});

export function getCharacterSpec(charId) {
  const spec = WUWA_CHARACTERS[charId];
  if (!spec) {
    throw new Error(`Unknown Wuthering Waves character ID "${charId}". Expected one of: ${WUWA_CHARACTER_IDS.join(', ')}`);
  }
  return spec;
}

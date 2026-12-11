import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getCharacterSpec } from './characters.mjs';
import { withHeadlessPage } from '../lib/chrome-cdp.mjs';

const PIPELINE_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(PIPELINE_DIR, '../..');

const IMAGE_EXTS = ['.png', '.webp', '.jpg', '.jpeg'];
const MIME_BY_EXT = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

const LAYER_CANDIDATES = {
  flat: ['flat'],
  back: ['back'],
  face: ['face'],
  hair: ['hair', 'front_hair', 'front-hair'],
  eyes: ['eyes', 'eye'],
  backExtra: ['backExtra', 'back-extra', 'back_extra'],
  frontExtra: ['frontExtra', 'front-extra', 'front_extra'],
};

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(target, source) {
  if (!isPlainObject(source)) return source;
  const out = isPlainObject(target) ? { ...target } : {};
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      out[k] = [...v];
    } else if (isPlainObject(v) && isPlainObject(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else if (isPlainObject(v)) {
      out[k] = deepMerge({}, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function applyPresetFallback(rig, preset, spec) {
  const rx = rig?.head?.rx ?? 0.34;
  const feOpacity = spec.rigOverrides?.frontExtra?.opacity;
  rig.hairSide = rig.hairSide ?? [0.26, 0.38];
  if (rig.eyes) {
    rig.eyes.style = rig.eyes.style || 'wuwa';
  }
  switch (preset) {
    case 'veil-drape':
      rig.frontExtraDepth = rig.frontExtraDepth ?? +(0.23 * rx).toFixed(4);
      rig.frontExtra = deepMerge(
        { mode: 'veil', opacity: feOpacity ?? 0.86, swingScale: 0.65 },
        rig.frontExtra || {}
      );
      break;
    case 'short-no-locks':
      if (rig.locks) {
        rig.locks.swing = 0;
        rig.locks.maxSwing = 0;
        if (Array.isArray(rig.locks.width)) rig.locks.width[0] = 1;
      }
      break;
    case 'spiral-locks':
      if (rig.locks) {
        rig.locks.swing = 0.38;
        rig.locks.maxSwing = 0.15;
      }
      rig.frontExtra = deepMerge({ mode: 'crown', opacity: 1 }, rig.frontExtra || {});
      break;
    case 'tall-ponytail':
      rig.backExtraDepth = rig.backExtraDepth ?? +(-0.41 * rx).toFixed(4);
      rig.backExtra = deepMerge({ lag: 0.14, unlit: true }, rig.backExtra || {});
      rig.frontExtra = deepMerge({ mode: 'crown', opacity: 1 }, rig.frontExtra || {});
      break;
    case 'tall-bun':
      rig.backExtraDepth = rig.backExtraDepth ?? +(-0.38 * rx).toFixed(4);
      rig.backExtra = deepMerge({ lag: 0.08, unlit: true }, rig.backExtra || {});
      rig.frontExtra = deepMerge({ mode: 'crown', opacity: 1 }, rig.frontExtra || {});
      if (rig.locks) {
        rig.locks.swing = 0.25;
      }
      break;
    default:
      break;
  }
  return rig;
}

function fileToDataUrl(filePath) {
  const ext = extname(filePath).toLowerCase();
  const mime = MIME_BY_EXT[ext] || 'image/png';
  const b64 = readFileSync(filePath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

function discoverLayerSources(dir) {
  const svgPath = join(dir, 'avatar.svg');
  if (existsSync(svgPath)) {
    return { mode: 'svg', svgText: readFileSync(svgPath, 'utf8') };
  }

  const sources = {};
  for (const [role, stems] of Object.entries(LAYER_CANDIDATES)) {
    for (const stem of stems) {
      let found = null;
      for (const ext of IMAGE_EXTS) {
        const candidate = join(dir, `${stem}${ext}`);
        if (existsSync(candidate)) {
          found = candidate;
          break;
        }
      }
      if (found) {
        sources[role] = fileToDataUrl(found);
        break;
      }
    }
  }

  if (!sources.face) {
    throw new Error(
      `No avatar.svg or face.(png|webp|jpg) found in "${dir}". Expected avatar.svg or per-layer images (flat, back, face, [hair, eyes, backExtra, frontExtra]).`
    );
  }
  return { mode: 'layers', sources };
}

/**
 * Compile a Wuthering Waves character AvatarPack v2 from `layersDir` (`avatar.svg` or per-layer PNG/WebP files).
 */
export async function compileCharacterPack({ charId, layersDir, outPath }) {
  const spec = getCharacterSpec(charId);
  if (!layersDir) {
    throw new Error('compileCharacterPack requires `layersDir`.');
  }
  const absLayersDir = resolve(layersDir);
  if (!existsSync(absLayersDir)) {
    throw new Error(`Layers directory does not exist: "${absLayersDir}"`);
  }

  const discovered = discoverLayerSources(absLayersDir);
  const resolvedOutPath =
    outPath === null || outPath === false
      ? null
      : resolve(outPath || join(REPO_ROOT, 'avatars/wuwa', `${spec.id}.json`));

  const makerOpts = {
    name: spec.nameZh,
    preset: spec.preset,
    eyeStyle: 'wuwa',
    frontExtraMode: spec.rigOverrides?.frontExtra?.mode,
    frontExtraOpacity: spec.rigOverrides?.frontExtra?.opacity,
  };

  let compiledPack = null;

  await withHeadlessPage(async ({ navigate, evaluate }) => {
    // Navigate to a same-origin lightweight HTML page so Blob URLs, Canvas, and relative script loads work cleanly
    await navigate('/tools/poses.html?y=0&p=0&s=48');

    await evaluate(`(async () => {
      const loadScript = (src) => new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => res(true);
        s.onerror = () => rej(new Error('Failed to load script: ' + src));
        document.head.append(s);
      });
      if (!window.AVATAR_PROMPTS) await loadScript('/packages/maker/src/avatar-prompts.js');
      if (!window.AvatarMaker) await loadScript('/packages/maker/src/avatar-maker.js');
      if (!window.AvatarMaker?.buildLayers) await loadScript('/packages/maker/src/avatar-layers.js');
    })()`);

    if (discovered.mode === 'svg') {
      compiledPack = await evaluate(`(async () => {
        const svgText = ${JSON.stringify(discovered.svgText)};
        const opts = ${JSON.stringify(makerOpts)};
        const parsed = await window.AvatarMaker.parseSvgLayers(svgText);
        const layers = Array.isArray(parsed) ? parsed : parsed.layers;
        const pack = await window.AvatarMaker.buildFromSvgLayers(layers, opts);
        if (typeof window.AvatarMaker.applyWuwaPreset === 'function' && pack.version !== 2) {
          window.AvatarMaker.applyWuwaPreset(pack.rig, opts.preset, {
            eyeStyle: opts.eyeStyle,
            frontExtraMode: opts.frontExtraMode,
            frontExtraOpacity: opts.frontExtraOpacity,
          });
          pack.version = 2;
        }
        return pack;
      })()`);
    } else {
      compiledPack = await evaluate(`(async () => {
        const sources = ${JSON.stringify(discovered.sources)};
        const opts = ${JSON.stringify(makerOpts)};
        if (!sources.flat) {
          const loadImg = (u) => new Promise((res, rej) => {
            const im = new Image();
            im.onload = () => res(im);
            im.onerror = () => rej(new Error('Failed to decode layer image'));
            im.src = u;
          });
          const cv = document.createElement('canvas');
          cv.width = cv.height = 1024;
          const cx = cv.getContext('2d');
          for (const k of ['back', 'face', 'eyes', 'hair']) {
            if (sources[k]) {
              const im = await loadImg(sources[k]);
              cx.drawImage(im, 0, 0, 1024, 1024);
            }
          }
          sources.flat = cv.toDataURL('image/png');
        }
        const pack = await window.AvatarMaker.buildLayers(sources, opts);
        if (sources.backExtra && !pack.layers.backExtra) {
          pack.layers.backExtra = sources.backExtra;
        }
        if (sources.frontExtra && !pack.layers.frontExtra) {
          pack.layers.frontExtra = sources.frontExtra;
        }
        if (typeof window.AvatarMaker.applyWuwaPreset === 'function' && pack.version !== 2) {
          window.AvatarMaker.applyWuwaPreset(pack.rig, opts.preset, {
            eyeStyle: opts.eyeStyle,
            frontExtraMode: opts.frontExtraMode,
            frontExtraOpacity: opts.frontExtraOpacity,
          });
          pack.version = 2;
        }
        return pack;
      })()`);
    }
  });

  if (!compiledPack || !compiledPack.rig || !compiledPack.layers) {
    throw new Error(`AvatarMaker failed to produce a valid pack for "${spec.id}".`);
  }

  if (compiledPack.version !== 2) {
    applyPresetFallback(compiledPack.rig, spec.preset, spec);
  }

  compiledPack.format = 'bot-avatar-pack';
  compiledPack.version = 2;
  compiledPack.name = spec.nameZh;
  compiledPack.rig = deepMerge(compiledPack.rig, spec.rigOverrides || {});
  if (compiledPack.rig.eyes) {
    compiledPack.rig.eyes.style = compiledPack.rig.eyes.style || 'wuwa';
  }

  if (resolvedOutPath) {
    mkdirSync(dirname(resolvedOutPath), { recursive: true });
    writeFileSync(resolvedOutPath, `${JSON.stringify(compiledPack)}\n`, 'utf8');
  }

  return compiledPack;
}

function parseCliArgs(argv) {
  const args = { charId: null, layersDir: null, outPath: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--char' || a === '-c') args.charId = argv[++i] || null;
    else if (a.startsWith('--char=')) args.charId = a.slice('--char='.length);
    else if (a === '--dir' || a === '-d') args.layersDir = argv[++i] || null;
    else if (a.startsWith('--dir=')) args.layersDir = a.slice('--dir='.length);
    else if (a === '--out' || a === '-o') args.outPath = argv[++i] || undefined;
    else if (a.startsWith('--out=')) args.outPath = a.slice('--out='.length);
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { charId, layersDir, outPath } = parseCliArgs(process.argv.slice(2));
  if (!charId || !layersDir) {
    console.error('usage: node tools/wuwa-pipeline/build-pack.mjs --char <id> --dir <layersDir> [--out avatars/wuwa/<id>.json]');
    process.exit(1);
  }
  const targetOut = outPath ? resolve(outPath) : resolve(REPO_ROOT, 'avatars/wuwa', `${charId}.json`);
  const pack = await compileCharacterPack({ charId, layersDir, outPath: targetOut });
  const activeLayers = Object.entries(pack.layers)
    .filter(([, v]) => Boolean(v))
    .map(([k]) => k);
  console.log(`[ok] compiled ${pack.name} (${charId}) v${pack.version} [${activeLayers.join(', ')}] -> ${targetOut}`);
}

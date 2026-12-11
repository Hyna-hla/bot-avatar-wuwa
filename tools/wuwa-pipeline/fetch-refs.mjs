import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WUWA_CHARACTER_IDS, getCharacterSpec } from './characters.mjs';
import { withHeadlessPage } from '../lib/chrome-cdp.mjs';

const PIPELINE_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_REFS_DIR = join(PIPELINE_DIR, 'refs');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 BotAvatarWuwaPipeline/1.0';

const WIKI_ENDPOINTS = [
  { key: 'huiji', api: 'https://wuwa.huijiwiki.com/api.php', origin: 'https://wuwa.huijiwiki.com/' },
  { key: 'fandom', api: 'https://wutheringwaves.fandom.com/api.php', origin: 'https://wutheringwaves.fandom.com/' },
  { key: 'moegirl', api: 'https://mzh.moegirl.org.cn/api.php', origin: 'https://mzh.moegirl.org.cn/' },
];

const NOISE_IMAGE_RE = /\b(logo|icon_element|element|rarity|star|weapon|echo|skill|forte|UI_|audio|bg_|banner_bg)\b|\.(svg|ogg|mp3|wav|mp4|webm)$/i;
const PORTRAIT_BONUS_RE = /(立绘|头像|半身|形象|icon|portrait|avatar|card|splash|illust|full|head|resonator)/i;

function isPngBuffer(buf) {
  return (
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

async function ensurePngBuffer(buf, mimeHint = 'image/webp') {
  if (isPngBuffer(buf)) return buf;
  const dataUrl = `data:${mimeHint};base64,${buf.toString('base64')}`;
  let converted = null;
  await withHeadlessPage(async ({ evaluate }) => {
    const pngDataUrl = await evaluate(`(async () => {
      const img = new Image();
      img.src = ${JSON.stringify(dataUrl)};
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth || img.width;
      cv.height = img.naturalHeight || img.height;
      cv.getContext('2d').drawImage(img, 0, 0);
      return cv.toDataURL('image/png');
    })()`);
    const comma = pngDataUrl.indexOf(',');
    if (comma > 0) {
      converted = Buffer.from(pngDataUrl.slice(comma + 1), 'base64');
    }
  });
  return converted && isPngBuffer(converted) ? converted : buf;
}

async function fetchJson(url, origin, timeoutMs = 15000) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json,text/plain,*/*',
      Referer: origin,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

async function downloadImageBytes(imageUrl, origin, timeoutMs = 20000) {
  const res = await fetch(imageUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'image/png,image/webp,image/apng,image/*,*/*;q=0.8',
      Referer: origin,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${imageUrl}`);
  }
  const contentType = (res.headers.get('content-type') || '').split(';')[0].trim() || 'image/png';
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, contentType };
}

function scoreImageTitle(fileTitle, spec, width = 0, height = 0) {
  if (!fileTitle || NOISE_IMAGE_RE.test(fileTitle)) return -100;
  let score = 0;
  const lower = fileTitle.toLowerCase();
  if (lower.includes(spec.nameZh.toLowerCase()) || lower.includes(spec.nameEn.toLowerCase().replace(/[^a-z0-9]+/g, ''))) {
    score += 30;
  }
  if (PORTRAIT_BONUS_RE.test(fileTitle)) score += 25;
  if (/(头像|icon|avatar|head)/i.test(fileTitle)) score += 10;
  if (width >= 256 && height >= 256) score += 15;
  if (width > 0 && height > 0) {
    const ratio = Math.max(width, height) / Math.max(1, Math.min(width, height));
    if (ratio <= 2.2) score += 10;
  }
  return score;
}

async function queryWikiCandidates(endpoint, queryTitle, spec) {
  const candidates = [];
  const isFileTitle = /^(file|文件|图像):/i.test(queryTitle);

  if (isFileTitle) {
    const iiUrl =
      `${endpoint.api}?action=query&titles=${encodeURIComponent(queryTitle)}` +
      `&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1024&redirects=1&format=json`;
    const data = await fetchJson(iiUrl, endpoint.origin);
    const pages = Object.values(data?.query?.pages || {});
    for (const page of pages) {
      const info = page?.imageinfo?.[0];
      const url = info?.thumburl || info?.url;
      if (url) {
        candidates.push({
          url,
          title: page.title || queryTitle,
          score: 80 + scoreImageTitle(page.title || queryTitle, spec, info.width, info.height),
          mime: info.mime || 'image/png',
        });
      }
    }
    return candidates;
  }

  const resolvePageImages = async (pageTitle) => {
    const piUrl =
      `${endpoint.api}?action=query&titles=${encodeURIComponent(pageTitle)}` +
      `&prop=pageimages|images&piprop=original|thumbnail&pithumbsize=1024&imlimit=50&redirects=1&format=json`;
    const data = await fetchJson(piUrl, endpoint.origin);
    const pages = Object.values(data?.query?.pages || {}).filter((p) => p && p.missing === undefined);
    if (!pages.length) return false;

    const fileTitles = [];
    for (const page of pages) {
      if (page.thumbnail?.source) {
        candidates.push({
          url: page.thumbnail.source,
          title: page.pageimage || page.title,
          score: 100,
          mime: 'image/png',
        });
      }
      if (page.original?.source && !/\.svg$/i.test(page.original.source)) {
        candidates.push({
          url: page.original.source,
          title: page.pageimage || page.title,
          score: 95,
          mime: 'image/png',
        });
      }
      for (const im of page.images || []) {
        if (im?.title && !NOISE_IMAGE_RE.test(im.title)) {
          fileTitles.push(im.title);
        }
      }
    }

    const rankedFiles = fileTitles
      .map((t) => ({ title: t, s: scoreImageTitle(t, spec) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 10)
      .map((x) => x.title);

    if (rankedFiles.length) {
      const iiUrl =
        `${endpoint.api}?action=query&titles=${encodeURIComponent(rankedFiles.join('|'))}` +
        `&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1024&format=json`;
      const iiData = await fetchJson(iiUrl, endpoint.origin);
      for (const fPage of Object.values(iiData?.query?.pages || {})) {
        const info = fPage?.imageinfo?.[0];
        const url = info?.thumburl || info?.url;
        if (!url || (info?.mime && /svg/i.test(info.mime))) continue;
        const score = scoreImageTitle(fPage.title, spec, info.width, info.height);
        if (score >= 0) {
          candidates.push({
            url,
            title: fPage.title,
            score,
            mime: info.mime || 'image/png',
          });
        }
      }
    }
    return true;
  };

  const foundDirect = await resolvePageImages(queryTitle);
  if (!foundDirect) {
    const searchUrl =
      `${endpoint.api}?action=query&list=search&srsearch=${encodeURIComponent(queryTitle)}&srlimit=2&format=json`;
    const searchData = await fetchJson(searchUrl, endpoint.origin);
    for (const hit of searchData?.query?.search || []) {
      if (hit?.title) {
        await resolvePageImages(hit.title);
      }
    }
  }

  return candidates.sort((a, b) => b.score - a.score);
}

/**
 * Fetch and cache an official Wuthering Waves reference portrait for `charId` into `tools/wuwa-pipeline/refs/<id>/ref.png`.
 * Preserves any existing `ref.png` (> 5000 bytes) untouched unless `opts.force` is true.
 */
export async function fetchCharacterRef(charId, opts = {}) {
  const spec = getCharacterSpec(charId);
  const refsDir = resolve(opts.refsDir || DEFAULT_REFS_DIR);
  const charDir = join(refsDir, spec.id);
  const refPath = join(charDir, 'ref.png');
  const manifestPath = join(charDir, 'manifest.json');

  if (!opts.force && existsSync(refPath)) {
    try {
      const st = statSync(refPath);
      if (st.isFile() && st.size > 5000) {
        return { charId: spec.id, skipped: true, path: refPath };
      }
    } catch {
      // Proceed to fetch if stat fails
    }
  }

  const errors = [];
  for (const endpoint of WIKI_ENDPOINTS) {
    const queries = spec.wikiQueries?.[endpoint.key] || [];
    for (const q of queries) {
      let candidates = [];
      try {
        candidates = await queryWikiCandidates(endpoint, q, spec);
      } catch (err) {
        errors.push(`[${endpoint.key}:${q}] ${err.message}`);
        continue;
      }

      for (const cand of candidates) {
        try {
          const { buf, contentType } = await downloadImageBytes(cand.url, endpoint.origin);
          if (buf.byteLength <= 5000) {
            errors.push(`[${endpoint.key}:${cand.title}] image too small (${buf.byteLength} bytes)`);
            continue;
          }
          const pngBuf = await ensurePngBuffer(buf, cand.mime || contentType);
          if (pngBuf.byteLength <= 5000) {
            errors.push(`[${endpoint.key}:${cand.title}] converted PNG too small (${pngBuf.byteLength} bytes)`);
            continue;
          }

          mkdirSync(charDir, { recursive: true });
          writeFileSync(refPath, pngBuf);
          const manifest = {
            charId: spec.id,
            nameZh: spec.nameZh,
            nameEn: spec.nameEn,
            sourceWiki: endpoint.key,
            sourceQuery: q,
            sourceTitle: cand.title,
            imageUrl: cand.url,
            bytes: pngBuf.byteLength,
            backdrop: spec.backdrop,
            palette: spec.palette,
            fetchedAt: new Date().toISOString(),
          };
          writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
          return {
            charId: spec.id,
            skipped: false,
            path: refPath,
            manifestPath,
            sourceWiki: endpoint.key,
            imageUrl: cand.url,
            bytes: pngBuf.byteLength,
          };
        } catch (err) {
          errors.push(`[${endpoint.key}:${cand.title}] ${err.message}`);
        }
      }
    }
  }

  throw new Error(
    `Failed to fetch reference portrait for "${spec.id}" (${spec.nameZh}). Attempts:\n${errors.join('\n')}`
  );
}

function parseCliArgs(argv) {
  const args = { charId: null, force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force' || a === '-f') {
      args.force = true;
    } else if (a === '--char' || a === '-c') {
      args.charId = argv[++i] || null;
    } else if (a.startsWith('--char=')) {
      args.charId = a.slice('--char='.length);
    }
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { charId, force } = parseCliArgs(process.argv.slice(2));
  const targets = charId ? [charId] : [...WUWA_CHARACTER_IDS];
  let failed = 0;
  for (const id of targets) {
    try {
      const res = await fetchCharacterRef(id, { force });
      if (res.skipped) {
        console.log(`[skip] ${id}: preserved existing ref (${res.path})`);
      } else {
        console.log(`[ok]   ${id}: fetched from ${res.sourceWiki} -> ${res.path} (${res.bytes} bytes)`);
      }
    } catch (err) {
      failed++;
      console.error(`[fail] ${id}: ${err.message}`);
    }
  }
  if (failed > 0) process.exit(1);
}

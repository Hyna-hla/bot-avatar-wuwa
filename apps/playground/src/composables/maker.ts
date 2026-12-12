// Everything the Maker page knows: the pictures, the built avatar, the slider values, the
// eye/skin colors and saving. Created once by MakerView and shared with its parts through
// provide/inject (useMaker()).
import { computed, inject, onBeforeUnmount, onMounted, provide, reactive, ref, shallowRef, watch, type InjectionKey } from 'vue';
import type { AvatarEyeStyle, AvatarPack } from '@bot-avatar/core';
import { AvatarMaker, AvatarStore, type SavedAvatar, type SvgLayer, type SvgLayerRole } from '@bot-avatar/maker';
import { refreshSaved, removeSaved, newId } from '../lib/saved';
import { TWEAKS, defaultTweaks, applyTweaks, type Rig, type Tweaks } from '../lib/tweaks';
import { composeFlatLayer, prepareFaceCache, renderRecoloredFace, type FaceCache } from '../lib/recolor';
import { runBrowser9GridQa, type QaReport } from '../lib/browser-qa';
import { t, type MsgKey } from '../i18n';
import { makerText } from '../i18n/maker';

export type RGB = [number, number, number];
/** A hand-picked eye color: one for both eyes, or one per eye [left, right] (as on the picture; null = its own). */
export type EyeTint = RGB | [RGB | null, RGB | null];
const isPair = (t: EyeTint): t is [RGB | null, RGB | null] => typeof t[0] !== 'number';
export type MakerMode = 'classic' | 'svg';
export type Slot = 'front' | 'nofront' | 'recolor';

interface Current {
  id: string;
  name: string;
  /** The rig as the maker fitted it; sliders are applied on top of a copy. */
  base: Rig;
  pack: AvatarPack;
  skin: RGB | null;
  fileVer: number;
}

/** A status line: a message key, or raw text from the maker (translated when shown). */
interface Status {
  key?: MsgKey;
  raw?: string;
  params?: Record<string, string | number>;
  error?: boolean;
}

const LAYERS = ['backExtra', 'back', 'face', 'hair', 'eyes', 'frontExtra'] as const;
export const toHex = (c: RGB) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');

export function createMaker(initialMode: MakerMode = 'svg') {
  const mode = ref<MakerMode>(initialMode);
  // ---------- the pictures (classic) or layered SVG (default) ----------
  const files = reactive<Record<Slot, Blob | null>>({ front: null, nofront: null, recolor: null });
  const svgFile = shallowRef<Blob | null>(null);
  const svgFileName = ref('');
  const svgLayers = ref<SvgLayer[]>([]);
  const svgParsing = ref(false);
  // bumps whenever the core source changes (recolor / role toggles keep sliders intact)
  let fileVer = 0;
  const canBuild = computed(() =>
    mode.value === 'svg' ? svgLayers.value.some((l) => l.role === 'face') : !!(files.front && files.nofront),
  );
  // bumps whenever any source or role changes; builtVer is the one the avatar on screen was built from
  const srcVer = ref(0);
  const builtVer = ref(0);
  /** Required inputs are in, and the avatar on screen wasn't built from them (or there is none). */
  const stale = computed(() => canBuild.value && (!current.value || builtVer.value !== srcVer.value));

  watch(mode, () => {
    picking.value = false;
    notes.value = [];
    status.value = {};
  });

  function setFile(slot: Slot, f: Blob | null) {
    files[slot] = f;
    if (slot !== 'recolor') fileVer++;
    srcVer.value++;
  }
  async function setSvg(f: Blob | null, savedRoles?: Record<string, SvgLayerRole>, autoBuild = true) {
    if (!f) {
      svgFile.value = null;
      svgFileName.value = '';
      svgLayers.value = [];
      fileVer++;
      srcVer.value++;
      return;
    }
    svgParsing.value = true;
    status.value = { raw: '解析 SVG 图层…' };
    notes.value = [];
    try {
      const parsed = await AvatarMaker.parseSvgLayers(f);
      if (savedRoles) {
        for (const l of parsed.layers) if (savedRoles[l.id]) l.role = savedRoles[l.id];
      }
      svgFile.value = f;
      svgFileName.value = (f as File).name || 'avatar.svg';
      svgLayers.value = parsed.layers;
      fileVer++;
      srcVer.value++;
      if (autoBuild) {
        if (canBuild.value) await build();
        else status.value = { raw: '请至少指定一个图层作为「脸」', error: true };
      }
    } catch (err) {
      console.error(err);
      status.value = { key: 'maker.step2.failed', raw: String((err as Error).message || err), error: true };
    } finally {
      svgParsing.value = false;
    }
  }
  function setSvgRole(id: string, role: SvgLayerRole) {
    const item = svgLayers.value.find((l) => l.id === id);
    if (!item || item.role === role) return;
    item.role = role;
    srcVer.value++;
    if (canBuild.value) build();
    else status.value = { raw: '请至少指定一个图层作为「脸」', error: true };
  }
  function onPaste(e: ClipboardEvent) {
    const list = [...(e.clipboardData?.files ?? [])];
    if (mode.value === 'svg') {
      const f = list.find((f) => f.type === 'image/svg+xml' || f.name.toLowerCase().endsWith('.svg'));
      if (f) setSvg(f);
      return;
    }
    const f = list.find((f) => f.type.startsWith('image/'));
    if (!f) return;
    // the picture box under the mouse / focused one, else the first empty one
    const target = document.querySelector<HTMLElement>('.drop:hover') || (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.drop');
    const hovered = target?.dataset.slot as Slot | undefined;
    if (hovered) return setFile(hovered, f);
    setFile(!files.front ? 'front' : !files.nofront || files.recolor ? 'nofront' : 'recolor', f);
  }
  onMounted(() => addEventListener('paste', onPaste));
  onBeforeUnmount(() => removeEventListener('paste', onPaste));

  // ---------- building ----------
  const current = shallowRef<Current | null>(null);
  const tweaks = reactive<Tweaks>({});
  /** Eye rendering style ('wuwa' dynamic catchlights vs 'solid' v1 flat). */
  const eyeStyle = ref<AvatarEyeStyle>('wuwa');
  /** Front extra physics mode ('veil' soft sway vs 'crown' anchored). */
  const frontExtraMode = ref<'veil' | 'crown'>('crown');
  /** Eye color picked by hand (null = the character's own pupil color, as detected). */
  const eyeTint = ref<EyeTint | null>(null);
  /** Face skin color picked by hand (null = the character's original face color). */
  const faceTint = ref<RGB | null>(null);
  const recoloredFace = shallowRef<string | null>(null);
  let faceCache: FaceCache | null = null;
  let faceSeq = 0;
  let faceRaf = 0;
  const name = ref('');
  const status = ref<Status>({});
  const notes = ref<string[]>([]);
  const building = ref(false);
  const isSaved = ref(false);
  const saveStatus = ref<Status>({});
  let again = false;

  const show = (s: Status) => (s.key ? t(s.key, { ...s.params, msg: s.raw ? makerText(s.raw) : '' }) : s.raw ? makerText(s.raw) : '');
  const statusText = computed(() => show(status.value));
  const saveStatusText = computed(() => show(saveStatus.value));
  const notesText = computed(() => notes.value.map(makerText));

  function adopt(
    c: Current,
    tw: Tweaks,
    tint: EyeTint | null = null,
    fTint: RGB | null = null,
    eStyle?: AvatarEyeStyle,
    fMode?: 'veil' | 'crown',
  ) {
    current.value = c;
    faceCache = null;
    recoloredFace.value = null;
    eyeTint.value = tint ?? (c.base.eyes?.tint as EyeTint | undefined) ?? null;
    faceTint.value = fTint ? ([...fTint] as RGB) : null;
    eyeStyle.value = eStyle ?? (c.base.eyes?.style === 'wuwa' ? 'wuwa' : c.pack.version === 2 ? 'wuwa' : 'solid');
    frontExtraMode.value = fMode ?? (c.base.frontExtra?.mode === 'veil' ? 'veil' : 'crown');
    for (const k of Object.keys(tweaks)) delete tweaks[k];
    Object.assign(tweaks, tw);
  }

  async function build() {
    if (!canBuild.value) return;
    if (building.value) return void (again = true);
    building.value = true;
    notes.value = [];
    const sv = srcVer.value;
    try {
      const t0 = performance.now();
      const ver = fileVer;
      // same pictures as before → keep the slider settings and a hand-picked skin color
      const keep = !!current.value && current.value.fileVer === ver;
      const skin = mode.value === 'classic' && keep ? current.value!.skin : null;
      const pack = (
        mode.value === 'svg'
          ? await AvatarMaker.buildFromSvgLayers(
              svgLayers.value.map((l) => ({ ...l })),
              { onProgress: (m) => (status.value = { raw: m + '…' }) },
            )
          : await AvatarMaker.build(files.front!, files.nofront!, {
              skin: skin || undefined,
              recolor: files.recolor || undefined,
              onProgress: (m) => (status.value = { raw: m + '…' }),
            })
      ) as AvatarPack;
      adopt(
        { id: current.value?.id || newId(), name: name.value.trim() || current.value?.name || '', base: structuredClone(pack.rig), pack, skin, fileVer: ver },
        keep ? { ...tweaks } : defaultTweaks(pack.rig),
        keep ? eyeTint.value : null,
        keep ? faceTint.value : null,
        keep ? eyeStyle.value : undefined,
        keep ? frontExtraMode.value : undefined,
      );
      isSaved.value = false;
      saveStatus.value = {};
      status.value = { key: 'maker.step2.done', params: { s: ((performance.now() - t0) / 1000).toFixed(1) } };
      notes.value = pack.meta?.notes ?? [];
    } catch (err) {
      console.error(err);
      status.value = { key: 'maker.step2.failed', raw: String((err as Error).message || err), error: true };
    } finally {
      builtVer.value = sv; // (also after a failure: its error stays on screen)
      building.value = false;
      if (again) (again = false), build();
    }
  }

  // ---------- fine-tuning (live) ----------
  // Available whenever sprite eyes were found; picking a color also flattens two-tone/shaded AI eyes.
  const canTint = computed(
    () => !!current.value && current.value.base.eyes?.mode === 'sprite' && !!current.value.pack.meta?.eyes,
  );
  // Face skin recoloring: available whenever a face layer and its detected skin color exist.
  const origSkin = computed<RGB | null>(() => {
    const s = current.value?.pack.meta?.skin;
    return Array.isArray(s) && s.length === 3 ? (s as RGB) : null;
  });
  const canFaceTint = computed(() => !!current.value?.pack.layers.face && !!origSkin.value);
  const faceShown = computed<RGB>(() => faceTint.value ?? origSkin.value ?? [251, 242, 230]);
  const facePicked = computed(() => !!faceTint.value);
  function setFaceHex(h: string) {
    faceTint.value = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
  }
  async function updateRecoloredFace(seq: number) {
    const c = current.value;
    const base = origSkin.value;
    const target = faceTint.value;
    if (!c?.pack.layers.face || !base || !target) {
      if (seq === faceSeq) recoloredFace.value = null;
      return;
    }
    if (!faceCache || faceCache.src !== c.pack.layers.face) {
      try {
        const prepared = await prepareFaceCache(c.pack.layers.face, base);
        if (seq !== faceSeq) return;
        faceCache = prepared;
      } catch (err) {
        console.error(err);
        return;
      }
    }
    if (seq !== faceSeq) return;
    recoloredFace.value = renderRecoloredFace(faceCache, target);
  }
  watch([current, faceTint], () => {
    const seq = ++faceSeq;
    if (faceRaf) cancelAnimationFrame(faceRaf);
    if (!faceTint.value) {
      recoloredFace.value = null;
      return;
    }
    faceRaf = requestAnimationFrame(() => {
      faceRaf = 0;
      void updateRecoloredFace(seq);
    });
  });
  onBeforeUnmount(() => {
    if (faceRaf) cancelAnimationFrame(faceRaf);
  });
  const detectedEyes = computed<[RGB, RGB] | null>(() => {
    const c = (current.value?.pack.meta?.eyes as { color?: RGB | [RGB, RGB] } | undefined)?.color;
    return !c ? null : typeof c[0] === 'number' ? [c as RGB, c as RGB] : (c as [RGB, RGB]);
  });
  /** The character's eyes have two colors (detected), so each eye gets its own picker. */
  const twoEyes = computed(() => {
    const c = (current.value?.pack.meta?.eyes as { color?: unknown[] } | undefined)?.color;
    return !!c && typeof c[0] !== 'number';
  });
  /** One picker per eye: the eyes have two colors, or they were split by hand. */
  const eyeSplit = computed(() => twoEyes.value || (!!eyeTint.value && isPair(eyeTint.value)));
  // per eye [left, right]: the hand-picked color, else the detected one (as the maker may have darkened it)
  const eyeTints = computed<[RGB | null, RGB | null]>(() => {
    const t = eyeTint.value;
    return !t ? [null, null] : isPair(t) ? t : [t, t];
  });
  const eyeShown = computed<[RGB, RGB]>(() => {
    const d = detectedEyes.value ?? [[0, 0, 0], [0, 0, 0]];
    const l = current.value?.base.eyes?.light as number | [number, number] | undefined;
    const ls = Array.isArray(l) ? l : [l ?? 1, l ?? 1];
    return [0, 1].map((k) => eyeTints.value[k] ?? (d[k].map((v) => Math.min(255, Math.round(v * ls[k]))) as RGB)) as [RGB, RGB];
  });
  /** Some eye's color was picked by hand. */
  const eyePicked = computed(() => eyeTints.value.some((c) => c));
  /** "Back to automatic" has something to undo: a picked color, or eyes split by hand. */
  const eyeCanReset = computed(() => eyePicked.value || (eyeSplit.value && !twoEyes.value));
  /** Pick a color: for both eyes, or for one (0 = left, 1 = right, as on the picture). */
  function setEyeHex(h: string, eye?: 0 | 1) {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
    if (eye === undefined) return void (eyeTint.value = c);
    const pair = [...eyeTints.value] as [RGB | null, RGB | null];
    pair[eye] = c;
    eyeTint.value = pair;
  }
  const hasEyes = computed(() => !!current.value?.base.eyes);
  const hasFrontExtra = computed(() => !!current.value?.pack.layers.frontExtra);
  // With a hand-picked color (for both eyes) the brightness slider has nothing left to do.
  const visibleTweaks = computed(() =>
    current.value
      ? TWEAKS.filter(
          (tw) =>
            (tw.key === 'frontOpacity' ? hasFrontExtra.value : !tw.needs || tw.needs(current.value!.base)) &&
            !(tw.key === 'eyeLight' && eyeTints.value.every((c) => c)),
        )
      : [],
  );
  /** What the preview shows: the built pack with the slider values and color tints applied. */
  const draft = computed<AvatarPack | null>(() => {
    const c = current.value;
    if (!c) return null;
    const rig = applyTweaks(c.base, tweaks);
    if (rig.eyes) {
      const t = eyeTint.value;
      if (canTint.value && t && eyePicked.value) rig.eyes.tint = t;
      else delete rig.eyes.tint;
      if (eyeStyle.value === 'wuwa') rig.eyes.style = 'wuwa';
      else delete rig.eyes.style;
    }
    if (c.pack.layers.frontExtra) {
      rig.frontExtra = {
        ...(rig.frontExtra || {}),
        mode: frontExtraMode.value,
        opacity: tweaks.frontOpacity ?? c.base.frontExtra?.opacity ?? 1,
      };
    }
    const isV2 =
      c.pack.version === 2 ||
      !!c.pack.layers.backExtra ||
      !!c.pack.layers.frontExtra ||
      eyeStyle.value === 'wuwa';
    const version = isV2 ? 2 : 1;
    const faceUrl = recoloredFace.value;
    const fTint = faceTint.value;
    if (faceUrl && fTint) {
      return {
        ...c.pack,
        version,
        rig,
        layers: { ...c.pack.layers, face: faceUrl },
        meta: { ...c.pack.meta, skin: [...fTint] as RGB },
      };
    }
    return { ...c.pack, version, rig };
  });
  const layers = computed(() => LAYERS.filter((k) => draft.value?.layers[k]).map((k) => ({ key: k, src: draft.value!.layers[k]! })));

  // skin color: pick it on picture ① if the automatic guess split hair and face wrongly
  const picking = ref(false);
  const skinCss = computed(() => (draft.value?.meta?.skin ? `rgb(${draft.value.meta.skin.join(',')})` : 'transparent'));
  function pickedSkin(c: RGB) {
    picking.value = false;
    if (!current.value) return;
    current.value.skin = c;
    build();
  }
  function autoSkin() {
    if (!current.value) return;
    current.value.skin = null;
    build();
  }

  // ---------- save / export ----------
  watch(name, (n) => {
    if (current.value) current.value.name = n.trim();
  });
  const displayName = computed(() => name.value.trim() || (current.value ? t('maker.preview.newName') : 'Rin Bot'));
  const fileName = computed(() => (current.value?.name || 'my-avatar').replace(/[\\/:*?"<>|\s]+/g, '-') + '.json');
  const embedCode = computed(
    () =>
      `<script src="bot-avatar.js"><\/script>\n\n` +
      `<!-- ${t('maker.step4.embedPage')} -->\n<bot-avatar pack="${fileName.value}" track="page" style="width: 200px"></bot-avatar>\n\n` +
      `<!-- ${t('maker.step4.embedHover')} -->\n` +
      `<a data-bot-zone>\n  <bot-avatar pack="${fileName.value}"></bot-avatar> ${current.value?.name || t('maker.step4.embedName')}\n</a>`,
  );
  async function buildExportPack(): Promise<AvatarPack> {
    if (faceTint.value) await updateRecoloredFace(++faceSeq);
    const pack = draft.value!;
    let layers = pack.layers;
    if (recoloredFace.value && layers.face) {
      try {
        layers = { ...layers, flat: await composeFlatLayer(layers) };
      } catch (err) {
        console.error(err);
      }
    }
    return { ...pack, layers, name: current.value!.name, created: current.value!.pack.created };
  }

  async function download() {
    if (!draft.value) return;
    const packed = await buildExportPack();
    // 导出前跑一遍浏览器实时 9 宫格极限视角质检（提示不阻断，结果同时展示在质检面板）
    try {
      qaRunning.value = true;
      const report = await runBrowser9GridQa(packed);
      qaReport.value = report;
      saveStatus.value = report.ok
        ? { raw: `9 宫格质检通过 ✓（边界裁切 0px · 下巴暗碗 ${report.chinDarkBowlRatio}）` }
        : { raw: `9 宫格质检未通过：边界裁切 ${report.borderClipPx}px · 下巴暗碗 ${report.chinDarkBowlRatio}（仍可导出，建议先调整）`, error: true };
    } catch (err) {
      console.error(err);
    } finally {
      qaRunning.value = false;
    }
    const blob = new Blob([JSON.stringify(packed)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: fileName.value });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- browser 9-grid extreme-angle QA ----------
  const qaRunning = ref(false);
  const qaReport = shallowRef<QaReport | null>(null);
  async function runQa() {
    if (!draft.value || qaRunning.value) return;
    qaRunning.value = true;
    try {
      const packed = await buildExportPack();
      const report = await runBrowser9GridQa(packed);
      qaReport.value = report;
      saveStatus.value = report.ok
        ? { raw: `9 宫格质检通过 ✓（边界裁切 0px · 下巴暗碗 ${report.chinDarkBowlRatio}）` }
        : { raw: `9 宫格质检未通过：边界裁切 ${report.borderClipPx}px · 下巴暗碗 ${report.chinDarkBowlRatio}`, error: true };
    } catch (err) {
      console.error(err);
      saveStatus.value = { raw: `质检运行失败：${(err as Error).message || err}`, error: true };
    } finally {
      qaRunning.value = false;
    }
  }
  // ---------- one-click push to the local desktop pet (Phase 10) ----------
  const pushingDesktop = ref(false);
  const pushStatusText = ref('');
  async function pushToDesktop() {
    if (!draft.value || pushingDesktop.value) return;
    pushingDesktop.value = true;
    pushStatusText.value = '';
    try {
      const packed = await buildExportPack();
      const res = await fetch('http://127.0.0.1:18765/api/import-pack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: `${packed.name || 'custom'}.json`, pack: packed }),
      });
      const data = await res.json();
      pushStatusText.value = data.ok
        ? `🎉 已成功热加载到桌面宠物：${data.name}`
        : data.cancelled
          ? '已在桌面端取消导入'
          : `导入失败：${data.error}`;
    } catch {
      pushStatusText.value = '未检测到本地运行中的桌面宠物（请先启动 pnpm pet 或 WuWaBotPet.exe）';
    } finally {
      pushingDesktop.value = false;
    }
  }

  async function save() {
    const c = current.value;
    if (!c) return;
    c.name = name.value.trim() || c.name || t('maker.preview.newName');
    name.value = c.name;
    try {
      const packed = await buildExportPack();
      const sources =
        mode.value === 'svg'
          ? svgFile.value
            ? { mode: 'svg' as const, svg: svgFile.value, roles: Object.fromEntries(svgLayers.value.map((l) => [l.id, l.role])) }
            : undefined
          : files.front && files.nofront
            ? { mode: 'classic' as const, front: files.front, nofront: files.nofront, ...(files.recolor ? { recolor: files.recolor } : {}) }
            : undefined;
      await AvatarStore.put({
        id: c.id,
        name: c.name,
        created: c.pack.created,
        pack: packed,
        base: c.base,
        tweaks: { ...tweaks },
        eyeTint: eyeTint.value,
        faceTint: faceTint.value,
        ...(faceTint.value && c.pack.layers.face ? { baseFace: c.pack.layers.face, baseSkin: origSkin.value ?? undefined } : {}),
        skin: c.skin,
        ...(sources ? { sources } : {}),
      } as SavedAvatar);
      saveStatus.value = { key: 'maker.step4.saved' };
      isSaved.value = true;
      refreshSaved();
    } catch (err) {
      console.error(err);
      saveStatus.value = { key: 'maker.step4.saveFailed', error: true };
    }
  }

  // ---------- saved avatars ----------
  function openRecord(rec: SavedAvatar) {
    files.front = files.nofront = files.recolor = null;
    svgFile.value = null;
    svgFileName.value = '';
    svgLayers.value = [];
    const recMode = rec.sources && 'mode' in rec.sources ? rec.sources.mode || 'classic' : 'classic';
    let hasSources = false;
    if (rec.sources) {
      if (recMode === 'svg' && 'svg' in rec.sources && rec.sources.svg) {
        mode.value = 'svg';
        hasSources = true;
        // Parse layers asynchronously without overwriting the loaded pack/tweaks
        void setSvg(rec.sources.svg, rec.sources.roles, false).then(() => {
          builtVer.value = srcVer.value;
          status.value = {};
        });
      } else if (recMode === 'classic' && 'nofront' in rec.sources) {
        mode.value = 'classic';
        files.front = rec.sources.front ?? null;
        files.nofront = rec.sources.nofront ?? null;
        files.recolor = rec.sources.recolor ?? null;
        hasSources = !!(files.front && files.nofront);
      }
    }
    fileVer++;
    builtVer.value = ++srcVer.value; // the saved avatar was built from these
    const base = rec.base || structuredClone(rec.pack.rig);
    const basePack: AvatarPack = rec.baseFace
      ? {
          ...rec.pack,
          layers: { ...rec.pack.layers, face: rec.baseFace },
          meta: rec.baseSkin ? { ...rec.pack.meta, skin: rec.baseSkin } : rec.pack.meta,
        }
      : rec.pack;
    adopt(
      { id: rec.id, name: rec.name, base, pack: basePack, skin: (rec.skin as RGB) || null, fileVer },
      { ...defaultTweaks(base), ...rec.tweaks },
      (rec.eyeTint as EyeTint) ?? null,
      (rec.faceTint as RGB) ?? null,
    );
    name.value = rec.name;
    notes.value = [];
    isSaved.value = true;
    saveStatus.value = {};
    status.value = hasSources ? {} : { key: 'maker.step2.noSources' };
    scrollTo({ top: 0, behavior: 'smooth' });
  }
  async function remove(rec: SavedAvatar) {
    if (!confirm(t('maker.saved.confirm', { name: rec.name }))) return;
    await removeSaved(rec.id);
  }
  async function importFile(f: File) {
    try {
      const pack = JSON.parse(await f.text());
      if (pack.format !== 'bot-avatar-pack') throw new Error(t('maker.saved.notPack'));
      pack.meta ??= { skin: [0, 0, 0], notes: [] };
      openRecord({ id: newId(), name: pack.name || f.name.replace(/\.json$/, ''), created: pack.created || new Date().toISOString(), pack });
      isSaved.value = false;
    } catch (err) {
      alert(t('maker.saved.importFailed', { msg: (err as Error).message || String(err) }));
    }
  }

  return {
    mode,
    files, svgFile, svgFileName, svgLayers, svgParsing, canBuild, stale, setFile, setSvg, setSvgRole, build, building, statusText, status, notesText,
    current, tweaks, visibleTweaks, eyeStyle, frontExtraMode, hasEyes, hasFrontExtra, eyeTint, canTint, eyeShown, eyeSplit, twoEyes, eyePicked, eyeCanReset, setEyeHex,
    faceTint, canFaceTint, faceShown, facePicked, setFaceHex, draft, layers,
    picking, skinCss, pickedSkin, autoSkin,
    name, isSaved, saveStatus, saveStatusText, displayName, fileName, embedCode, download, save,
    qaRunning, qaReport, runQa,
    pushingDesktop, pushStatusText, pushToDesktop,
    openRecord, remove, importFile,
  };
}

export type Maker = ReturnType<typeof createMaker>;
const KEY: InjectionKey<Maker> = Symbol('maker');
export const provideMaker = (m: Maker) => provide(KEY, m);
export function useMaker(): Maker {
  const m = inject(KEY);
  if (!m) throw new Error('useMaker() outside the Maker page');
  return m;
}

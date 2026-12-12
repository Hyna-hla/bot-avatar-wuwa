// Browser-side 9-grid extreme-angle QA for exported avatar packs.
// Mirrors tools/wuwa-pipeline/qa-grid.mjs: at 9 extreme yaw/pitch poses the canvas border
// must stay fully transparent (borderClipPx === 0) and the upturned chin must not show a
// dark-bowl artifact (chinDarkBowlRatio < 0.02). Runs entirely in the live WebGL engine.
import '@bot-avatar/core';
import type { AvatarPack, BotAvatarElement } from '@bot-avatar/core';

export interface QaCell {
  yaw: number;
  pitch: number;
  clipPx: number;
  previewUrl: string;
}

export interface QaReport {
  ok: boolean;
  borderClipPx: number;
  chinDarkBowlRatio: number;
  cells: QaCell[];
}

type QaElement = BotAvatarElement & {
  canvas?: HTMLCanvasElement;
  load?: () => Promise<void>;
  applyPose?: () => void;
};

const ANGLES: Array<[number, number]> = [
  [-18, -12], [0, -12], [18, -12],
  [-18, 0], [0, 0], [18, 0],
  [-18, 8], [0, 8], [18, 8],
];

export async function runBrowser9GridQa(packJson: AvatarPack): Promise<QaReport> {
  const tempId = `__qa_probe_${Date.now()}`;
  window.BotAvatar.define(tempId, packJson);
  const el = document.createElement('bot-avatar') as QaElement;
  el.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:256px;height:256px;';
  // 'rig' references a defined pack id ('pack' is a URL attribute in this engine).
  el.setAttribute('rig', tempId);
  el.setAttribute('track', 'none');
  el.setAttribute('blink', 'off');
  document.body.appendChild(el);
  try {
    await el.load?.();
    // wait until the textures are actually on the element (load() resolves after draw)
    const t0 = Date.now();
    while (!(el as unknown as { tex?: unknown }).tex && Date.now() - t0 < 4000) {
      await new Promise((r) => setTimeout(r, 30));
    }

    const cells: QaCell[] = [];
    let totalBorderClipPx = 0;
    let maxChinDarkRatio = 0;

    for (const [yaw, pitch] of ANGLES) {
      el.setAttribute('pose', `${yaw} ${pitch}`);
      el.applyPose?.();
      await new Promise((r) => requestAnimationFrame(r));
      const cvs = el.canvas || (el.shadowRoot?.querySelector('canvas') as HTMLCanvasElement | null);
      if (!cvs) throw new Error('QA probe: no display canvas');
      const ctx = cvs.getContext('2d');
      if (!ctx) throw new Error('QA probe: no 2d context');
      const { width: w, height: h } = cvs;
      const img = ctx.getImageData(0, 0, w, h).data;

      // 1. any non-transparent pixel (alpha >= 16) touching the four canvas borders = clipping
      let clipPx = 0;
      for (let x = 0; x < w; x++) {
        if (img[x * 4 + 3] >= 16) clipPx++;
        if (img[((h - 1) * w + x) * 4 + 3] >= 16) clipPx++;
      }
      for (let y = 1; y < h - 1; y++) {
        if (img[(y * w) * 4 + 3] >= 16) clipPx++;
        if (img[(y * w + (w - 1)) * 4 + 3] >= 16) clipPx++;
      }
      totalBorderClipPx += clipPx;

      // 2. upturned poses (pitch < 0): dark-bowl artifact ratio in the chin region
      if (pitch < 0) {
        let chinTotal = 0;
        let chinDark = 0;
        for (let y = Math.floor(h * 0.68); y < Math.floor(h * 0.86); y++) {
          for (let x = Math.floor(w * 0.36); x < Math.floor(w * 0.64); x++) {
            const i = (y * w + x) * 4;
            if (img[i + 3] > 200) {
              chinTotal++;
              const luma = (0.299 * img[i] + 0.587 * img[i + 1] + 0.114 * img[i + 2]) / 255;
              if (luma < 0.22) chinDark++;
            }
          }
        }
        const ratio = chinTotal > 0 ? chinDark / chinTotal : 0;
        if (ratio > maxChinDarkRatio) maxChinDarkRatio = ratio;
      }
      cells.push({ yaw, pitch, clipPx, previewUrl: cvs.toDataURL('image/png') });
    }

    return {
      ok: totalBorderClipPx === 0 && maxChinDarkRatio < 0.02,
      borderClipPx: totalBorderClipPx,
      chinDarkBowlRatio: Number(maxChinDarkRatio.toFixed(4)),
      cells,
    };
  } finally {
    el.remove();
    window.BotAvatar.undefine?.(tempId);
  }
}
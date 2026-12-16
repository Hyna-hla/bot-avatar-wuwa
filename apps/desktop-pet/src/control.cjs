'use strict';

// Pure validation / formatting helpers shared by the control-center window,
// the main process and unit tests. No Electron or filesystem dependencies.

const BOOLEAN_SETTINGS = [
  'followCursor',
  'ambientIdle',
  'showHudPill',
  'sfxMute',
  'autoGhostInGame',
  'bridgeEnabled',
  'perchOnActiveWindow',
  'buddyEnabled',
  'lockedClickThrough',
];
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * Accept only plain HTTP loopback URLs (no credentials, query, hash or foreign hosts).
 * Returns the normalized base URL without a trailing slash, or null.
 */
function normalizeLoopbackBaseUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:') return null;
    if (!LOOPBACK_HOSTS.has(url.hostname)) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    const pathname = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${pathname}`;
  } catch {
    return null;
  }
}

function validateLlmConfig(raw, fallback = {}) {
  const merged = { ...fallback, ...(raw && typeof raw === 'object' ? raw : {}) };
  const baseUrl = normalizeLoopbackBaseUrl(merged.baseUrl);
  if (!baseUrl) {
    return { ok: false, error: '模型地址仅支持本机回环 http://127.0.0.1 或 http://localhost' };
  }
  const model = String(merged.model || '').trim().slice(0, 80);
  if (!model) return { ok: false, error: '请填写模型名称' };
  const apiKey = String(merged.apiKey || '').trim().slice(0, 200);
  return { ok: true, value: { enabled: Boolean(merged.enabled), baseUrl, apiKey, model } };
}

/**
 * Validate an untrusted patch coming from the control-center renderer.
 * Unknown keys are ignored; any invalid known key rejects the whole patch.
 */
function sanitizeSettingsPatch(patch, characters, currentLlmConfig) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, error: '无效的设置数据' };
  }
  const chars = Array.isArray(characters) ? characters : [];
  const hasCharacter = (id) => chars.some((c) => c.id === id);
  const clean = {};

  for (const key of Object.keys(patch)) {
    const value = patch[key];
    switch (key) {
      case 'character':
        if (!hasCharacter(value)) return { ok: false, error: '角色不存在' };
        clean.character = value;
        break;
      case 'buddyCharacter':
        if (!hasCharacter(value)) return { ok: false, error: '副宠角色不存在' };
        clean.buddyCharacter = value;
        break;
      case 'size':
        if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, error: '尺寸必须是数字' };
        clean.size = Math.max(130, Math.min(420, Math.round(value)));
        break;
      case 'maxFps':
        if (![0, 30, 60, 120].includes(value)) return { ok: false, error: '不支持的帧率' };
        clean.maxFps = value;
        break;
      case 'ttsMode':
        if (!['off', 'system', 'sovits'].includes(value)) return { ok: false, error: '不支持的语音模式' };
        clean.ttsMode = value;
        break;
      case 'grooveBpm':
        if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, error: 'BPM 必须是数字' };
        clean.grooveBpm = Math.max(0, Math.min(200, Math.round(value)));
        break;
      case 'bridgePort':
        if (!Number.isInteger(value) || value < 1 || value > 65535) return { ok: false, error: '端口需在 1-65535 之间' };
        clean.bridgePort = value;
        break;
      case 'llmConfig': {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: '无效的模型配置' };
        const checked = validateLlmConfig(value, currentLlmConfig || {});
        if (!checked.ok) return checked;
        clean.llmConfig = checked.value;
        break;
      }
      case 'persona': {
        const characterId = value?.characterId;
        if (!hasCharacter(characterId)) return { ok: false, error: '角色不存在' };
        const systemPrompt = String(value?.systemPrompt ?? '').slice(0, 4000);
        clean.persona = { characterId, systemPrompt };
        break;
      }
      default:
        if (BOOLEAN_SETTINGS.includes(key)) {
          if (typeof value !== 'boolean') return { ok: false, error: `${key} 必须是布尔值` };
          clean[key] = value;
        }
        break;
    }
  }
  return { ok: true, clean };
}

/** Format a persisted pomodoro deadline for the HUD and the control center. */
function describePomodoro(endsAt, now = Date.now()) {
  const remainingMs = Number.isFinite(endsAt) && endsAt > now ? endsAt - now : 0;
  if (remainingMs <= 0) return { active: false, remainingMs: 0, text: '' };
  const totalSec = Math.ceil(remainingMs / 1000);
  const minutes = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const seconds = String(totalSec % 60).padStart(2, '0');
  return { active: true, remainingMs, text: `${minutes}:${seconds}` };
}

module.exports = {
  BOOLEAN_SETTINGS,
  normalizeLoopbackBaseUrl,
  validateLlmConfig,
  sanitizeSettingsPatch,
  describePomodoro,
};
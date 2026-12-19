'use strict';

const fs = require('node:fs');
const { presets, validateLlmConfig } = require('./providers.cjs');
const { normalizeDock } = require('./edge.cjs');

function normalizeSettings(raw, characters) {
  const defaults = {
    character: 'aemeath',
    size: 220,
    x: null,
    y: null,
    followCursor: true,
    maxFps: 60,
    lockedClickThrough: false,
    ambientIdle: true,
    showHudPill: false,
    waveplateBase: 0,
    waveplateSyncedAt: 0,
    waveplateNotifiedLevel: 0, // 0 = none, 180 = notified 180, 240 = notified full
    bridgeEnabled: true,
    bridgePort: 18765,
    autoGhostInGame: true,
    llmConfig: { enabled: false, provider: 'openai', baseUrl: presets.openai.baseUrl, model: presets.openai.model },
    edgeSnap: true,
    dock: null,
    customPersonas: {}, // { [characterId]: { name, systemPrompt, greeting } }
    grooveBpm: 0, // 🎵 听歌节拍律动（0 = 关闭，零待机 RAF 红线）
    sfxMute: false, // 戳戳啵唧音效静音开关
    ttsMode: 'off', // 🔊 离线语音：off | system | sovits（100% 本地，零云端）
    buddy: {
      enabled: false,
      dock: null,
      character: 'rover-female',
      size: 200,
      x: null,
      y: null,
    },
    perchOnActiveWindow: false, // 🪟 Win32 窗口顶框栖息（仅 Windows + koffi 可用时显示开关）
    pomodoroEndsAt: 0, // ⏱️ 专注番茄钟截止时间（epoch ms，跨重启恢复）
  };
  const result = { ...defaults, ...raw };
  result.buddy = { ...defaults.buddy, ...raw?.buddy };
  // Old loopback preferences never opt the user into an external service.
  const checked = validateLlmConfig(raw?.llmConfig);
  result.llmConfig = checked.ok ? checked.value : defaults.llmConfig;
  for (const [pet, fallback, max] of [[result, defaults, 480], [result.buddy, defaults.buddy, 360]]) {
    pet.dock = result.edgeSnap === false ? null : normalizeDock(pet.dock);
    if (!characters.some(c => c.id === pet.character)) pet.character = fallback.character;
    if (!Number.isFinite(pet.size) || pet.size < 120 || pet.size > max) pet.size = fallback.size;
    for (const axis of ['x', 'y']) {
      pet[axis] = Number.isFinite(pet[axis]) ? Math.round(pet[axis]) : null;
    }
  }
  for (const key of Object.keys(defaults)) {
    if (typeof defaults[key] === 'boolean' && typeof result[key] !== 'boolean') result[key] = defaults[key];
  }
  if (typeof result.buddy.enabled !== 'boolean') result.buddy.enabled = false;
  if (![0, 30, 60, 120].includes(result.maxFps)) result.maxFps = defaults.maxFps;
  if (!Number.isInteger(result.bridgePort) || result.bridgePort < 1 || result.bridgePort > 65535) {
    result.bridgePort = defaults.bridgePort;
  }
  for (const key of ['waveplateBase', 'waveplateSyncedAt', 'waveplateNotifiedLevel', 'grooveBpm', 'pomodoroEndsAt']) {
    if (!Number.isFinite(result[key])) result[key] = defaults[key];
  }
  if (!result.customPersonas || typeof result.customPersonas !== 'object' || Array.isArray(result.customPersonas)) {
    result.customPersonas = {};
  }
  return result;
}

// Resolve the path at commit time so a portable-mode migration cannot strand pending changes.
function createSettingsStore(resolvePath, snapshot) {
  let timer;
  function flush() {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    try {
      const file = resolvePath();
      const temp = file + '.tmp';
      fs.writeFileSync(temp, JSON.stringify(snapshot(), null, 2), { flush: true });
      fs.renameSync(temp, file);
    } catch (error) {
      console.error('Could not save desktop pet settings', error);
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(flush, 150);
  }
  function load(characters) {
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(resolvePath(), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Could not load desktop pet settings', error);
    }
    return normalizeSettings(raw, characters);
  }
  return { load, schedule, flush };
}

module.exports = { createSettingsStore, normalizeSettings };

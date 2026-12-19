'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  globalShortcut,
  powerMonitor,
  nativeImage,
  dialog,
  shell,
} = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {
  sanitizeSettingsPatch,
  validateLlmConfig,
  describePomodoro,
} = require('./control.cjs');

const { dockAt, dockLayout, slideDock } = require('./edge.cjs');
const { presets, sameEndpoint } = require('./providers.cjs');
let sessionKey = '';
let chatRevision = 0;
let connectionTest;

const BUILTIN_CHARACTERS = [
  { id: 'shorekeeper', name: '守岸人 (Shorekeeper)', greet: '我会一直在这里守望你。', builtin: true },
  { id: 'aemeath', name: '爱弥斯 (Aemeath)', greet: '今天也打起精神出发吧~ ♪', builtin: true },
  { id: 'qingxiao', name: '清宵 (Qingxiao)', greet: '流云随风，心境澄明。', builtin: true },
  { id: 'lily', name: '莉莉 (Lily)', greet: '白百合今日也开得正好呢。', builtin: true },
  { id: 'denia', name: '达妮娅 (Denia)', greet: '群星的轨迹，捕捉到啦！', builtin: true },
  { id: 'rover-female', name: '女漂泊者 (Rover F)', greet: '收到，随时准备行动。', builtin: true },
  { id: 'rover-male', name: '男漂泊者 (Rover M)', greet: '嗯，交给我吧。', builtin: true },
];

const SIZE_PRESETS = [
  { label: '小巧 (160px)', size: 160 },
  { label: '标准 (220px)', size: 220 },
  { label: '大号 (290px)', size: 290 },
  { label: '特大 (360px)', size: 360 },
];

const WAVEPLATE_MAX = 240;
const WAVEPLATE_MS_PER_PT = 6 * 60 * 1000; // 6 minutes per Waveplate

// Prefer the bundled package.json so dev runs, temp QA copies and packaged
// builds all report the real pet version instead of Electron's own version.
let cachedAppVersion;
function appVersion() {
  if (cachedAppVersion) return cachedAppVersion;
  try {
    cachedAppVersion = String(require('../package.json').version || '');
  } catch {}
  if (!cachedAppVersion) cachedAppVersion = app.getVersion();
  return cachedAppVersion;
}

// Window span gives generous transparent bleed around wide halos, ribbons & horns so 0px ever clips
const winSpanFor = (petSize) => Math.round(petSize * 1.92);

/**
 * 严格校验 URL 是否属于 100% 纯本地资源或本机回环服务（供单测与主进程防火墙共用）
 */
function isStrictlyLocalUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return false;
  if (s.startsWith('file:') || s.startsWith('data:') || s.startsWith('blob:') || s.startsWith('devtools:') || s.startsWith('chrome-extension:')) {
    return true;
  }
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'ws:') return false;
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
  } catch {
    return false;
  }
}

/**
 * Phase 13: Electron 全局断网护栏 — 渲染进程发出的一切非回环请求物理级硬阻断。
 * 模型请求仅由主进程按用户配置发出。
 */
function installPureLocalNetworkGuard() {
  const { session } = require('electron');
  if (!session || !session.defaultSession) return;
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (isStrictlyLocalUrl(details.url)) {
      callback({ cancel: false });
    } else {
      // 物理级硬阻断一切发往公网的请求
      callback({ cancel: true });
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let win = null;
let tray = null;
let dragTimer = null;
let companionTimer = null;
let pomodoroTickTimer = null;
let dragOffset = null;
let dragTarget = null; // 当前被拖拽的窗口（主宠 win 或副宠 buddyWin）
let lastActivityAt = Date.now();
let pomodoroEndsAt = 0;
let pomodoroRestored = false;
let customCharacters = [];
let petHidden = false;
const activeShortcuts = { chat: null, cycle: 'Ctrl+Shift+K', ghost: 'Ctrl+Shift+M', hide: 'Ctrl+Shift+H' };

// Explicitly tell Windows 11 DWM to NEVER draw a 1px window border or corner frame around the transparent pet window!
// Fast path: koffi FFI synchronous DwmSetWindowAttribute (<0.5ms, zero startup flash); fallback: original PowerShell P/Invoke.
let cachedDwmSetAttr = undefined;
function getKoffiDwmSetter() {
  if (cachedDwmSetAttr !== undefined) return cachedDwmSetAttr;
  try {
    const koffi = require('koffi');
    const dwmapi = koffi.load('dwmapi.dll');
    cachedDwmSetAttr = dwmapi.func('int __stdcall DwmSetWindowAttribute(void *hwnd, uint32_t dwAttribute, const void *pvAttribute, uint32_t cbAttribute)');
  } catch {
    cachedDwmSetAttr = null;
  }
  return cachedDwmSetAttr;
}

function stripWin11DwmBorder(browserWin) {
  if (process.platform !== 'win32' || !browserWin || browserWin.isDestroyed()) return;

  // 快速路径：通过 koffi 在 < 0.5ms 内同步写入 DwmSetWindowAttribute，彻底消除启动 1px 白边闪烁
  const dwmSet = getKoffiDwmSetter();
  if (dwmSet) {
    try {
      const hwndBuf = browserWin.getNativeWindowHandle();
      // Electron 在 64 位 Windows 返回 8 字节 HWND 指针 Buffer，32 位返回 4 字节
      const hwndAddr = hwndBuf.length >= 8 ? Number(hwndBuf.readBigUInt64LE(0)) : hwndBuf.readUInt32LE(0);
      const borderNone = Buffer.alloc(4);
      borderNone.writeUInt32LE(0xFFFFFFFE, 0); // DWMWA_BORDER_COLOR (34) = DWMWA_COLOR_NONE
      const cornerDoNotRound = Buffer.alloc(4);
      cornerDoNotRound.writeInt32LE(1, 0);     // DWMWA_WINDOW_CORNER_PREFERENCE (33) = DWMWCP_DONOTROUND
      const ncDisabled = Buffer.alloc(4);
      ncDisabled.writeInt32LE(1, 0);           // DWMWA_NCRENDERING_POLICY (2) = DWMNCRP_DISABLED

      dwmSet(hwndAddr, 34, borderNone, 4);
      dwmSet(hwndAddr, 33, cornerDoNotRound, 4);
      dwmSet(hwndAddr, 2, ncDisabled, 4);
      return;
    } catch {
      // 若 FFI 调用异常，继续走下方 PowerShell 兜底逻辑
    }
  }

  // 兜底路径：保留原版 PowerShell P/Invoke DwmSetWindowAttribute 调用
  try {
    const buf = browserWin.getNativeWindowHandle();
    const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0).toString() : buf.readUInt32LE(0).toString();
    const ps = [
      'Add-Type -TypeDefinition @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public static class Win11Dwm {',
      '  [DllImport("dwmapi.dll")]',
      '  public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref uint val, int size);',
      '}',
      '"@;',
      `$h = [IntPtr]::new([Int64]::Parse('${hwnd}'));`,
      '$noBorder = [uint32]4294967294; [Win11Dwm]::DwmSetWindowAttribute($h, 34, [ref]$noBorder, 4) | Out-Null;',
      '$noRound  = [uint32]1;          [Win11Dwm]::DwmSetWindowAttribute($h, 33, [ref]$noRound,  4) | Out-Null;',
      '$ncOff    = [uint32]1;          [Win11Dwm]::DwmSetWindowAttribute($h, 2,  [ref]$ncOff,    4) | Out-Null;',
    ].join('\n');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: 5000 },
      () => {},
    );
  } catch {}
}

function settingsPath() {
  return path.join(resolveStorageRoot(), 'wuwa-pet-settings.json');
}

function customPacksDir() {
  const d = path.join(resolveStorageRoot(), 'custom-packs');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

// ---------------------------------------------------------------------------
// Phase 13: 真·绿色便携模式 — 优先识别程序同级 ./data 目录（U 盘即插即用），
// 否则回退 app.getPath('userData')，向后完全兼容。
// ---------------------------------------------------------------------------
function getExeSiblingDataDir() {
  // 打包后位于 WuWaBotPet.exe 同级 ./data；开发模式下位于 apps/desktop-pet/data
  const baseDir = app.isPackaged ? path.dirname(process.execPath) : path.resolve(__dirname, '..');
  return path.join(baseDir, 'data');
}

function resolveStorageRoot() {
  const portableDir = getExeSiblingDataDir();
  const portableFlag = path.join(path.dirname(portableDir), 'portable.flag');
  if (process.argv.includes('--portable') || fs.existsSync(portableDir) || fs.existsSync(portableFlag)) {
    fs.mkdirSync(portableDir, { recursive: true });
    return portableDir;
  }
  return app.getPath('userData');
}

function isPortableModeActive() {
  return resolveStorageRoot() === getExeSiblingDataDir();
}

function enablePortableModeAndMigrate() {
  if (isPortableModeActive()) return;
  settings.flush();
  const oldSettings = settingsPath();
  const oldPacks = customPacksDir();
  const targetRoot = getExeSiblingDataDir();
  const targetPacks = path.join(targetRoot, 'custom-packs');
  fs.mkdirSync(targetPacks, { recursive: true });

  if (fs.existsSync(oldSettings)) {
    fs.copyFileSync(oldSettings, path.join(targetRoot, 'wuwa-pet-settings.json'));
  }
  if (fs.existsSync(oldPacks)) {
    for (const f of fs.readdirSync(oldPacks)) {
      if (f.endsWith('.json')) {
        fs.copyFileSync(path.join(oldPacks, f), path.join(targetPacks, f));
      }
    }
  }
  scanCustomCharacters();
  win?.webContents.send('pet:toast', '已切换为绿色便携模式，数据已迁移至程序同级 data 目录！');
}

function customMetadata(file, raw) {
  if (!raw?.rig || !raw.layers?.face) throw new Error('不是有效的 BotAvatar 角色包 (.json)');
  const slug = file.replace(/\.json$/i, '');
  const id = slug.startsWith('custom-') ? slug : 'custom-' + slug;
  const displayName = raw.name || slug.replace(/^custom-/, '');
  return { id, file, name: '★ ' + displayName, greet: displayName + ' 就位，随时待命！', builtin: false };
}

function scanCustomCharacters() {
  const dir = customPacksDir();
  const list = [];
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    try {
      list.push(customMetadata(file, JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))));
    } catch (error) {
      console.warn('Skipping invalid character', file, error.message);
    }
  }
  customCharacters = list;
}

function allCharacters() {
  return [...BUILTIN_CHARACTERS, ...customCharacters];
}

let state = null;
const { createSettingsStore, normalizeSettings } = require('./settings.cjs');
const settings = createSettingsStore(settingsPath, () => state);
const saveSettings = settings.schedule;

function computeWaveplates() {
  if (!state || !state.waveplateSyncedAt) {
    return { active: false, current: 0, max: WAVEPLATE_MAX, remainMs: 0, etaText: '未同步' };
  }
  const elapsed = Math.max(0, Date.now() - state.waveplateSyncedAt);
  const gained = Math.floor(elapsed / WAVEPLATE_MS_PER_PT);
  const current = Math.min(WAVEPLATE_MAX, Math.max(0, state.waveplateBase + gained));
  if (current >= WAVEPLATE_MAX) {
    return { active: true, current: WAVEPLATE_MAX, max: WAVEPLATE_MAX, remainMs: 0, etaText: '已回满 240/240' };
  }
  const totalNeededMs = (WAVEPLATE_MAX - state.waveplateBase) * WAVEPLATE_MS_PER_PT;
  const remainMs = Math.max(0, totalNeededMs - elapsed);
  const hrs = Math.floor(remainMs / 3600000);
  const mins = Math.ceil((remainMs % 3600000) / 60000);
  const fullDate = new Date(Date.now() + remainMs);
  const hh = String(fullDate.getHours()).padStart(2, '0');
  const mm = String(fullDate.getMinutes()).padStart(2, '0');
  return {
    active: true,
    current,
    max: WAVEPLATE_MAX,
    remainMs,
    etaText: `还剩 ${hrs}h${mins}m (${hh}:${mm}满)`,
  };
}

/**
 * 基于《鸣潮》亚服/国服 UTC+8 每日 04:00 刷新基准，零联网计算每日活跃与每周一周本（战歌重奏/千道门扉）剩余时间
 */
function computeSolarisResets(nowMs = Date.now()) {
  // 将时间戳偏移至以 UTC+8 的 04:00 为零点的虚拟时区 (+4h = +14400000ms)
  const SHIFT_MS = (8 - 4) * 3600 * 1000;
  const shifted = new Date(nowMs + SHIFT_MS);

  // 距离下一个 04:00 每日重置
  const nextDaily = new Date(shifted);
  nextDaily.setUTCHours(24, 0, 0, 0);
  const dailyRemainMs = nextDaily.getTime() - shifted.getTime();

  // 距离下一个周一 04:00 周常重置 (getUTCDay(): 0=周日, 1=周一 ... 6=周六)
  const dayOfWeek = shifted.getUTCDay();
  const daysUntilMon = dayOfWeek === 1 ? 7 : ((8 - dayOfWeek) % 7 || 7);
  const nextWeekly = new Date(shifted);
  nextWeekly.setUTCDate(shifted.getUTCDate() + daysUntilMon);
  nextWeekly.setUTCHours(0, 0, 0, 0);
  const weeklyRemainMs = nextWeekly.getTime() - shifted.getTime();

  const fmt = (ms) => {
    const totalMin = Math.max(0, Math.floor(ms / 60000));
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    return d > 0 ? `${d}天${h}小时` : `${h}小时${m}分`;
  };

  return {
    dailyRemainMs,
    weeklyRemainMs,
    dailyText: `日常刷新剩 ${fmt(dailyRemainMs)}`,
    weeklyText: `周本刷新剩 ${fmt(weeklyRemainMs)}`,
    isSundayNightUrgent: weeklyRemainMs <= 12 * 3600 * 1000, // 周日 16:00 后周本清体力黄金预警
  };
}

function setWaveplates(val) {
  const clamped = Math.max(0, Math.min(WAVEPLATE_MAX, Math.round(val)));
  state.waveplateBase = clamped;
  state.waveplateSyncedAt = Date.now();
  state.waveplateNotifiedLevel = clamped >= 240 ? 240 : clamped >= 180 ? 180 : 0;
  state.showHudPill = true;
  saveSettings();
  pushHudToRenderer();
  rebuildTrayMenu();
  const wp = computeWaveplates();
  win?.webContents.send('pet:play', 'nod');
  win?.webContents.send('pet:toast', `结晶波片已同步: ${wp.current}/240 · ${wp.etaText}`);
}

function startPomodoro(minutes) {
  clearInterval(pomodoroTickTimer);
  if (!minutes || minutes <= 0) {
    pomodoroEndsAt = 0;
    if (state) {
      state.pomodoroEndsAt = 0;
      saveSettings();
    }
    pushHudToRenderer();
    rebuildTrayMenu();
    win?.webContents.send('pet:toast', '已结束专注计时');
    return;
  }
  pomodoroEndsAt = Date.now() + minutes * 60 * 1000;
  state.pomodoroEndsAt = pomodoroEndsAt;
  saveSettings();
  pushHudToRenderer();
  rebuildTrayMenu();
  win?.webContents.send('pet:play', 'nod');
  win?.webContents.send('pet:toast', `开启 ${minutes} 分钟索拉里斯专注陪伴~`);
  pomodoroTickTimer = setInterval(tickPomodoro, 1000);
}

function tickPomodoro() {
  if (pomodoroEndsAt && Date.now() >= pomodoroEndsAt) {
    pomodoroEndsAt = 0;
    clearInterval(pomodoroTickTimer);
    if (state) {
      state.pomodoroEndsAt = 0;
      saveSettings();
    }
    rebuildTrayMenu();
    win?.webContents.send('pet:play', 'cheer');
    win?.webContents.send('pet:toast', '专注完成！辛苦啦漂泊者，站起来休息一下吧~ ♪');
  }
  pushHudToRenderer();
}

// Resume a timer persisted before the app was closed. Wall-clock deadlines keep
// counting through lock/sleep, so only an already-finished timer needs a notice.
function restorePomodoro() {
  if (!state || pomodoroRestored) return;
  pomodoroRestored = true;
  const stored = Number(state.pomodoroEndsAt) || 0;
  if (stored > Date.now()) {
    pomodoroEndsAt = stored;
    clearInterval(pomodoroTickTimer);
    pomodoroTickTimer = setInterval(tickPomodoro, 1000);
    pushHudToRenderer();
    rebuildTrayMenu();
    win?.webContents.send('pet:toast', '欢迎回来，专注计时继续中~');
  } else if (stored > 0) {
    state.pomodoroEndsAt = 0;
    saveSettings();
    win?.webContents.send('pet:toast', '上次的专注计时已经结束啦，辛苦漂泊者~');
  }
}

function pushHudToRenderer() {
  if (!win || win.isDestroyed() || !state) return;
  const wp = computeWaveplates();
  const pomo = describePomodoro(pomodoroEndsAt);
  const pomoText = pomo.active ? `⏱ ${pomo.text}` : '';
  const wpText = state.showHudPill && wp.active ? `⚡ ${wp.current}/240` : '';
  win.webContents.send('pet:hud', { wpText, pomoText });
}

// ---------------------------------------------------------------------------
// Local AI bridge bus: loopback-only HTTP endpoint (127.0.0.1:18765) so external
// agents / scripts can drive the pet: POST /emit {emotion|clip|say|poke|voice},
// GET /status. No CORS headers → cross-origin browser pages cannot read it.
// ---------------------------------------------------------------------------
const http = require('node:http');
let bridgeServer = null;
let gameRunning = false;
const { createGameWatch } = require('./game-watch.cjs');
const gameWatch = createGameWatch(setGameRunning);
const pauses = new Set();
// Temporary game mode must never overwrite the saved user preference.
let gameGhostOverride = null;
function isGhost() {
  return gameGhostOverride ?? state.lockedClickThrough;
}

const EMOTION_MAP = {
  happy: { clip: 'happy', agent: 'idle' },
  joy: { clip: 'happy', agent: 'idle' },
  love: { clip: 'shy', agent: 'idle' },
  shy: { clip: 'shy', agent: 'idle' },
  sad: { clip: 'doze', agent: 'idle' },
  sleepy: { clip: 'doze', agent: 'idle' },
  thinking: { clip: null, agent: 'thinking' },
  speaking: { clip: null, agent: 'speaking' },
  idle: { clip: null, agent: 'idle' },
  alert: { clip: 'surprised', agent: 'idle' },
  surprised: { clip: 'surprised', agent: 'idle' },
  angry: { clip: 'angry', agent: 'idle' },
  dizzy: { clip: 'dizzy', agent: 'idle' },
  cheer: { clip: 'cheer', agent: 'idle' },
  greet: { clip: 'greet', agent: 'idle' },
  wink: { clip: 'wink', agent: 'idle' },
  curious: { clip: 'curious', agent: 'idle' },
};

function dispatchBridgeCommand(cmd, target = win) {
  if (!target || target.isDestroyed() || !state || !cmd || typeof cmd !== 'object') return;
  const emotion = typeof cmd.emotion === 'string' ? cmd.emotion.toLowerCase().trim() : '';
  const mapped = EMOTION_MAP[emotion];
  const clip = typeof cmd.clip === 'string' && cmd.clip ? cmd.clip : mapped?.clip || null;
  const agent = mapped?.agent || (typeof cmd.agent === 'string' ? cmd.agent : null);
  if (agent === 'idle' || agent === 'thinking' || agent === 'speaking') {
    target.webContents.send('pet:bridge-cmd', { type: 'agent', state: agent });
  }
  if (clip) target.webContents.send('pet:play', clip);
  const sayText = typeof cmd.say === 'string' && cmd.say.trim() ? cmd.say : typeof cmd.text === 'string' ? cmd.text : '';
  if (sayText.trim()) target.webContents.send('pet:toast', sayText.trim().slice(0, 120));
  if (typeof cmd.poke === 'number' && cmd.poke > 0) {
    target.webContents.send('pet:bridge-cmd', { type: 'poke', strength: Math.min(0.3, cmd.poke) });
  }
  if (typeof cmd.voice === 'number') {
    target.webContents.send('pet:bridge-cmd', { type: 'voice', amp: Math.max(0, Math.min(1, cmd.voice)) });
  }
  if (typeof cmd.groove === 'number') {
    target.webContents.send('pet:bridge-cmd', { type: 'groove', bpm: Math.max(0, Math.min(200, cmd.groove)) });
  }
  if (typeof cmd.sfxMute === 'boolean') {
    target.webContents.send('pet:bridge-cmd', { type: 'sfx-mute', mute: cmd.sfxMute });
  }
  if (typeof cmd.ttsMode === 'string') {
    const mode = ['off', 'system', 'sovits'].includes(cmd.ttsMode) ? cmd.ttsMode : 'off';
    target.webContents.send('pet:bridge-cmd', { type: 'tts-mode', mode });
  }
}

function syncAudio(target) {
  dispatchBridgeCommand({ sfxMute: state.sfxMute, ttsMode: state.ttsMode }, target);
}

function syncAudioSettings() {
  syncAudio(win);
  if (buddyWin) syncAudio(buddyWin);
}

function startBridgeServer() {
  stopBridgeServer();
  if (!state?.bridgeEnabled) return;
  const port = Number(state.bridgePort) || 18765;
  bridgeServer = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET' && (req.url === '/status' || req.url === '/api/status')) {
      const wp = computeWaveplates();
      res.end(
        JSON.stringify({
          ok: true,
          character: state.character,
          size: state.size,
          ghost: isGhost(),
          gameRunning,
          waveplates: { current: wp.current, max: wp.max, etaText: wp.etaText },
          pomodoroEndsAt,
        }),
      );
      return;
    }
    if (req.method === 'POST' && (req.url === '/emit' || req.url === '/api/act')) {
      req.setEncoding('utf8');
      let body = '';
      let aborted = false;
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 8192) {
          aborted = true;
          req.destroy();
        }
      });
      req.on('end', () => {
        if (aborted) return;
        try {
          dispatchBridgeCommand(JSON.parse(body || '{}'));
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'invalid JSON' }));
        }
      });
      return;
    }
    // Phase 10: 工坊一键推送热接收。仅此路由开放 CORS（浏览器工坊跨域 fetch 需要），
    // 且必须经 Electron dialog 用户亲自确认才写盘，杜绝恶意网页静默导入。
    if (req.url === '/api/import-pack') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
        return;
      }
      req.setEncoding('utf8');
      let body = '';
      let aborted = false;
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 16 * 1024 * 1024) {
          aborted = true;
          req.destroy(); // 上限 16MB 贴图包
        }
      });
      req.on('end', async () => {
        if (aborted) return;
        try {
          const { fileName, pack } = JSON.parse(body || '{}');
          if (!pack || !pack.rig || !pack.layers || !pack.layers.face) {
            throw new Error('invalid_avatar_pack');
          }
          const safeName = String(pack.name || fileName || '新共鸣者').slice(0, 40);
          const choice = await dialog.showMessageBox(win, {
            type: 'question',
            buttons: ['立即载入桌宠', '取消'],
            defaultId: 0,
            cancelId: 1,
            title: '来自角色制作工坊的推送',
            message: `是否将角色包「${safeName}」热导入并切换为当前桌面宠物？`,
          });
          if (choice.response !== 0) {
            res.end(JSON.stringify({ ok: false, cancelled: true }));
            return;
          }
          await importCustomPackContent(fileName || `${safeName}.json`, pack);
          res.end(JSON.stringify({ ok: true, name: safeName }));
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: String(err.message || err) }));
        }
      });
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ ok: false, error: 'not found' }));
  });
  bridgeServer.on('error', () => {
    bridgeServer = null;
  });
  bridgeServer.listen(port, '127.0.0.1');
}

function stopBridgeServer() {
  try {
    bridgeServer?.close();
  } catch {}
  bridgeServer = null;
}

// ---------------------------------------------------------------------------
// Wuthering Waves process watch: auto ghost (click-through) while the game runs,
// restore the user's previous ghost preference when it exits. 5s native probe with a tasklist fallback.
// ---------------------------------------------------------------------------
function setGameRunning(running) {
  if (gameRunning === running) return;
  gameRunning = running;
  if (!state?.autoGhostInGame || !win || win.isDestroyed()) return;
  gameGhostOverride = running ? true : null;
  syncGhostMode();
  win.webContents.send('pet:toast', running
    ? '检测到鸣潮启动，已进入幽灵陪伴模式~'
    : '鸣潮已退出，欢迎回来漂泊者~');
  pushStateToRenderer();
  rebuildTrayMenu();
}

function startGameWatch() {
  if (state.autoGhostInGame && !pauses.size) gameWatch.start();
  else gameWatch.stop();
}

function startCompanionLoop() {
  clearInterval(companionTimer);
  // Runs once every 45 seconds (negligible 0.000% CPU!) for Waveplate reminders & optional gentle ambient idle life
  companionTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !state || petHidden) return;
    if (state.waveplateSyncedAt > 0) {
      const wp = computeWaveplates();
      if (wp.current >= 240 && state.waveplateNotifiedLevel < 240) {
        state.waveplateNotifiedLevel = 240;
        saveSettings();
        win.webContents.send('pet:play', 'surprised');
        win.webContents.send('pet:toast', '漂泊者！结晶波片 240/240 已回满啦，快上线清体力吧！');
        rebuildTrayMenu();
      } else if (wp.current >= 180 && state.waveplateNotifiedLevel < 180) {
        state.waveplateNotifiedLevel = 180;
        saveSettings();
        win.webContents.send('pet:play', 'curious');
        win.webContents.send('pet:toast', `结晶波片已恢复至 ${wp.current}/240，记得清体力哦~`);
        rebuildTrayMenu();
      }
      if (state.showHudPill) pushHudToRenderer();
    }

    // 周日晚黄金预警：距周一 04:00 战歌重奏刷新不足 12 小时时主动提醒（每周最多一次，5 天冷却防重复打扰）
    const resets = computeSolarisResets();
    if (resets.isSundayNightUrgent && Date.now() - (state.lastWeeklyWarnAt || 0) > 5 * 24 * 3600 * 1000) {
      state.lastWeeklyWarnAt = Date.now();
      saveSettings();
      win.webContents.send('pet:play', 'surprised');
      win.webContents.send('pet:toast', '漂泊者，距离周一 04:00 战歌重奏刷新只剩不到半天啦！');
    }

    // Gentle ambient idle life when cursor has been still for > 100 seconds
    if (state.ambientIdle && Date.now() - lastActivityAt > 105000 && !dragOffset) {
      lastActivityAt = Date.now();
      const idleClips = ['curious', 'doze', 'blink2'];
      const pick = idleClips[Math.floor(Math.random() * idleClips.length)];
      win.webContents.send('pet:play', pick);
    }
  }, 45000);
}

function defaultCornerPosition(span) {
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.round(wa.x + wa.width - span - 16),
    y: Math.round(wa.y + wa.height - span - 8),
  };
}

// ---------------------------------------------------------------------------
// Phase 15: 双共鸣者同屏小剧场 — 副宠透明窗 + 纯几何贴贴对视判定（18s 冷却）
// ---------------------------------------------------------------------------
let buddyWin = null;
let lastResonanceAt = 0;

/**
 * 纯几何计算两只桌宠的中心距与互相注视偏航角（供单测直接校验）
 */
function computeDualPetResonance(rectA, rectB) {
  if (!rectA || !rectB) return { close: false, dist: Infinity, gazeAYaw: 0, gazeBYaw: 0 };
  const ax = rectA.x + rectA.width * 0.5;
  const ay = rectA.y + rectA.height * 0.5;
  const bx = rectB.x + rectB.width * 0.5;
  const by = rectB.y + rectB.height * 0.5;
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);
  const threshold = (rectA.width + rectB.width) * 0.68;
  if (dist > threshold) {
    return { close: false, dist, gazeAYaw: 0, gazeBYaw: 0 };
  }
  // B 在 A 右侧 (dx > 0) 时，A 向右看 (+14°)，B 向左看 (-14°)
  const sign = dx >= 0 ? 1 : -1;
  const pitchOffset = Math.max(-8, Math.min(8, (dy / Math.max(1, threshold)) * 10));
  return {
    close: true,
    dist,
    gazeAYaw: sign * 14,
    gazeBYaw: -sign * 14,
    gazeAPitch: pitchOffset,
    gazeBPitch: -pitchOffset,
  };
}

function checkBuddyProximity(force = false) {
  if (state.dock || state.buddy.dock) return;
  if (!win || win.isDestroyed() || !buddyWin || buddyWin.isDestroyed()) return;
  const now = Date.now();
  if (!force && now - lastResonanceAt < 18000) return;
  const res = computeDualPetResonance(win.getBounds(), buddyWin.getBounds());
  if (!res.close) return;

  lastResonanceAt = now;
  win.webContents.send('pet:buddy-resonance', {
    yaw: res.gazeAYaw,
    pitch: res.gazeAPitch,
    clip: 'shy',
    emote: 'butterfly',
  });
  buddyWin.webContents.send('pet:buddy-resonance', {
    yaw: res.gazeBYaw,
    pitch: res.gazeBPitch,
    clip: 'happy',
    emote: 'happy',
  });
}

const packVersions = new Map();
function rendererState(isBuddy = false) {
  const { character, size } = isBuddy ? state.buddy : state;
  const meta = allCharacters().find((c) => c.id === character);
  return {
    character,
    characterName: meta ? meta.name : character,
    size, isBuddy,
    peek: currentDock(isBuddy ? state.buddy : state)?.peek || null,
    chatRevision,
    provider: presets[state.llmConfig.provider].label,
    chatReady: state.llmConfig.enabled && Boolean(sessionKey),
    packVersion: packVersions.get(character) || 0,
    followCursor: state.followCursor,
    maxFps: state.maxFps,
    suspended: pauses.size > 0,
    lockedClickThrough: isGhost(),
  };
}

function pushBuddyState() {
  if (buddyWin && !buddyWin.isDestroyed()) {
    sendPetState(buddyWin);
  }
}

function spawnOrCloseBuddyWindow(enable) {
  state.buddy = Object.assign({ enabled: false, character: 'rover-female', size: 200 }, state.buddy, {
    enabled: Boolean(enable),
  });
  saveSettings();

  if (!state.buddy.enabled) {
    if (buddyWin && !buddyWin.isDestroyed()) {
      if (dragTarget === buddyWin) finishDrag();
      buddyWin.close();
    }
    buddyWin = null;
    return;
  }
  if (buddyWin && !buddyWin.isDestroyed()) return;

  const mainBounds = win && !win.isDestroyed() ? win.getBounds() : { x: 300, y: 300, width: 220 };
  const sz = state.buddy.size || 200;
  // 与主窗一致：窗口跨度含 1.92× 透明 bleed，防止光环/蝶翼/发丝被裁切
  const span = winSpanFor(sz);
  const rawX = typeof state.buddy.x === 'number' ? state.buddy.x : Math.max(20, mainBounds.x - span + 24);
  const rawY = typeof state.buddy.y === 'number' ? state.buddy.y : mainBounds.y + 16;
  const pos = currentDock(state.buddy) || clampToVisibleDisplays(rawX, rawY, span);
  state.buddy.x = pos.x;
  state.buddy.y = pos.y;

  const buddy = createPetWindow(pos, span, true);
  buddyWin = buddy;
  buddyWin.loadFile(path.join(__dirname, 'index.html'), { query: { role: 'buddy' } });
  buddyWin.webContents.on('did-finish-load', () => {
    if (buddyWin !== buddy) return;
    pushBuddyState();
    syncAudio(buddy);
    const chars = allCharacters();
    const charMeta = chars.find((c) => c.id === state.buddy.character) || chars[0];
    buddyWin?.webContents.send('pet:toast', `${charMeta.name} 前来贴贴~ 👯`);
  });
  buddyWin.once('ready-to-show', () => {
    setTimeout(() => { if (buddyWin === buddy) checkBuddyProximity(true); }, 700);
  });
  buddyWin.on('moved', () => {
    if (buddyWin !== buddy || buddy.isDestroyed() || dragTarget === buddy) return;
    const b = buddyWin.getBounds();
    state.buddy.x = b.x;
    state.buddy.y = b.y;
    saveSettings();
    checkBuddyProximity(false);
  });
  buddyWin.on('closed', () => {
    if (buddyWin === buddy) buddyWin = null;
  });
}

function setBuddySize(size) {
  if (!state.buddy) return;
  const sz = Math.max(120, Math.min(360, Math.round(size)));
  state.buddy.size = sz;
  saveSettings();
  if (buddyWin && !buddyWin.isDestroyed()) {
    const span = winSpanFor(sz);
    const b = buddyWin.getBounds();
    const pos = currentDock(state.buddy) || clampToVisibleDisplays(b.x, b.y, span);
    state.buddy.x = pos.x;
    state.buddy.y = pos.y;
    buddyWin.setBounds({ x: pos.x, y: pos.y, width: span, height: span });
    pushBuddyState();
  }
}

function cycleBuddyCharacter(delta) {
  const chars = allCharacters();
  if (!chars.length || !state.buddy) return;
  const idx = Math.max(0, chars.findIndex((c) => c.id === state.buddy.character));
  const step = delta < 0 ? -1 : 1;
  const next = chars[(idx + step + chars.length) % chars.length];
  state.buddy.character = next.id;
  saveSettings();
  pushBuddyState();
  rebuildTrayMenu();
}

// ---------------------------------------------------------------------------
// Phase 16: 纯本地 Win32 窗口顶框栖息 — koffi 只读调用 user32.dll，
// 未安装 koffi 或非 Windows 时 getUser32Bindings() === null，菜单开关自动隐藏，零崩溃。
// ---------------------------------------------------------------------------
let cachedUser32 = undefined;
function getUser32Bindings() {
  if (cachedUser32 !== undefined) return cachedUser32;
  if (process.platform !== 'win32') {
    cachedUser32 = null;
    return null;
  }
  try {
    const koffi = require('koffi');
    const RECT = koffi.struct('WIN32_RECT_PERCH', {
      left: 'int32_t',
      top: 'int32_t',
      right: 'int32_t',
      bottom: 'int32_t',
    });
    const u32 = koffi.load('user32.dll');
    cachedUser32 = {
      // 返回类型用 uintptr_t：koffi 对 void* 返回 External 对象（Number() 会抛异常），
      // 整型返回则直接得到 JS 数字 HWND，与 DWM 快速路径的 hwndAddr 数字惯用法一致。
      GetForegroundWindow: u32.func('uintptr_t __stdcall GetForegroundWindow()'),
      GetWindowRect: u32.func('int __stdcall GetWindowRect(void *hwnd, _Out_ WIN32_RECT_PERCH *rect)'),
      IsZoomed: u32.func('int __stdcall IsZoomed(void *hwnd)'),
      IsIconic: u32.func('int __stdcall IsIconic(void *hwnd)'),
    };
  } catch {
    cachedUser32 = null;
  }
  return cachedUser32;
}

/**
 * 纯数学解算桌宠在目标活动窗口右上框的栖息坐标（下巴贴合窗口顶边，避开右上角关闭按钮 145px）。
 * petSize 传入窗口跨度 winSpanFor(size)：有效画面底部约在窗口 84% 处，下沉 78% 使圆下巴
 * 刚好轻搭在窗口标题栏上沿（与渲染端 bleed 布局一致）。
 */
function computeWindowPerchTarget(fgRect, petSize, workArea) {
  const fgWidth = fgRect.right - fgRect.left;
  const fgHeight = fgRect.bottom - fgRect.top;
  if (fgWidth < petSize + 200 || fgHeight < 180) return null;

  const targetX = Math.max(
    workArea.x,
    Math.min(workArea.x + workArea.width - petSize, fgRect.right - petSize - 145)
  );
  const targetY = Math.max(
    workArea.y,
    fgRect.top - Math.round(petSize * 0.78)
  );
  return { x: Math.round(targetX), y: Math.round(targetY) };
}

let perchPauseUntil = 0;
let perchTimer = null;

function hwndOf(w) {
  if (!w || w.isDestroyed()) return null;
  try {
    const buf = w.getNativeWindowHandle();
    return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
  } catch {
    return null;
  }
}

function startWindowPerchLoop() {
  if (perchTimer) clearInterval(perchTimer);
  if (!state.perchOnActiveWindow || !getUser32Bindings()) return;
  perchTimer = setInterval(() => {
    if (state.dock || !state.perchOnActiveWindow || dragOffset || petHidden || Date.now() < perchPauseUntil) return;
    if (!win || win.isDestroyed()) return;
    const u32 = getUser32Bindings();
    if (!u32) return;

    const fg = u32.GetForegroundWindow();
    if (!fg) return;
    const fgAddr = Number(fg);
    // 焦点是桌宠自身 / 副宠 / 工坊窗，或目标最大化/最小化 → 保持原位
    const ownHwnds = [hwndOf(win), hwndOf(buddyWin), hwndOf(workshopWin)];
    let rectOut = { left: 0, top: 0, right: 0, bottom: 0 };
    try {
      if (ownHwnds.includes(fgAddr) || u32.IsZoomed(fg) || u32.IsIconic(fg)) return;
      if (!u32.GetWindowRect(fg, rectOut)) return;
    } catch {
      return; // 焦点窗口在调用间隙被销毁等竞态 → 本 tick 静默跳过
    }

    const disp = screen.getDisplayNearestPoint({ x: rectOut.left + 40, y: rectOut.top + 20 });
    const target = computeWindowPerchTarget(rectOut, winSpanFor(state.size), disp.workArea);
    if (!target) return;

    const cur = win.getBounds();
    const dist = Math.hypot(target.x - cur.x, target.y - cur.y);
    if (dist < 4) return;

    // 柔和阻尼滑翔过去，到位瞬间触发一次轻巧的落稳果冻软弹
    const stepX = cur.x + Math.round((target.x - cur.x) * 0.35);
    const stepY = cur.y + Math.round((target.y - cur.y) * 0.35);
    movePet(win, stepX, stepY, disp.scaleFactor);
    state.x = stepX;
    state.y = stepY;
    if (Math.hypot(target.x - stepX, target.y - stepY) <= 6) {
      movePet(win, target.x, target.y, disp.scaleFactor);
      state.x = target.x;
      state.y = target.y;
      saveSettings();
      win.webContents.send('pet:bridge-cmd', { type: 'poke', strength: 0.12 });
    }
  }, 180);
}

function currentDock(pet) {
  if (!pet.dock) return null;
  const display = screen.getAllDisplays().find(d => d.id === pet.dock.display) || screen.getPrimaryDisplay();
  return dockLayout(pet.dock, display.workArea, winSpanFor(pet.size), pet.size);
}

function petFor(target) {
  return target === buddyWin ? state.buddy : state;
}

// At fractional Windows DPI, setPosition can repeatedly round the previous
// size up. Supply the original span at those scales and at screen seams.
function movePet(target, nx, ny, scale) {
  if (!Number.isInteger(scale)) {
    const span = winSpanFor(petFor(target).size);
    target.setBounds({ x: nx, y: ny, width: span, height: span }, false);
  } else if (target === win) {
    win.setPosition(nx, ny, false);
  } else {
    target.setPosition(nx, ny, false);
  }
}

function placePet(target, dock, pos, animate = true) {
  const pet = petFor(target);
  const before = target.getBounds();
  pet.dock = dock;
  const dest = currentDock(pet) || pos || before;
  pet.x = dest.x;
  pet.y = dest.y;
  if (dest.x !== before.x || dest.y !== before.y) movePet(target, dest.x, dest.y);
  // Offset the old on-screen pose by the change in window origin before easing to the new one.
  const shift = animate ? { x: before.x - dest.x, y: before.y - dest.y } : null;
  sendPetState(target, shift);
  cursor.invalidate(target);
  saveSettings();
}

function restorePet(target) {
  if (!target || target.isDestroyed() || !petFor(target).dock) return;
  perchPauseUntil = Date.now() + 25000;
  placePet(target, null);
}

function snapNearest(target) {
  const b = target.getBounds();
  const center = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  placePet(target, dockAt(screen.getDisplayNearestPoint(center), center, center, petFor(target).size, true));
}

function refreshDisplays() {
  for (const target of [win, buddyWin]) {
    if (!target || target.isDestroyed() || target === dragTarget) continue;
    const pet = petFor(target);
    const b = target.getBounds();
    placePet(target, pet.dock, clampToVisibleDisplays(b.x, b.y, b.width), false);
  }
}

function clampToVisibleDisplays(x, y, span) {
  const displays = screen.getAllDisplays();
  const cx = x + span / 2;
  const cy = y + span / 2;
  const onAny = displays.some((d) => {
    const b = d.bounds;
    return cx >= b.x + 24 && cx <= b.x + b.width - 24 && cy >= b.y + 24 && cy <= b.y + b.height - 24;
  });
  return onAny ? { x, y } : defaultCornerPosition(span);
}

function pushStateToRenderer() {
  if (!win || win.isDestroyed()) return;
  sendPetState(win);
  cursor.invalidate();
  pushBuddyState();
  pushHudToRenderer();
}

function setCharacter(id, showGreet = true) {
  const found = allCharacters().find((c) => c.id === id);
  if (!found) return;
  state.character = found.id;
  saveSettings();
  pushStateToRenderer();
  if (showGreet && win && !win.isDestroyed()) {
    win.webContents.send('pet:toast', found.greet);
  }
  rebuildTrayMenu();
}

function importCustomPackContent(fileName, rawJson) {
  const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
  if (!parsed || typeof parsed !== 'object' || !parsed.rig || !parsed.layers?.face) {
    throw new Error('不是有效的 BotAvatar 角色包 (.json)');
  }
  const baseSlug = String(fileName || parsed.name || 'character')
    .replace(/\.json$/i, '')
    .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'character';
  const id = baseSlug.startsWith('custom-') ? baseSlug : `custom-${baseSlug}`;
  if (!parsed.name) parsed.name = baseSlug.replace(/^custom-/, '');
  const file = customCharacters.find(c => c.id === id)?.file || id + '.json';
  const meta = customMetadata(file, parsed);
  const dest = path.join(customPacksDir(), file);
  fs.writeFileSync(dest + '.tmp', JSON.stringify(parsed));
  fs.renameSync(dest + '.tmp', dest);
  customCharacters = customCharacters.filter(c => c.id !== id).concat(meta);
  customCharacters.sort((a, b) => a.file.localeCompare(b.file));
  packVersions.set(id, (packVersions.get(id) || 0) + 1);
  setCharacter(id, false);
  win?.webContents.send('pet:play', 'cheer');
  win?.webContents.send('pet:toast', `已导入新角色「${parsed.name}」~ ♪`);
  return { ok: true, id, name: parsed.name };
}

// ---------------------------------------------------------------------------
// Phase 7: native AI resonance chat — built-in personas, SillyTavern card import,
// optional external chat with separate per-window histories.
// ---------------------------------------------------------------------------
const BUILTIN_PERSONAS = {
  shorekeeper: '你是《鸣潮》的黑海岸守护者「守岸人」。性格温柔、安静、克制而深情，称呼用户为“漂泊者”，说话带有淡淡的星海与蝴蝶意象。',
  aemeath: '你是《鸣潮》角色「爱弥斯」，灵动敏锐、带点俏皮与神秘感，称呼用户为“漂泊者”。',
  qingxiao: '你是《鸣潮》角色「清宵」，清冷沉稳、言简意赅却默默关心身边的人，称呼用户为“漂泊者”。',
  denia: '你是《鸣潮》角色「达妮娅」，元气直率、充满行动力，喜欢给漂泊者加油打气。',
  lily: '你是《鸣潮》角色「莉莉」，乖巧轻柔、偶尔有点小害羞或犯困，很依赖漂泊者。',
  'rover-female': '你是《鸣潮》的「女漂泊者」，冷静果敢又富有同理心，像并肩作战的默契搭档一样回应。',
  'rover-male': '你是《鸣潮》的「男漂泊者」，沉稳可靠、温和干练，像老朋友一样陪在桌面上。',
};

const CHIBI_FORMAT_INSTRUCTION = [
  '【输出硬性格式约束】：你现在是一只悬浮在用户电脑桌面上的无嘴 Q 版团子头桌宠。',
  '1. 回复开头必须且只能带一个情绪标签，可选值严格限定为：[happy] [cheer] [shy] [wink] [angry] [sleepy] [surprised] [dizzy]。',
  '2. 标签后面写正文台词，总字数严格控制在 45 个汉字以内，口语自然，不要动作括号描写，不要使用 Markdown 格式。',
].join('\n');

/**
 * 纯原生 Buffer 解析 SillyTavern V2/V3 角色卡（支持 .json 与内嵌 tEXt "chara" Base64 块的 .png）
 */
function parseSillyTavernCard(fileBuffer, fileName = '') {
  const isPng = fileBuffer.length > 8 &&
    fileBuffer[0] === 0x89 && fileBuffer[1] === 0x50 &&
    fileBuffer[2] === 0x4E && fileBuffer[3] === 0x47;

  let jsonObj = null;
  if (isPng) {
    let offset = 8;
    while (offset + 8 <= fileBuffer.length) {
      const length = fileBuffer.readUInt32BE(offset);
      const type = fileBuffer.toString('ascii', offset + 4, offset + 8);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd > fileBuffer.length) break;
      if (type === 'tEXt') {
        const chunk = fileBuffer.subarray(dataStart, dataEnd);
        const nulIdx = chunk.indexOf(0);
        if (nulIdx > 0) {
          const keyword = chunk.toString('ascii', 0, nulIdx);
          if (keyword === 'chara' || keyword === 'ccv3') {
            const b64 = chunk.toString('utf8', nulIdx + 1);
            jsonObj = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
            break;
          }
        }
      }
      offset = dataEnd + 4; // 跳过 4 字节 CRC
    }
    if (!jsonObj) throw new Error('该 PNG 图片未包含 SillyTavern chara 角色卡元数据');
  } else {
    jsonObj = JSON.parse(fileBuffer.toString('utf8'));
  }

  const core = jsonObj.data || jsonObj;
  if (!core || (!core.description && !core.personality && !core.system_prompt)) {
    throw new Error('未识别到有效的角色卡设定字段（description / personality）');
  }
  const charName = String(core.name || fileName.replace(/\.(png|json)$/i, '') || '共鸣者').slice(0, 32);
  const desc = String(core.description || '').slice(0, 900);
  const pers = String(core.personality || '').slice(0, 400);
  const sys = String(core.system_prompt || '').slice(0, 400);
  const greeting = String(core.first_mes || '').replace(/\{\{user\}\}/gi, '漂泊者').slice(0, 60);

  const systemPrompt = [
    `角色名：${charName}`,
    pers ? `性格特征：${pers}` : '',
    desc ? `核心设定：${desc}` : '',
    sys ? `附加扮演准则：${sys}` : '',
  ].filter(Boolean).join('\n').replace(/\{\{char\}\}/gi, charName).replace(/\{\{user\}\}/gi, '漂泊者');

  return { name: charName, systemPrompt, greeting };
}

const { createChat } = require('./chat.cjs');
const chats = new WeakMap();

function bindChat(target, snapshot) {
  const chat = chats.get(target);
  if (chat.bind(snapshot.character, snapshot.packVersion, state.customPersonas[snapshot.character])) {
    target.webContents.send('pet:chat-reset');
  }
  return chat;
}

function sendPetState(target, shift) {
  const snapshot = rendererState(target === buddyWin);
  if (shift) snapshot.shift = shift;
  bindChat(target, snapshot);
  target.webContents.send('pet:state', snapshot);
}

function askPetLLM(target, userMessage) {
  if (!target || !chats.has(target)) return { ok: false, cancelled: true };
  const snapshot = rendererState(target === buddyWin);
  const id = snapshot.character;
  const persona = state.customPersonas[id]?.systemPrompt || BUILTIN_PERSONAS[id] || BUILTIN_PERSONAS.shorekeeper;
  return bindChat(target, snapshot).ask(userMessage, { ...state.llmConfig, apiKey: sessionKey },
    [persona, CHIBI_FORMAT_INSTRUCTION].join('\n'));
}

async function promptImportPackDialog() {
  if (!win || win.isDestroyed()) return;
  const res = await dialog.showOpenDialog(win, {
    title: '导入自定义《鸣潮》角色包 (.json)',
    filters: [{ name: 'BotAvatar Character Pack (.json)', extensions: ['json'] }],
    properties: ['openFile', 'multiSelections'],
  });
  if (res.canceled || !res.filePaths.length) return;
  let lastImported = null;
  for (const fp of res.filePaths) {
    try {
      const raw = await fs.promises.readFile(fp, 'utf8');
      lastImported = importCustomPackContent(path.basename(fp), raw);
    } catch (err) {
      win?.webContents.send('pet:toast', `导入失败: ${err.message}`);
    }
  }
  if (lastImported) rebuildTrayMenu();
}

function removeCustomPack(id) {
  const target = customCharacters.find((c) => c.id === id);
  if (!target) return;
  try {
    fs.rmSync(path.join(customPacksDir(), target.file), { force: true });
  } catch (error) {
    win?.webContents.send('pet:toast', '移除失败: ' + error.message);
    return;
  }
  customCharacters = customCharacters.filter(c => c.id !== id);
  if (state.buddy.character === id) {
    state.buddy.character = 'rover-female';
    saveSettings();
  }
  if (state.character === id) {
    setCharacter('aemeath', true);
  } else {
    pushStateToRenderer();
    rebuildTrayMenu();
  }
  win?.webContents.send('pet:toast', `已移除自定义角色 ${target.name}`);
}

function setPetSize(newSize) {
  const clamped = Math.max(130, Math.min(420, Math.round(newSize)));
  if (!win || win.isDestroyed()) return;
  const oldBounds = win.getBounds();
  const centerX = oldBounds.x + oldBounds.width / 2;
  const centerY = oldBounds.y + oldBounds.height / 2;
  const newSpan = winSpanFor(clamped);
  state.size = clamped;
  const pos = currentDock(state) || clampToVisibleDisplays(Math.round(centerX - newSpan / 2), Math.round(centerY - newSpan / 2), newSpan);
  state.x = pos.x;
  state.y = pos.y;
  win.setBounds({ x: pos.x, y: pos.y, width: newSpan, height: newSpan });
  saveSettings();
  pushStateToRenderer();
  rebuildTrayMenu();
}

function toggleLockedClickThrough() {
  if (gameGhostOverride !== null) gameGhostOverride = !gameGhostOverride;
  else {
    state.lockedClickThrough = !state.lockedClickThrough;
    saveSettings();
  }
  syncGhostMode();
  pushStateToRenderer();
  if (win && !win.isDestroyed()) {
    win.webContents.send(
      'pet:toast',
      isGhost()
        ? '已开启全穿透模式 (Ctrl+Shift+M 解除)'
        : '已恢复互动模式',
    );
  }
  rebuildTrayMenu();
}

// ---------------------------------------------------------------------------
// Phase 14: 离线角色制作工坊一体舱 — 右键一点即开内置完整 6 层工坊（零联网零 Node 依赖）
// ---------------------------------------------------------------------------
let workshopWin = null;

function openLocalWorkshopWindow() {
  if (workshopWin && !workshopWin.isDestroyed()) {
    workshopWin.focus();
    return;
  }
  const localEntry = path.join(__dirname, '..', 'vendor', 'workshop', 'index.html');
  if (!fs.existsSync(localEntry)) {
    win?.webContents.send('pet:toast', '本地工坊资源尚未构建，请先执行 pnpm --filter playground build');
    return;
  }
  workshopWin = new BrowserWindow({
    width: 1140,
    height: 780,
    minWidth: 860,
    minHeight: 600,
    title: '鸣潮 Q 版无嘴桌宠 · 本地离线角色制作工坊',
    autoHideMenuBar: true,
    backgroundColor: '#0f172a',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  workshopWin.loadFile(localEntry, { hash: '/maker' });
  workshopWin.on('closed', () => {
    workshopWin = null;
  });
}

// ---------------------------------------------------------------------------
// Phase 19-24: Control Center (settings window) — validates every patch in
// control.cjs, applies side effects immediately and returns a fresh snapshot.
// ---------------------------------------------------------------------------
let settingsWin = null;

function getAutostartEnabled() {
  if (!(process.platform === 'win32' || process.platform === 'darwin')) return false;
  try {
    return Boolean(app.getLoginItemSettings().openAtLogin);
  } catch {
    return false;
  }
}

function buildSettingsSnapshot() {
  const chars = allCharacters();
  return {
    version: appVersion(),
    platform: process.platform,
    isPortable: isPortableModeActive(),
    storagePath: resolveStorageRoot(),
    characters: chars.map((c) => {
      const custom = state.customPersonas?.[c.id];
      return {
        id: c.id,
        name: c.name,
        builtin: c.builtin !== false,
        persona: custom?.systemPrompt || '',
        personaName: custom?.name || '',
        defaultPersona: BUILTIN_PERSONAS[c.id] || BUILTIN_PERSONAS.shorekeeper,
      };
    }),
    current: {
      character: state.character,
      size: state.size,
      maxFps: state.maxFps,
      followCursor: state.followCursor,
      ambientIdle: state.ambientIdle,
      showHudPill: state.showHudPill,
      lockedClickThrough: isGhost(),
      autoGhostInGame: state.autoGhostInGame,
      sfxMute: state.sfxMute,
      ttsMode: state.ttsMode,
      grooveBpm: state.grooveBpm,
      bridgeEnabled: state.bridgeEnabled,
      bridgePort: state.bridgePort,
      llmConfig: { ...state.llmConfig, hasKey: Boolean(sessionKey) },
      presets,
      edgeSnap: state.edgeSnap,
      perchOnActiveWindow: Boolean(state.perchOnActiveWindow),
      buddyEnabled: Boolean(state.buddy?.enabled),
      buddyCharacter: state.buddy?.character || 'rover-female',
      autostart: getAutostartEnabled(),
      petHidden,
      pomodoro: describePomodoro(pomodoroEndsAt),
    },
    capabilities: {
      perch: getUser32Bindings() !== null,
      autostart: process.platform === 'win32' || process.platform === 'darwin',
      windows: process.platform === 'win32',
    },
    shortcuts: { ...activeShortcuts },
  };
}

function sendSettingsSnapshot() {
  if (!settingsWin || settingsWin.isDestroyed()) return;
  try {
    settingsWin.webContents.send('settings:changed', buildSettingsSnapshot());
  } catch {}
}

function openSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    sendSettingsSnapshot();
    return;
  }
  const appIconPath = path.join(__dirname, '../vendor/app-icon.png');
  settingsWin = new BrowserWindow({
    width: 1000,
    height: 740,
    minWidth: 880,
    minHeight: 640,
    title: 'WuWa 桌宠 · 控制中心',
    backgroundColor: '#0a1120',
    autoHideMenuBar: true,
    show: false,
    icon: fs.existsSync(appIconPath) ? appIconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.once('ready-to-show', () => {
    if (settingsWin && !settingsWin.isDestroyed()) settingsWin.show();
  });
  settingsWin.on('focus', () => sendSettingsSnapshot());
  settingsWin.on('closed', () => {
    connectionTest?.cancel();
    settingsWin = null;
  });
  settingsWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWin.webContents.on('will-navigate', (event) => event.preventDefault());
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
}

function resetChatSessions() {
  chatRevision++;
  for (const target of [win, buddyWin]) chats.get(target)?.reset();
  connectionTest?.cancel();
}

async function testConnection(config) {
  const checked = validateLlmConfig(config, state.llmConfig);
  if (!checked.ok) return checked;
  const apiKey = checked.apiKey || (sameEndpoint(checked.value, state.llmConfig) ? sessionKey : '');
  connectionTest?.cancel();
  const test = createChat({ dispatch() {}, timeout: 20000 });
  connectionTest = test;
  // Exercise the actual route and model without sending a persona or chat history.
  const result = await test.ask('ping', { ...checked.value, enabled: true, apiKey }, 'Reply with OK.');
  if (connectionTest === test) connectionTest = null;
  return result.ok ? { ok: true } : result;
}

function applySettingsUpdate(patch) {
  if (!state) return { ok: false, error: '设置尚未就绪' };
  const checked = sanitizeSettingsPatch(patch, allCharacters(), state.llmConfig);
  if (!checked.ok) return checked;
  const clean = checked.clean;
  let needState = false;
  let needHud = false;
  let needAudio = false;
  let needTray = false;

  if (clean.llmConfig) {
    const next = clean.llmConfig;
    const key = next.enabled ? clean.apiKey || (sameEndpoint(next, state.llmConfig) ? sessionKey : '') : '';
    if (next.enabled && !key) return { ok: false, error: '请填写所选接口的 API Key' };
    sessionKey = key;
    state.llmConfig = next;
    resetChatSessions();
    needState = needTray = true;
  }
  if (clean.character !== undefined && clean.character !== state.character) {
    setCharacter(clean.character, true);
  }
  if (clean.size !== undefined && clean.size !== state.size) {
    setPetSize(clean.size);
  }
  const assign = (key, sideEffect) => {
    if (clean[key] === undefined || state[key] === clean[key]) return false;
    state[key] = clean[key];
    needTray = true;
    if (sideEffect) sideEffect();
    return true;
  };

  if (assign('maxFps')) needState = true;
  if (assign('followCursor')) needState = true;
  assign('ambientIdle');
  if (assign('edgeSnap') && !state.edgeSnap) {
    restorePet(win);
    restorePet(buddyWin);
    state.buddy.dock = null;
  }
  if (assign('showHudPill')) needHud = true;
  if (assign('sfxMute')) needAudio = true;
  if (assign('ttsMode')) needAudio = true;
  assign('grooveBpm', () => dispatchBridgeCommand({ groove: state.grooveBpm }));
  assign('bridgeEnabled', () => startBridgeServer());
  if (clean.bridgePort !== undefined && clean.bridgePort !== state.bridgePort) {
    state.bridgePort = clean.bridgePort;
    if (state.bridgeEnabled) startBridgeServer();
    needTray = true;
  }
  if (clean.autoGhostInGame !== undefined && clean.autoGhostInGame !== state.autoGhostInGame) {
    state.autoGhostInGame = clean.autoGhostInGame;
    if (!state.autoGhostInGame) {
      gameRunning = false;
      gameGhostOverride = null;
      syncGhostMode();
    }
    startGameWatch();
    needState = true;
    needTray = true;
  }
  if (clean.perchOnActiveWindow !== undefined && clean.perchOnActiveWindow !== state.perchOnActiveWindow) {
    state.perchOnActiveWindow = clean.perchOnActiveWindow;
    startWindowPerchLoop();
    needTray = true;
  }
  if (typeof clean.lockedClickThrough === 'boolean' && clean.lockedClickThrough !== isGhost()) {
    toggleLockedClickThrough();
  }
  if (clean.buddyCharacter !== undefined && clean.buddyCharacter !== state.buddy.character) {
    state.buddy.character = clean.buddyCharacter;
    pushBuddyState();
    needTray = true;
  }
  if (clean.buddyEnabled !== undefined && clean.buddyEnabled !== Boolean(state.buddy.enabled)) {
    spawnOrCloseBuddyWindow(clean.buddyEnabled);
    needTray = true;
  }
  if (clean.persona) {
    const id = clean.persona.characterId;
    const text = clean.persona.systemPrompt.trim();
    state.customPersonas = state.customPersonas || {};
    const previous = state.customPersonas[id] || {};
    if (!text) {
      if (state.customPersonas[id]) {
        delete state.customPersonas[id];
        needState = true;
      }
    } else if (previous.systemPrompt !== text) {
      state.customPersonas[id] = { ...previous, systemPrompt: text };
      needState = true;
    }
    needTray = true;
  }

  saveSettings();
  if (needState) pushStateToRenderer();
  if (needHud) pushHudToRenderer();
  if (needAudio) syncAudioSettings();
  if (needTray) rebuildTrayMenu();
  const snapshot = buildSettingsSnapshot();
  sendSettingsSnapshot();
  return { ok: true, snapshot };
}

function resetAllSettingsToDefaults() {
  // Imported persona cards live in customPersonas, so keep them alongside
  // the current character, size and desktop position.
  const keep = {
    character: state.character,
    size: state.size,
    x: state.x,
    y: state.y,
    dock: state.dock,
    customPersonas: state.customPersonas,
  };
  const fresh = normalizeSettings(keep, allCharacters());
  Object.assign(state, fresh);
  sessionKey = '';
  resetChatSessions();
  pomodoroEndsAt = 0;
  clearInterval(pomodoroTickTimer);
  pomodoroTickTimer = null;
  gameRunning = false;
  gameGhostOverride = null;
  syncGhostMode();
  syncAudioSettings();
  startGameWatch();
  startWindowPerchLoop();
  startBridgeServer();
  dispatchBridgeCommand({ groove: state.grooveBpm });
  spawnOrCloseBuddyWindow(Boolean(state.buddy.enabled));
  settings.flush();
  saveSettings();
  pushStateToRenderer();
  pushHudToRenderer();
  rebuildTrayMenu();
  sendSettingsSnapshot();
  return { ok: true, snapshot: buildSettingsSnapshot() };
}

async function handleSettingsAction(action, payload) {
  switch (action) {
    case 'reload-pet':
      for (const target of [win, buddyWin]) {
        if (target && !target.isDestroyed()) target.webContents.reload();
      }
      return { ok: true, snapshot: buildSettingsSnapshot() };
    case 'reset-position': {
      if (!win || win.isDestroyed()) return { ok: false, error: '桌宠窗口不可用' };
      const span = winSpanFor(state.size);
      const pos = defaultCornerPosition(span);
      placePet(win, null, pos, false);
      perchPauseUntil = Date.now() + 25000;
      return { ok: true, snapshot: buildSettingsSnapshot() };
    }
    case 'open-packs':
      await shell.openPath(customPacksDir());
      return { ok: true, snapshot: buildSettingsSnapshot() };
    case 'open-workshop':
      openLocalWorkshopWindow();
      return { ok: true, snapshot: buildSettingsSnapshot() };
    case 'test-voice':
      if (win && !win.isDestroyed()) dispatchBridgeCommand({ emotion: 'happy', text: '漂泊者，共鸣链路一切正常~' });
      return { ok: true, snapshot: buildSettingsSnapshot() };
    case 'portable':
      enablePortableModeAndMigrate();
      return { ok: true, snapshot: buildSettingsSnapshot() };
    case 'set-autostart': {
      if (!(process.platform === 'win32' || process.platform === 'darwin')) {
        return { ok: false, error: '当前平台不支持开机自启' };
      }
      app.setLoginItemSettings({ openAtLogin: Boolean(payload?.enabled) });
      rebuildTrayMenu();
      return { ok: true, snapshot: buildSettingsSnapshot() };
    }
    case 'reset-all': {
      const confirm = await dialog.showMessageBox(settingsWin || win, {
        type: 'warning',
        buttons: ['取消', '恢复默认设置'],
        defaultId: 0,
        cancelId: 0,
        title: '恢复默认设置',
        message: '将重置 AI、语音、互动与系统选项',
        detail: '当前角色、尺寸与桌面位置会保留；人设卡、自定义角色包与本地存档文件不会被删除。',
      });
      if (confirm.response !== 1) return { ok: true, cancelled: true, snapshot: buildSettingsSnapshot() };
      return resetAllSettingsToDefaults();
    }
    default:
      return { ok: false, error: '未知操作: ' + String(action) };
  }
}

function setPetVisible(visible, announce = true) {
  if (!win || win.isDestroyed()) return;
  petHidden = !visible;
  if (petHidden && dragTarget) finishDrag();
  for (const target of [win, buddyWin]) {
    if (!target || target.isDestroyed()) continue;
    if (visible) target.showInactive();
    else target.hide();
  }
  if (visible) {
    if (!pauses.size) cursor.start();
    cursor.invalidate();
    if (announce) {
      win.webContents.send('pet:play', 'greet');
      win.webContents.send('pet:toast', '我回来啦漂泊者~');
    }
  } else if (!pauses.size) {
    cursor.stop();
  }
  rebuildTrayMenu();
  sendSettingsSnapshot();
}

function togglePetHidden() {
  setPetVisible(petHidden);
}

function openChat(target) {
  if (!target || target.isDestroyed()) return;
  if (petHidden) setPetVisible(true, false);
  restorePet(target);
  target.webContents.send('pet:toggle-chat');
  target.show();
  target.focus();
}

function openChatFromHotkey() {
  openChat(win);
}

function petMenu(target) {
  const pet = petFor(target);
  const buddy = target === buddyWin;
  return [
    { label: '和我聊天', click: () => openChat(target) },
    { label: pet.dock ? '回到桌面' : '靠边探头', visible: state.edgeSnap,
      click: () => pet.dock ? restorePet(target) : snapNearest(target) },
    { label: '互动', submenu: [
      ...[['snack', '喂点心'], ['cuddle', '贴一贴'], ['cheer', '打气'], ['starry', '星星眼'], ['doze', '打个盹']].map(
        ([clip, label]) => ({ label, click: () => target.webContents.send('pet:play', clip) })),
    ] },
    { label: '切换角色', submenu: allCharacters().map(c => ({
      label: c.name, type: 'radio', checked: c.id === pet.character,
      click: () => buddy ? applySettingsUpdate({ buddyCharacter: c.id }) : setCharacter(c.id),
    })) },
    { type: 'separator' },
    { label: '控制中心…', click: openSettingsWindow },
    { label: '更多选项', submenu: buildMenuTemplate() },
    { label: '隐藏桌宠', click: togglePetHidden },
    { label: '退出', click: () => app.quit() },
  ];
}

function buildMenuTemplate() {
  const loginSettings =
    process.platform === 'win32' || process.platform === 'darwin'
      ? app.getLoginItemSettings()
      : { openAtLogin: false };

  const chars = allCharacters();
  const wp = computeWaveplates();
  const resets = computeSolarisResets();
  const pomoActive = pomodoroEndsAt > Date.now();

  return [
    {
      label: `《鸣潮》2.5D 开源桌宠 · v${appVersion()}`,
      enabled: false,
    },
    {
      label: '⚙️ 打开控制中心…',
      click: () => openSettingsWindow(),
    },
    { type: 'separator' },
    {
      label: `切换角色 (${chars.length})`,
      submenu: [
        ...chars.map((c) => ({
          label: c.name,
          type: 'radio',
          checked: state.character === c.id,
          click: () => setCharacter(c.id, true),
        })),
        { type: 'separator' },
        {
          label: '🎨 打开本地离线角色工坊',
          click: () => openLocalWorkshopWindow(),
        },
        {
          label: '📂 导入自定义角色包 (.json)...',
          click: () => promptImportPackDialog(),
        },
        {
          label: '📁 打开自定义角色包目录',
          click: () => shell.openPath(customPacksDir()),
        },
        ...(customCharacters.length
          ? [
              {
                label: '🗑️ 移除已导入角色',
                submenu: customCharacters.map((c) => ({
                  label: `移除 ${c.name}`,
                  click: () => removeCustomPack(c.id),
                })),
              },
            ]
          : []),
      ],
    },
    {
      label: '互动动作',
      submenu: [
        { label: '俏皮单眼 (Wink 😉)', click: () => win?.webContents.send('pet:play', 'wink') },
        { label: '共鸣觉醒 (Starry ✨)', click: () => win?.webContents.send('pet:play', 'starry') },
        { label: '开心雀跃 (Happy ^ ^)', click: () => win?.webContents.send('pet:play', 'happy') },
        { label: '元气应援 (Cheer ♪)', click: () => win?.webContents.send('pet:play', 'cheer') },
        { label: '元气问好 (Greet 👋)', click: () => win?.webContents.send('pet:play', 'greet') },
        { label: '害羞脸红 (Shy //)', click: () => win?.webContents.send('pet:play', 'shy') },
        { label: '歪头疑惑 (Curious ?)', click: () => win?.webContents.send('pet:play', 'curious') },
        { label: '惊喜发现 (Surprised !)', click: () => win?.webContents.send('pet:play', 'surprised') },
        { label: '晕头转向 (Dizzy >_<)', click: () => win?.webContents.send('pet:play', 'dizzy') },
        { label: '困倦打盹 (Doze zzZ)', click: () => win?.webContents.send('pet:play', 'doze') },
        { label: '乖巧点头 (Nod)', click: () => win?.webContents.send('pet:play', 'nod') },
        { label: '轻轻摇头 (Shake)', click: () => win?.webContents.send('pet:play', 'shake') },
        { label: '傲娇生气 (Angry)', click: () => win?.webContents.send('pet:play', 'angry') },
      ],
    },
    {
      label: '常驻神态表情',
      submenu: [
        { label: '平静自然 (Neutral)', click: () => win?.webContents.send('pet:play', 'expr:neutral') },
        { label: '笑眼弯弯 (Happy ^ ^)', click: () => win?.webContents.send('pet:play', 'expr:happy') },
        { label: '俏皮眨眼 (Wink 😉)', click: () => win?.webContents.send('pet:play', 'expr:wink') },
        { label: '星芒闪耀 (Starry ✨)', click: () => win?.webContents.send('pet:play', 'expr:starry') },
        { label: '半阖困倦 (Sleepy)', click: () => win?.webContents.send('pet:play', 'expr:sleepy') },
        { label: '傲娇鼓脸 (Angry)', click: () => win?.webContents.send('pet:play', 'expr:angry') },
      ],
    },
    {
      label: '👯 双共鸣者同屏搭档',
      submenu: [
        {
          label: state.buddy?.enabled ? '关闭同屏副宠' : '召唤同屏副宠（拖到一起贴贴对视）',
          type: 'checkbox',
          checked: Boolean(state.buddy?.enabled),
          click: () => {
            spawnOrCloseBuddyWindow(!state.buddy?.enabled);
            rebuildTrayMenu();
          },
        },
        { type: 'separator' },
        ...chars.map((c) => ({
          label: `副宠：${c.name}`,
          type: 'radio',
          checked: state.buddy?.character === c.id,
          click: () => {
            state.buddy = Object.assign({ enabled: false, character: 'rover-female', size: 200 }, state.buddy, { character: c.id });
            saveSettings();
            pushBuddyState();
            rebuildTrayMenu();
          },
        })),
      ],
    },
    {
      label: '🎵 听歌节拍律动 (BPM Groove)',
      submenu: [
        {
          label: '关闭律动（默认 · 零待机占用）',
          type: 'radio',
          checked: !state.grooveBpm,
          click: () => {
            state.grooveBpm = 0;
            saveSettings();
            dispatchBridgeCommand({ groove: 0 });
            rebuildTrayMenu();
          },
        },
        ...[96, 124].map((bpm) => ({
          label: `${bpm} BPM · 每拍轻果冻点头 + 微微摇晃`,
          type: 'radio',
          checked: state.grooveBpm === bpm,
          click: () => {
            state.grooveBpm = bpm;
            saveSettings();
            dispatchBridgeCommand({ groove: bpm });
            rebuildTrayMenu();
          },
        })),
      ],
    },
    {
      label: '🔇 静音戳戳啵唧音效',
      type: 'checkbox',
      checked: Boolean(state.sfxMute),
      click: () => {
        state.sfxMute = !state.sfxMute;
        saveSettings();
        syncAudioSettings();
        rebuildTrayMenu();
      },
    },
    {
      label: '🔊 离线语音播报（100% 本地）',
      submenu: [
        ...[
          ['off', '关闭语音（默认）'],
          ['system', '系统离线中文语音包（零安装）'],
          ['sovits', '本机 GPT-SoVITS (127.0.0.1:9880)'],
        ].map(([mode, label]) => ({
          label,
          type: 'radio',
          checked: (state.ttsMode || 'off') === mode,
          click: () => {
            state.ttsMode = mode;
            saveSettings();
            syncAudioSettings();
            rebuildTrayMenu();
          },
        })),
      ],
    },
    {
      label: wp.active ? `⚡ 结晶波片: ${wp.current}/240 (${wp.etaText})` : '⚡ 结晶波片恢复追踪',
      submenu: [
        { label: `🌅 ${resets.dailyText}`, enabled: false },
        { label: `📅 ${resets.weeklyText}${resets.isSundayNightUrgent ? ' ⚠️ 今晚记得清周本！' : ''}`, enabled: false },
        { type: 'separator' },
        {
          label: wp.active ? `当前: ${wp.current} / 240 · ${wp.etaText}` : '尚未同步当前波片数值',
          enabled: false,
        },
        { type: 'separator' },
        { label: '刚清完体力 → 设为 0 / 240', click: () => setWaveplates(0) },
        { label: '同步为 40 / 240', click: () => setWaveplates(40) },
        { label: '同步为 80 / 240', click: () => setWaveplates(80) },
        { label: '同步为 120 / 240', click: () => setWaveplates(120) },
        { label: '同步为 160 / 240', click: () => setWaveplates(160) },
        { label: '同步为 200 / 240', click: () => setWaveplates(200) },
        { type: 'separator' },
        {
          label: '+20 波片微调',
          enabled: wp.active,
          click: () => setWaveplates(computeWaveplates().current + 20),
        },
        {
          label: '-40 波片 (刚刷完声骸本)',
          enabled: wp.active,
          click: () => setWaveplates(computeWaveplates().current - 40),
        },
        {
          label: '-60 波片 (刚打完无音区/周本)',
          enabled: wp.active,
          click: () => setWaveplates(computeWaveplates().current - 60),
        },
        {
          label: '在桌宠下方常驻显示波片数字',
          type: 'checkbox',
          checked: Boolean(state.showHudPill),
          click: () => {
            state.showHudPill = !state.showHudPill;
            saveSettings();
            pushHudToRenderer();
            rebuildTrayMenu();
          },
        },
      ],
    },
    {
      label: pomoActive ? '⏱️ 专注番茄钟 (进行中)' : '⏱️ 索拉里斯专注陪伴',
      submenu: [
        { label: '开启 25 分钟专注番茄钟', click: () => startPomodoro(25) },
        { label: '开启 45 分钟深度专注', click: () => startPomodoro(45) },
        ...(pomoActive
          ? [{ label: '停止当前专注计时', click: () => startPomodoro(0) }]
          : []),
      ],
    },
    {
      label: '对话与人设',
      submenu: [
        { label: '和桌宠聊天', click: openChatFromHotkey },
        { label: '配置外接模型…', click: openSettingsWindow },
        { type: 'separator' },
        {
          label: '🎭 重置当前角色为内置原味人设',
          click: () => {
            if (state.customPersonas) {
              delete state.customPersonas[state.character];
              pushStateToRenderer();
              saveSettings();
            }
            win?.webContents.send('pet:toast', '已恢复内置共鸣者设定');
          },
        },
      ],
    },
    {
      label: '桌宠尺寸 (Alt + 滚轮)',
      submenu: SIZE_PRESETS.map((p) => ({
        label: p.label,
        type: 'radio',
        checked: Math.abs(state.size - p.size) < 12,
        click: () => setPetSize(p.size),
      })),
    },
    { type: 'separator' },
    {
      label: '动画帧率',
      submenu: [30, 60, 120, 0].map(rate => ({
        label: rate ? rate + ' FPS' : '跟随显示器',
        type: 'radio',
        checked: state.maxFps === rate,
        click: () => {
          state.maxFps = rate;
          saveSettings();
          pushStateToRenderer();
          rebuildTrayMenu();
        },
      })),
    },
    {
      label: '全屏鼠标视线跟随',
      type: 'checkbox',
      checked: state.followCursor,
      click: () => {
        state.followCursor = !state.followCursor;
        saveSettings();
        pushStateToRenderer();
        rebuildTrayMenu();
      },
    },
    {
      label: '自然待机小动作 (歪头/打盹)',
      type: 'checkbox',
      checked: Boolean(state.ambientIdle),
      click: () => {
        state.ambientIdle = !state.ambientIdle;
        saveSettings();
        rebuildTrayMenu();
      },
    },
    {
      label: '鸣潮运行时自动穿透',
      type: 'checkbox',
      visible: process.platform === 'win32',
      checked: state.autoGhostInGame,
      click: () => {
        state.autoGhostInGame = !state.autoGhostInGame;
        if (!state.autoGhostInGame) {
          gameRunning = false;
          gameGhostOverride = null;
          syncGhostMode();
          pushStateToRenderer();
        }
        startGameWatch();
        saveSettings();
        rebuildTrayMenu();
      },
    },
    {
      label: '锁定鼠标全穿透 (Ctrl+Shift+M)',
      type: 'checkbox',
      checked: isGhost(),
      click: () => toggleLockedClickThrough(),
    },
    ...(getUser32Bindings() !== null
      ? [
          {
            label: '🪟 自动趴在活动窗口右上框',
            type: 'checkbox',
            checked: Boolean(state.perchOnActiveWindow),
            click: () => {
              state.perchOnActiveWindow = !state.perchOnActiveWindow;
              startWindowPerchLoop();
              saveSettings();
              rebuildTrayMenu();
            },
          },
        ]
      : []),
    {
      label: '重新加载桌宠画面',
      click: () => {
        for (const target of [win, buddyWin]) {
          if (target && !target.isDestroyed()) target.webContents.reload();
        }
      },
    },
    {
      label: petHidden ? '👁️ 显示桌宠 (Ctrl+Shift+H)' : '🙈 隐藏桌宠 (Ctrl+Shift+H)',
      click: () => togglePetHidden(),
    },
    {
      label: '重置到屏幕右下角',
      click: () => handleSettingsAction('reset-position'),
    },
    {
      label: isPortableModeActive() ? '💾 绿色便携模式（已启用 ./data）' : '💾 切换为绿色便携模式（迁移至 ./data）',
      enabled: !isPortableModeActive(),
      click: () => enablePortableModeAndMigrate(),
    },
    ...(process.platform === 'win32' || process.platform === 'darwin'
      ? [
          {
            label: '开机自动启动',
            type: 'checkbox',
            checked: Boolean(loginSettings.openAtLogin),
            click: (item) => {
              app.setLoginItemSettings({ openAtLogin: item.checked });
              rebuildTrayMenu();
            },
          },
        ]
      : []),
    { type: 'separator' },
    {
      label: '退出桌宠',
      click: () => {
        app.quit();
      },
    },
  ];
}

function rebuildTrayMenu() {
  if (!tray) return;
  const chars = allCharacters();
  const charMeta = chars.find((c) => c.id === state.character) || chars[0];
  const wp = computeWaveplates();
  const wpTip = wp.active ? ` · ⚡${wp.current}/240` : '';
  tray.setToolTip(`鸣潮桌宠 · ${charMeta.name}${wpTip}${isGhost() ? ' [全穿透]' : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate(buildMenuTemplate()));
}

const { createCursorRouter } = require('./cursor.cjs');
const cursor = createCursorRouter({
  position: () => screen.getCursorScreenPoint(),
  sendCursor: (target, data) => target.webContents.send('pet:cursor', data),
  ignoreMouse: (target, value) => target.setIgnoreMouseEvents(value, { forward: true }),
  follow: () => state.followCursor,
  locked: isGhost,
  activity: now => { lastActivityAt = now; },
});

const { createRecovery } = require('./recovery.cjs');
const recoveries = new WeakMap();

function attachSession(target) {
  cursor.attach(target);
  const contents = target.webContents;
  const chat = createChat({ dispatch: cmd => {
    if (!target.isDestroyed() && !contents.isDestroyed() && !contents.isCrashed()) dispatchBridgeCommand(cmd, target);
  } });
  chats.set(target, chat);
  const reset = () => {
    chat.cancel();
    cursor.reset(target);
    if (dragTarget === target) finishDrag();
  };
  const recovery = createRecovery({
    reset,
    reload: () => {
      if (!target.isDestroyed()) contents.reload();
    },
    exhausted: () => tray?.displayBalloon({
      title: '桌宠画面未能恢复',
      content: '一分钟内已重试三次，请从托盘菜单重新加载画面。',
    }),
  });
  recoveries.set(target, recovery);
  target.once('closed', () => {
    recovery.dispose();
    chat.cancel();
    if (dragTarget === target) finishDrag();
  });
  contents.on('did-start-loading', reset);
  contents.on('render-process-gone', recovery.fail);
}

ipcMain.on('pet:graphics-lost', ev => {
  recoveries.get(BrowserWindow.fromWebContents(ev.sender))?.fail();
});

function syncGhostMode() {
  if (isGhost() && dragTarget) finishDrag();
  cursor.invalidate();
}

function moveDrag(pt) {
  const target = dragTarget;
  const pet = petFor(target);
  const drag = dragOffset;
  if (!drag.moved && Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) <= 5) return;
  drag.moved = true;
  const span = winSpanFor(pet.size);
  if (pet.dock && drag.dock) {
    const next = slideDock(drag.dock, drag.area, drag.start, pt);
    if (next) {
      if (pet.dock.ratio === next.ratio) return;
      const old = dockLayout(pet.dock, drag.area, span, pet.size);
      const pos = dockLayout(next, drag.area, span, pet.size);
      pet.dock = next;
      if (pet.x !== pos.x || pet.y !== pos.y) {
        pet.x = pos.x;
        pet.y = pos.y;
        movePet(target, pos.x, pos.y, drag.scale);
      }
      if (old.peek.along !== pos.peek.along) sendPetState(target);
      return;
    }
    drag.dx = drag.dy = span / 2;
    placePet(target, null, { x: Math.round(pt.x - drag.dx), y: Math.round(pt.y - drag.dy) });
  }
  const nx = Math.round(pt.x - drag.dx);
  const ny = Math.round(pt.y - drag.dy);
  if (nx === pet.x && ny === pet.y) return;
  pet.x = nx;
  pet.y = ny;
  const scale = screen.getDisplayNearestPoint(pt).scaleFactor;
  movePet(target, nx, ny, scale === drag.scale ? scale : undefined);
  drag.scale = scale;
}

function startHighFpsDragLoop() {
  clearInterval(dragTimer);
  dragTimer = setInterval(() => {
    if (!dragTarget || dragTarget.isDestroyed()) return finishDrag();
    moveDrag(screen.getCursorScreenPoint());
  }, 4);
}

function createPetWindow(pos, span, isBuddy) {
  const appIconPath = path.join(__dirname, '../vendor/app-icon.png');
  const target = new BrowserWindow({
    x: pos.x,
    y: pos.y,
    width: span,
    height: span,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    thickFrame: false,
    roundedCorners: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    icon: fs.existsSync(appIconPath) ? appIconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Highest desktop pet z-order level so she floats reliably over maximized editors & browsers
  target.setAlwaysOnTop(true, 'screen-saver');
  if (!isBuddy) target.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  stripWin11DwmBorder(target);
  target.on('focus', () => stripWin11DwmBorder(target));
  attachSession(target);
  return target;
}

function createWindow() {
  scanCustomCharacters();
  state = settings.load(allCharacters());
  const span = winSpanFor(state.size);
  const pos = currentDock(state) || (
    state.x != null && state.y != null
      ? clampToVisibleDisplays(state.x, state.y, span)
      : defaultCornerPosition(span));
  state.x = pos.x;
  state.y = pos.y;

  win = createPetWindow(pos, span, false);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => {
    pushStateToRenderer();
    syncAudio(win);
    if (state.grooveBpm > 0) dispatchBridgeCommand({ groove: state.grooveBpm });
    if (!state.dock) win.webContents.send('pet:play', 'greet');
    restorePomodoro();
  });
}

// Lock and suspend can overlap. Resume only after both conditions clear.
function setPowerPause(reason, paused) {
  const wasPaused = pauses.size > 0;
  if (paused) pauses.add(reason);
  else pauses.delete(reason);
  if (wasPaused === (pauses.size > 0)) return;
  if (pauses.size) {
    connectionTest?.cancel();
    if (dragTarget) finishDrag();
    cursor.stop();
    gameWatch.stop();
    clearInterval(companionTimer);
    clearInterval(perchTimer);
    clearInterval(pomodoroTickTimer);
    settings.flush();
    for (const target of [win, buddyWin]) chats.get(target)?.cancel();
  } else {
    lastActivityAt = Date.now();
    if (!petHidden) cursor.start();
    startGameWatch();
    startWindowPerchLoop();
    startCompanionLoop();
    if (pomodoroEndsAt) {
      tickPomodoro();
      if (pomodoroEndsAt) pomodoroTickTimer = setInterval(tickPomodoro, 1000);
    }
  }
  pushStateToRenderer();
}

function createTray() {
  const iconPath = path.join(__dirname, '../vendor/tray-icon.png');
  const img = nativeImage.createFromPath(iconPath);
  tray = new Tray(img);
  rebuildTrayMenu();
  tray.on('click', () => {
    if (!win || win.isDestroyed()) return;
    if (petHidden) {
      setPetVisible(true);
      return;
    }
    win.webContents.send('pet:play', 'happy');
  });
  tray.on('double-click', () => openSettingsWindow());
}

if (gotLock) app.whenReady().then(() => {
  installPureLocalNetworkGuard();
  powerMonitor.on('lock-screen', () => setPowerPause('lock', true));
  powerMonitor.on('unlock-screen', () => setPowerPause('lock', false));
  powerMonitor.on('suspend', () => setPowerPause('sleep', true));
  powerMonitor.on('resume', () => setPowerPause('sleep', false));
  createWindow();
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(event, refreshDisplays);
  createTray();
  cursor.start();
  startCompanionLoop();
  startBridgeServer();
  startGameWatch();
  startWindowPerchLoop();
  if (state.buddy?.enabled) spawnOrCloseBuddyWindow(true);

  // Global hotkeys:
  // Ctrl+Shift+M -> 全穿透幽灵模式
  // Ctrl+Shift+K -> 下一位共鸣者
  // Ctrl+Shift+H -> 隐藏 / 显示桌宠
  // Alt+Space   -> AI 共鸣对话胶囊（被输入法/启动器占用时自动回退 Ctrl+Shift+C）
  globalShortcut.register('CommandOrControl+Shift+M', () => toggleLockedClickThrough());
  globalShortcut.register('CommandOrControl+Shift+K', () => {
    const chars = allCharacters();
    const idx = chars.findIndex((c) => c.id === state.character);
    const next = chars[(idx + 1) % chars.length];
    setCharacter(next.id, true);
  });
  globalShortcut.register('CommandOrControl+Shift+H', () => togglePetHidden());
  let chatHotkeyOk = false;
  try {
    chatHotkeyOk = globalShortcut.register('Alt+Space', openChatFromHotkey);
  } catch {}
  if (chatHotkeyOk) {
    activeShortcuts.chat = 'Alt+Space';
  } else {
    let fallbackOk = false;
    try {
      fallbackOk = globalShortcut.register('CommandOrControl+Shift+C', openChatFromHotkey);
    } catch {}
    activeShortcuts.chat = fallbackOk ? 'Ctrl+Shift+C' : '未注册，请用右键菜单';
  }
  sendSettingsSnapshot();
});

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) {
    if (petHidden) setPetVisible(true, false);
    win.webContents.send('pet:play', 'cheer');
    win.webContents.send('pet:toast', '我已经在桌面上啦~');
  }
});

ipcMain.handle('pet:get-state', ev => rendererState(ev.sender === buddyWin?.webContents));

ipcMain.handle('pet:load-pack', async (_e, id) => {
  const custom = customCharacters.find((c) => c.id === id);
  if (custom) {
    return fs.promises.readFile(path.join(customPacksDir(), custom.file), 'utf8');
  }
  const safeId = BUILTIN_CHARACTERS.find((c) => c.id === id)?.id || 'aemeath';
  const packPath = path.join(__dirname, '../vendor/avatars', `${safeId}.json`);
  return fs.promises.readFile(packPath, 'utf8');
});

ipcMain.handle('pet:import-pack-json', async (_e, { fileName, rawJson }) => {
  return importCustomPackContent(fileName, rawJson);
});

ipcMain.handle('pet:chat-ask', (ev, msg) => askPetLLM(BrowserWindow.fromWebContents(ev.sender), msg));

ipcMain.handle('pet:import-chara-card', async (_ev, fileName, base64Bytes) => {
  try {
    const buf = Buffer.from(base64Bytes, 'base64');
    const card = parseSillyTavernCard(buf, fileName);
    const target = BrowserWindow.fromWebContents(_ev.sender);
    if (!target || !chats.has(target)) return { ok: false, cancelled: true };
    const charId = rendererState(target === buddyWin).character;
    state.customPersonas = state.customPersonas || {};
    state.customPersonas[charId] = card;
    pushStateToRenderer();
    saveSettings();
    const helloEmotion = card.greeting ? 'happy' : 'cheer';
    const helloText = card.greeting ? card.greeting : `已载入「${card.name}」的共鸣人设卡！`;
    if (typeof dispatchBridgeCommand === 'function') {
      dispatchBridgeCommand({ emotion: helloEmotion, text: helloText }, target);
    }
    return { ok: true, name: card.name };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

// 关闭对话胶囊后把焦点归还给用户正在使用的软件
ipcMain.on('pet:chat-closed', ev => {
  const target = BrowserWindow.fromWebContents(ev.sender);
  chats.get(target)?.cancel();
  target?.blur();
});

ipcMain.on('pet:chat-clear', ev => {
  const target = BrowserWindow.fromWebContents(ev.sender);
  chats.get(target)?.reset?.();
});

ipcMain.on('pet:open-settings', () => openSettingsWindow());

// ---------------------------------------------------------------------------
// Control Center IPC (settings window only sends validated patches)
// ---------------------------------------------------------------------------
ipcMain.handle('settings:get', ev => ev.sender === settingsWin?.webContents ? buildSettingsSnapshot() : null);

ipcMain.on('settings:close', (ev) => {
  const target = BrowserWindow.fromWebContents(ev.sender);
  if (target && target === settingsWin) target.close();
});

ipcMain.handle('settings:update', (ev, patch) => {
  if (ev.sender !== settingsWin?.webContents) return { ok: false };
  try {
    return applySettingsUpdate(patch);
  } catch (error) {
    return { ok: false, error: String(error?.message || error) };
  }
});

ipcMain.handle('settings:action', async (ev, action, payload) => {
  if (ev.sender !== settingsWin?.webContents) return { ok: false };
  try {
    return await handleSettingsAction(action, payload);
  } catch (error) {
    return { ok: false, error: String(error?.message || error) };
  }
});

ipcMain.handle('settings:test-llm', (ev, config) => {
  if (ev.sender !== settingsWin?.webContents) return { ok: false };
  return testConnection(config);
});

ipcMain.on('pet:hit', (ev, zones) => {
  cursor.setZones(BrowserWindow.fromWebContents(ev.sender), zones);
});

ipcMain.on('pet:alpha-mask', (ev, data) => {
  cursor.setMask(BrowserWindow.fromWebContents(ev.sender), data);
});

ipcMain.on('pet:mask-rect', (ev, rect) => {
  cursor.moveMask(BrowserWindow.fromWebContents(ev.sender), rect);
});

ipcMain.on('pet:drag-start', (ev, local) => {
  const target = BrowserWindow.fromWebContents(ev.sender);
  if (!target || (target !== win && target !== buddyWin) || target.isDestroyed() || isGhost() || dragTarget || pauses.size) return;
  cursor.stop();
  const b = target.getBounds();
  // Use the original press, even if the cursor has moved during the IPC round trip.
  const pt = Number.isFinite(local?.x) && Number.isFinite(local?.y)
    ? { x: Math.round(b.x + local.x), y: Math.round(b.y + local.y) }
    : screen.getCursorScreenPoint();
  dragTarget = target;
  const display = screen.getDisplayNearestPoint(pt);
  dragOffset = {
    start: pt, scale: display.scaleFactor, dx: pt.x - b.x, dy: pt.y - b.y,
    dock: petFor(target).dock, area: display.workArea,
  };
  startHighFpsDragLoop();
});

ipcMain.on('pet:drag-stop', (ev, action) => {
  if (dragTarget && ev.sender === dragTarget.webContents) finishDrag(action);
});

function finishDrag(action) {
  if (!dragOffset) return;
  clearInterval(dragTimer);
  dragTimer = null;
  const target = dragTarget;
  const live = !target.isDestroyed() && !target.webContents.isCrashed();
  const pt = screen.getCursorScreenPoint();
  if (live && action === 'drag') moveDrag(pt);
  const { moved, dock: startedDocked } = dragOffset;
  dragOffset = null;
  dragTarget = null;
  if (live && moved && !petFor(target).dock && (action === 'drag' || action === 'tap')) {
    const pet = petFor(target);
    const b = target.getBounds();
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const display = screen.getDisplayNearestPoint(pt);
    const dock = state.edgeSnap ? dockAt(display, center, pt, startedDocked ? 0 : pet.size) : null;
    if (dock) placePet(target, dock);
    else target.webContents.send('pet:play', 'land');
  } else if (live && !moved && action === 'tap') {
    restorePet(target);
  }
  if (moved) saveSettings();
  perchPauseUntil = Date.now() + 25000;
  if (!pauses.size && !petHidden) {
    cursor.start();
    if (moved && live) checkBuddyProximity(false);
  }
}

ipcMain.on('pet:resize-step', (ev, delta) => {
  const senderWin = BrowserWindow.fromWebContents(ev.sender);
  if (senderWin && senderWin === buddyWin) {
    setBuddySize((state.buddy?.size || 200) + (delta > 0 ? 20 : -20));
    return;
  }
  setPetSize(state.size + (delta > 0 ? 20 : -20));
});

ipcMain.on('pet:cycle-char', (ev, delta) => {
  const senderWin = BrowserWindow.fromWebContents(ev.sender);
  if (senderWin && senderWin === buddyWin) {
    cycleBuddyCharacter(delta);
    return;
  }
  const chars = allCharacters();
  if (!chars.length) return;
  const idx = Math.max(0, chars.findIndex((c) => c.id === state.character));
  const step = delta < 0 ? -1 : 1;
  const next = chars[(idx + step + chars.length) % chars.length];
  setCharacter(next.id, true);
});

ipcMain.on('pet:context-menu', (ev) => {
  const senderWin = BrowserWindow.fromWebContents(ev.sender);
  const target = senderWin && senderWin === buddyWin ? buddyWin : win;
  if (!target || target.isDestroyed()) return;
  rebuildTrayMenu();
  const menu = Menu.buildFromTemplate(petMenu(target));
  menu.popup({ window: target });
});

app.on('will-quit', () => {
  for (const target of [win, buddyWin]) {
    recoveries.get(target)?.dispose();
    chats.get(target)?.cancel();
  }
  if (dragTarget) finishDrag();
  connectionTest?.cancel();
  cursor.stop();
  settings.flush();
  clearInterval(dragTimer);
  clearInterval(companionTimer);
  clearInterval(pomodoroTickTimer);
  gameWatch.stop();
  clearInterval(perchTimer);
  stopBridgeServer();
  globalShortcut.unregisterAll();
  if (buddyWin && !buddyWin.isDestroyed()) buddyWin.destroy();
  if (workshopWin && !workshopWin.isDestroyed()) workshopWin.destroy();
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.destroy();
});

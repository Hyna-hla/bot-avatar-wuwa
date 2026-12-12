'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  globalShortcut,
  nativeImage,
  dialog,
  shell,
} = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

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

// Window span gives generous transparent bleed around wide halos, ribbons & horns so 0px ever clips
const winSpanFor = (petSize) => Math.round(petSize * 1.92);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let win = null;
let tray = null;
let cursorTimer = null;
let dragTimer = null;
let companionTimer = null;
let pomodoroTickTimer = null;
let isOpaqueHit = false;
let lastIgnoreState = null;
let dragOffset = null;
let lastCursorX = null;
let lastCursorY = null;
let lastActivityAt = Date.now();
let pomodoroEndsAt = 0;
let customCharacters = [];

// Explicitly tell Windows 11 DWM to NEVER draw a 1px window border or corner frame around the transparent pet window!
function stripWin11DwmBorder(browserWin) {
  if (process.platform !== 'win32' || !browserWin || browserWin.isDestroyed()) return;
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
      '$noBorder = [uint32]0xFFFFFFFE; [Win11Dwm]::DwmSetWindowAttribute($h, 34, [ref]$noBorder, 4) | Out-Null;',
      '$noRound  = [uint32]1;          [Win11Dwm]::DwmSetWindowAttribute($h, 33, [ref]$noRound,  4) | Out-Null;',
      '$ncOff    = [uint32]1;          [Win11Dwm]::DwmSetWindowAttribute($h, 2,  [ref]$ncOff,    4) | Out-Null;',
    ].join(' ');
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: 5000 },
      () => {},
    );
  } catch {}
}

function settingsPath() {
  return path.join(app.getPath('userData'), 'wuwa-pet-settings.json');
}

function customPacksDir() {
  const d = path.join(app.getPath('userData'), 'custom-packs');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function scanCustomCharacters() {
  const dir = customPacksDir();
  const list = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (!raw || !raw.rig || !raw.layers?.face) continue;
      const slug = file.replace(/\.json$/i, '');
      const id = slug.startsWith('custom-') ? slug : `custom-${slug}`;
      const displayName = raw.name || slug.replace(/^custom-/, '');
      list.push({
        id,
        file,
        name: `★ ${displayName}`,
        greet: `${displayName} 就位，随时待命！`,
        builtin: false,
      });
    } catch {}
  }
  customCharacters = list;
}

function allCharacters() {
  return [...BUILTIN_CHARACTERS, ...customCharacters];
}

function loadSettings() {
  scanCustomCharacters();
  const defaults = {
    character: 'aemeath',
    size: 220,
    x: null,
    y: null,
    followCursor: true,
    lockedClickThrough: false,
    ambientIdle: true,
    showHudPill: false,
    waveplateBase: 0,
    waveplateSyncedAt: 0,
    waveplateNotifiedLevel: 0, // 0 = none, 180 = notified 180, 240 = notified full
  };
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    const merged = { ...defaults, ...raw };
    if (!allCharacters().some((c) => c.id === merged.character)) merged.character = defaults.character;
    if (typeof merged.size !== 'number' || merged.size < 120 || merged.size > 480) merged.size = 220;
    return merged;
  } catch {
    return defaults;
  }
}

let state = null;
let saveDebounce = null;
function saveSettings() {
  if (!state) return;
  clearTimeout(saveDebounce);
  saveDebounce = setTimeout(() => {
    try {
      fs.writeFileSync(settingsPath(), JSON.stringify(state, null, 2));
    } catch {}
  }, 150);
}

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
    pushHudToRenderer();
    rebuildTrayMenu();
    win?.webContents.send('pet:toast', '已结束专注计时');
    return;
  }
  pomodoroEndsAt = Date.now() + minutes * 60 * 1000;
  pushHudToRenderer();
  rebuildTrayMenu();
  win?.webContents.send('pet:play', 'nod');
  win?.webContents.send('pet:toast', `开启 ${minutes} 分钟索拉里斯专注陪伴~`);
  pomodoroTickTimer = setInterval(() => {
    if (!pomodoroEndsAt) {
      clearInterval(pomodoroTickTimer);
      return;
    }
    if (Date.now() >= pomodoroEndsAt) {
      pomodoroEndsAt = 0;
      clearInterval(pomodoroTickTimer);
      pushHudToRenderer();
      rebuildTrayMenu();
      win?.webContents.send('pet:play', 'cheer');
      win?.webContents.send('pet:toast', '专注完成！辛苦啦漂泊者，站起来休息一下吧~ ♪');
      return;
    }
    pushHudToRenderer();
  }, 1000);
}

function pushHudToRenderer() {
  if (!win || win.isDestroyed() || !state) return;
  const wp = computeWaveplates();
  let pomoText = '';
  if (pomodoroEndsAt > Date.now()) {
    const remSec = Math.max(0, Math.ceil((pomodoroEndsAt - Date.now()) / 1000));
    const m = String(Math.floor(remSec / 60)).padStart(2, '0');
    const s = String(remSec % 60).padStart(2, '0');
    pomoText = `⏱ ${m}:${s}`;
  }
  const wpText = state.showHudPill && wp.active ? `⚡ ${wp.current}/240` : '';
  win.webContents.send('pet:hud', { wpText, pomoText });
}

function startCompanionLoop() {
  clearInterval(companionTimer);
  // Runs once every 45 seconds (negligible 0.000% CPU!) for Waveplate reminders & optional gentle ambient idle life
  companionTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !state) return;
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

function applyMouseIgnore(ignore) {
  if (!win || win.isDestroyed()) return;
  const next = Boolean(state.lockedClickThrough || ignore);
  if (next === lastIgnoreState) return;
  lastIgnoreState = next;
  win.setIgnoreMouseEvents(next, { forward: true });
}

function pushStateToRenderer() {
  if (!win || win.isDestroyed()) return;
  const chars = allCharacters();
  const charMeta = chars.find((c) => c.id === state.character) || chars[0];
  win.webContents.send('pet:state', {
    ...state,
    characterMeta: charMeta,
    characters: chars,
  });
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
  const parsed = JSON.parse(rawJson);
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
  fs.writeFileSync(path.join(customPacksDir(), `${id}.json`), JSON.stringify(parsed));
  scanCustomCharacters();
  setCharacter(id, false);
  win?.webContents.send('pet:play', 'cheer');
  win?.webContents.send('pet:toast', `已导入新角色「${parsed.name}」~ ♪`);
  return { ok: true, id, name: parsed.name };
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
      const raw = fs.readFileSync(fp, 'utf8');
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
  } catch {}
  scanCustomCharacters();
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
  const bottomY = oldBounds.y + oldBounds.height;
  const newSpan = winSpanFor(clamped);
  const nextX = Math.round(centerX - newSpan / 2);
  const nextY = Math.round(bottomY - newSpan);

  state.size = clamped;
  state.x = nextX;
  state.y = nextY;
  win.setBounds({ x: nextX, y: nextY, width: newSpan, height: newSpan });
  saveSettings();
  pushStateToRenderer();
  rebuildTrayMenu();
}

function toggleLockedClickThrough() {
  state.lockedClickThrough = !state.lockedClickThrough;
  lastIgnoreState = null;
  applyMouseIgnore(!isOpaqueHit);
  saveSettings();
  pushStateToRenderer();
  if (win && !win.isDestroyed()) {
    win.webContents.send(
      'pet:toast',
      state.lockedClickThrough
        ? '已开启全穿透模式 (Ctrl+Shift+M 解除)'
        : '已恢复互动模式',
    );
  }
  rebuildTrayMenu();
}

function buildMenuTemplate() {
  const loginSettings =
    process.platform === 'win32' || process.platform === 'darwin'
      ? app.getLoginItemSettings()
      : { openAtLogin: false };

  const chars = allCharacters();
  const wp = computeWaveplates();
  const pomoActive = pomodoroEndsAt > Date.now();

  return [
    {
      label: '《鸣潮》2.5D 开源桌宠 · v1.2',
      enabled: false,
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
      label: wp.active ? `⚡ 结晶波片: ${wp.current}/240 (${wp.etaText})` : '⚡ 结晶波片恢复追踪',
      submenu: [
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
      label: '锁定鼠标全穿透 (Ctrl+Shift+M)',
      type: 'checkbox',
      checked: state.lockedClickThrough,
      click: () => toggleLockedClickThrough(),
    },
    {
      label: '重置到屏幕右下角',
      click: () => {
        if (!win || win.isDestroyed()) return;
        const span = winSpanFor(state.size);
        const pos = defaultCornerPosition(span);
        state.x = pos.x;
        state.y = pos.y;
        win.setBounds({ x: pos.x, y: pos.y, width: span, height: span });
        saveSettings();
      },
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
  tray.setToolTip(`鸣潮桌宠 · ${charMeta.name}${wpTip}${state.lockedClickThrough ? ' [全穿透]' : ''}`);
  tray.setContextMenu(Menu.buildFromTemplate(buildMenuTemplate()));
}

function startGlobalCursorLoop() {
  clearInterval(cursorTimer);
  // 60Hz lightweight OS cursor check; emits ZERO IPC events when cursor is stationary or while dragging!
  cursorTimer = setInterval(() => {
    if (!win || win.isDestroyed() || dragOffset) return;
    const pt = screen.getCursorScreenPoint();
    if (pt.x === lastCursorX && pt.y === lastCursorY) return;
    lastCursorX = pt.x;
    lastCursorY = pt.y;
    lastActivityAt = Date.now();

    const b = win.getBounds();
    const localX = pt.x - b.x;
    const localY = pt.y - b.y;
    const insideWindow = localX >= 0 && localX <= b.width && localY >= 0 && localY <= b.height;

    if (!insideWindow && !state.lockedClickThrough) {
      isOpaqueHit = false;
      applyMouseIgnore(true);
    }

    if (state.followCursor || insideWindow) {
      win.webContents.send('pet:cursor', {
        x: localX,
        y: localY,
        inside: insideWindow,
      });
    }
  }, 16);
}

function startHighFpsDragLoop() {
  clearInterval(dragTimer);
  // 240Hz ultra-low-latency Win32 SetWindowPos loop during active drag (zero setBounds layout invalidation, zero IPC!)
  dragTimer = setInterval(() => {
    if (!dragOffset || !win || win.isDestroyed()) {
      clearInterval(dragTimer);
      dragTimer = null;
      return;
    }
    const pt = screen.getCursorScreenPoint();
    const nx = Math.round(pt.x - dragOffset.dx);
    const ny = Math.round(pt.y - dragOffset.dy);
    if (nx !== state.x || ny !== state.y) {
      state.x = nx;
      state.y = ny;
      win.setPosition(nx, ny, false);
    }
  }, 4);
}

function createWindow() {
  state = loadSettings();
  const span = winSpanFor(state.size);
  const pos =
    state.x != null && state.y != null
      ? clampToVisibleDisplays(state.x, state.y, span)
      : defaultCornerPosition(span);
  state.x = pos.x;
  state.y = pos.y;

  const appIconPath = path.join(__dirname, '../vendor/app-icon.png');
  win = new BrowserWindow({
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
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  stripWin11DwmBorder(win);
  win.on('focus', () => stripWin11DwmBorder(win));
  applyMouseIgnore(true);

  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => {
    pushStateToRenderer();
    const chars = allCharacters();
    const charMeta = chars.find((c) => c.id === state.character) || chars[0];
    win.webContents.send('pet:toast', charMeta.greet);
  });
}

function createTray() {
  const iconPath = path.join(__dirname, '../vendor/tray-icon.png');
  const img = nativeImage.createFromPath(iconPath);
  tray = new Tray(img);
  rebuildTrayMenu();
  tray.on('click', () => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('pet:play', 'happy');
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
  startGlobalCursorLoop();
  startCompanionLoop();

  // Global hotkeys:
  // Ctrl+Shift+M -> Toggle full click-through ghost mode
  // Ctrl+Shift+K -> Cycle next WuWa character
  globalShortcut.register('CommandOrControl+Shift+M', () => toggleLockedClickThrough());
  globalShortcut.register('CommandOrControl+Shift+K', () => {
    const chars = allCharacters();
    const idx = chars.findIndex((c) => c.id === state.character);
    const next = chars[(idx + 1) % chars.length];
    setCharacter(next.id, true);
  });
});

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) {
    win.webContents.send('pet:play', 'cheer');
    win.webContents.send('pet:toast', '我已经在桌面上啦~');
  }
});

ipcMain.handle('pet:get-state', () => {
  const chars = allCharacters();
  const charMeta = chars.find((c) => c.id === state.character) || chars[0];
  return { ...state, characterMeta: charMeta, characters: chars };
});

ipcMain.handle('pet:load-pack', async (_e, id) => {
  const custom = customCharacters.find((c) => c.id === id);
  if (custom) {
    const raw = await fs.promises.readFile(path.join(customPacksDir(), custom.file), 'utf8');
    return JSON.parse(raw);
  }
  const safeId = BUILTIN_CHARACTERS.find((c) => c.id === id)?.id || 'aemeath';
  const packPath = path.join(__dirname, '../vendor/avatars', `${safeId}.json`);
  const raw = await fs.promises.readFile(packPath, 'utf8');
  return JSON.parse(raw);
});

ipcMain.handle('pet:import-pack-json', async (_e, { fileName, rawJson }) => {
  return importCustomPackContent(fileName, rawJson);
});

ipcMain.on('pet:hit', (_e, opaque) => {
  isOpaqueHit = Boolean(opaque);
  if (!dragOffset) {
    applyMouseIgnore(!isOpaqueHit);
  }
});

ipcMain.on('pet:drag-start', () => {
  if (!win || win.isDestroyed() || state.lockedClickThrough) return;
  const pt = screen.getCursorScreenPoint();
  const b = win.getBounds();
  dragOffset = { dx: pt.x - b.x, dy: pt.y - b.y };
  applyMouseIgnore(false);
  startHighFpsDragLoop();
});

ipcMain.on('pet:drag-stop', () => {
  if (!dragOffset) return;
  dragOffset = null;
  clearInterval(dragTimer);
  dragTimer = null;
  saveSettings();
});

ipcMain.on('pet:resize-step', (_e, delta) => {
  setPetSize(state.size + (delta > 0 ? 20 : -20));
});

ipcMain.on('pet:cycle-char', (_e, delta) => {
  const chars = allCharacters();
  if (!chars.length) return;
  const idx = Math.max(0, chars.findIndex((c) => c.id === state.character));
  const step = delta < 0 ? -1 : 1;
  const next = chars[(idx + step + chars.length) % chars.length];
  setCharacter(next.id, true);
});

ipcMain.on('pet:context-menu', () => {
  if (!win || win.isDestroyed()) return;
  rebuildTrayMenu();
  const menu = Menu.buildFromTemplate(buildMenuTemplate());
  menu.popup({ window: win });
});

app.on('will-quit', () => {
  clearInterval(cursorTimer);
  clearInterval(dragTimer);
  clearInterval(companionTimer);
  clearInterval(pomodoroTickTimer);
  globalShortcut.unregisterAll();
});

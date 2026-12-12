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
} = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CHARACTERS = [
  { id: 'shorekeeper', name: '守岸人 (Shorekeeper)', greet: '我会一直在这里守望你。' },
  { id: 'aemeath', name: '爱弥斯 (Aemeath)', greet: '今天也打起精神出发吧~ ♪' },
  { id: 'qingxiao', name: '清宵 (Qingxiao)', greet: '流云随风，心境澄明。' },
  { id: 'lily', name: '莉莉 (Lily)', greet: '白百合今日也开得正好呢。' },
  { id: 'denia', name: '达妮娅 (Denia)', greet: '群星的轨迹，捕捉到啦！' },
  { id: 'rover-female', name: '女漂泊者 (Rover F)', greet: '收到，随时准备行动。' },
  { id: 'rover-male', name: '男漂泊者 (Rover M)', greet: '嗯，交给我吧。' },
];

const SIZE_PRESETS = [
  { label: '小巧 (160px)', size: 160 },
  { label: '标准 (220px)', size: 220 },
  { label: '大号 (290px)', size: 290 },
  { label: '特大 (360px)', size: 360 },
];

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
let isOpaqueHit = false;
let lastIgnoreState = null;
let dragOffset = null;
let lastCursorX = null;
let lastCursorY = null;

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

function loadSettings() {
  const defaults = {
    character: 'aemeath',
    size: 220,
    x: null,
    y: null,
    followCursor: true,
    lockedClickThrough: false,
    ghostOpacity: 0.92,
  };
  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    const merged = { ...defaults, ...raw };
    if (!CHARACTERS.some((c) => c.id === merged.character)) merged.character = defaults.character;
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
  const charMeta = CHARACTERS.find((c) => c.id === state.character) || CHARACTERS[0];
  win.webContents.send('pet:state', {
    ...state,
    characterMeta: charMeta,
    characters: CHARACTERS,
  });
}

function setCharacter(id, showGreet = true) {
  const found = CHARACTERS.find((c) => c.id === id);
  if (!found) return;
  state.character = found.id;
  saveSettings();
  pushStateToRenderer();
  if (showGreet && win && !win.isDestroyed()) {
    win.webContents.send('pet:toast', found.greet);
  }
  rebuildTrayMenu();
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
  const loginSettings = process.platform === 'win32' || process.platform === 'darwin'
    ? app.getLoginItemSettings()
    : { openAtLogin: false };

  return [
    {
      label: '《鸣潮》2.5D 桌宠 · WuWa Bot',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: '切换角色',
      submenu: CHARACTERS.map((c) => ({
        label: c.name,
        type: 'radio',
        checked: state.character === c.id,
        click: () => setCharacter(c.id, true),
      })),
    },
    {
      label: '互动动作',
      submenu: [
        { label: '开心雀跃 (^ ^)', click: () => win?.webContents.send('pet:play', 'happy') },
        { label: '乖巧点头 (Nod)', click: () => win?.webContents.send('pet:play', 'nod') },
        { label: '轻轻摇头 (Shake)', click: () => win?.webContents.send('pet:play', 'shake') },
        { label: '傲娇生气 (Angry)', click: () => win?.webContents.send('pet:play', 'angry') },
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
  const charMeta = CHARACTERS.find((c) => c.id === state.character) || CHARACTERS[0];
  tray.setToolTip(`鸣潮桌宠 · ${charMeta.name}${state.lockedClickThrough ? ' [全穿透]' : ''}`);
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
    const charMeta = CHARACTERS.find((c) => c.id === state.character) || CHARACTERS[0];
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

  // Global hotkeys:
  // Ctrl+Shift+M -> Toggle full click-through ghost mode
  // Ctrl+Shift+K -> Cycle next WuWa character
  globalShortcut.register('CommandOrControl+Shift+M', () => toggleLockedClickThrough());
  globalShortcut.register('CommandOrControl+Shift+K', () => {
    const idx = CHARACTERS.findIndex((c) => c.id === state.character);
    const next = CHARACTERS[(idx + 1) % CHARACTERS.length];
    setCharacter(next.id, true);
  });
});

app.on('second-instance', () => {
  if (win && !win.isDestroyed()) {
    win.webContents.send('pet:play', 'happy');
    win.webContents.send('pet:toast', '我已经在桌面上啦~');
  }
});

ipcMain.handle('pet:get-state', () => {
  const charMeta = CHARACTERS.find((c) => c.id === state.character) || CHARACTERS[0];
  return { ...state, characterMeta: charMeta, characters: CHARACTERS };
});

ipcMain.handle('pet:load-pack', async (_e, id) => {
  const safeId = CHARACTERS.find((c) => c.id === id)?.id || 'aemeath';
  const packPath = path.join(__dirname, '../vendor/avatars', `${safeId}.json`);
  const raw = await fs.promises.readFile(packPath, 'utf8');
  return JSON.parse(raw);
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

ipcMain.on('pet:context-menu', () => {
  if (!win || win.isDestroyed()) return;
  const menu = Menu.buildFromTemplate(buildMenuTemplate());
  menu.popup({ window: win });
});

app.on('will-quit', () => {
  clearInterval(cursorTimer);
  clearInterval(dragTimer);
  globalShortcut.unregisterAll();
});

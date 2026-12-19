'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

// Pack switching can leave hundreds of MiB of disposable decoded images in Blink.
// Coalesce a burst of switches and trim only this pet's renderer once it settles.
let lastRevision = null;
let switched = 0;
let trimTimer;
function publishMask(data) {
  if (data?.mask && data.revision !== lastRevision) {
    if (lastRevision !== null) switched++;
    lastRevision = data.revision;
    if (switched >= 3) {
      clearTimeout(trimTimer);
      // Bound cache growth even if the user keeps cycling without pausing.
      trimTimer = setTimeout(() => {
        switched = 0;
        webFrame.clearCache();
      }, switched >= 12 ? 0 : 1200);
    }
  }
  ipcRenderer.send('pet:alpha-mask', data);
}

contextBridge.exposeInMainWorld('petAPI', {
  onState: (cb) => ipcRenderer.on('pet:state', (_e, state) => cb(state)),
  onCursor: (cb) => ipcRenderer.on('pet:cursor', (_e, pt) => cb(pt)),
  onPlayAction: (cb) => ipcRenderer.on('pet:play', (_e, action) => cb(action)),
  onToast: (cb) => ipcRenderer.on('pet:toast', (_e, text) => cb(text)),
  onHud: (cb) => ipcRenderer.on('pet:hud', (_e, hud) => cb(hud)),
  onBridgeCmd: (cb) => ipcRenderer.on('pet:bridge-cmd', (_e, cmd) => cb(cmd)),
  setHitZones: (zones) => ipcRenderer.send('pet:hit', zones),
  graphicsLost: () => ipcRenderer.send('pet:graphics-lost'),
  sendAlphaMask: publishMask,
  startDrag: (x, y) => ipcRenderer.send('pet:drag-start', { x, y }),
  stopDrag: action => ipcRenderer.send('pet:drag-stop', action),
  moveMask: rect => ipcRenderer.send('pet:mask-rect', rect),
  resizeStep: (delta) => ipcRenderer.send('pet:resize-step', delta),
  showContextMenu: () => ipcRenderer.send('pet:context-menu'),
  requestState: () => ipcRenderer.invoke('pet:get-state'),
  loadPack: async (id) => JSON.parse(await ipcRenderer.invoke('pet:load-pack', id)),
  importPackJson: (fileName, rawJson) => ipcRenderer.invoke('pet:import-pack-json', { fileName, rawJson }),
  cycleCharacter: (delta) => ipcRenderer.send('pet:cycle-char', delta),
  // Phase 7: AI 共鸣对话胶囊 + SillyTavern 角色卡
  askChat: (msg) => ipcRenderer.invoke('pet:chat-ask', msg),
  importCharaCard: (fileName, base64Bytes) => ipcRenderer.invoke('pet:import-chara-card', fileName, base64Bytes),
  onToggleChat: (callback) => ipcRenderer.on('pet:toggle-chat', () => callback()),
  onChatReset: cb => ipcRenderer.on('pet:chat-reset', () => cb()),
  chatClosed: () => ipcRenderer.send('pet:chat-closed'),
  clearChat: () => ipcRenderer.send('pet:chat-clear'),
  openSettings: () => ipcRenderer.send('pet:open-settings'),
  // Phase 15: 双共鸣者贴贴对视
  onBuddyResonance: (cb) => ipcRenderer.on('pet:buddy-resonance', (_e, data) => cb(data)),
});

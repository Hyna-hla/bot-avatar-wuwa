'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  onState: (cb) => ipcRenderer.on('pet:state', (_e, state) => cb(state)),
  onCursor: (cb) => ipcRenderer.on('pet:cursor', (_e, pt) => cb(pt)),
  onPlayAction: (cb) => ipcRenderer.on('pet:play', (_e, action) => cb(action)),
  onToast: (cb) => ipcRenderer.on('pet:toast', (_e, text) => cb(text)),
  onHud: (cb) => ipcRenderer.on('pet:hud', (_e, hud) => cb(hud)),
  onBridgeCmd: (cb) => ipcRenderer.on('pet:bridge-cmd', (_e, cmd) => cb(cmd)),
  setHit: (opaque) => ipcRenderer.send('pet:hit', Boolean(opaque)),
  sendAlphaMask: (maskArray) => ipcRenderer.send('pet:alpha-mask', maskArray),
  setDockHover: (hovering) => ipcRenderer.send('pet:dock-hover', Boolean(hovering)),
  startDrag: () => ipcRenderer.send('pet:drag-start'),
  stopDrag: () => ipcRenderer.send('pet:drag-stop'),
  resizeStep: (delta) => ipcRenderer.send('pet:resize-step', delta),
  showContextMenu: () => ipcRenderer.send('pet:context-menu'),
  requestState: () => ipcRenderer.invoke('pet:get-state'),
  loadPack: (id) => ipcRenderer.invoke('pet:load-pack', id),
  importPackJson: (fileName, rawJson) => ipcRenderer.invoke('pet:import-pack-json', { fileName, rawJson }),
  cycleCharacter: (delta) => ipcRenderer.send('pet:cycle-char', delta),
  // Phase 7: AI 共鸣对话胶囊 + SillyTavern 角色卡
  askChat: (msg) => ipcRenderer.invoke('pet:chat-ask', msg),
  importCharaCard: (fileName, base64Bytes) => ipcRenderer.invoke('pet:import-chara-card', fileName, base64Bytes),
  onToggleChat: (callback) => ipcRenderer.on('pet:toggle-chat', () => callback()),
  chatClosed: () => ipcRenderer.send('pet:chat-closed'),
  // Phase 8: 波片快捷微调
  adjustWaveplate: (delta) => ipcRenderer.send('pet:adjust-waveplate', Number(delta)),
  // Phase 15: 双共鸣者贴贴对视
  onBuddyResonance: (cb) => ipcRenderer.on('pet:buddy-resonance', (_e, data) => cb(data)),
});

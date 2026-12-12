'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petAPI', {
  onState: (cb) => ipcRenderer.on('pet:state', (_e, state) => cb(state)),
  onCursor: (cb) => ipcRenderer.on('pet:cursor', (_e, pt) => cb(pt)),
  onPlayAction: (cb) => ipcRenderer.on('pet:play', (_e, action) => cb(action)),
  onToast: (cb) => ipcRenderer.on('pet:toast', (_e, text) => cb(text)),
  onHud: (cb) => ipcRenderer.on('pet:hud', (_e, hud) => cb(hud)),
  setHit: (opaque) => ipcRenderer.send('pet:hit', Boolean(opaque)),
  startDrag: () => ipcRenderer.send('pet:drag-start'),
  stopDrag: () => ipcRenderer.send('pet:drag-stop'),
  resizeStep: (delta) => ipcRenderer.send('pet:resize-step', delta),
  showContextMenu: () => ipcRenderer.send('pet:context-menu'),
  requestState: () => ipcRenderer.invoke('pet:get-state'),
  loadPack: (id) => ipcRenderer.invoke('pet:load-pack', id),
  importPackJson: (fileName, rawJson) => ipcRenderer.invoke('pet:import-pack-json', { fileName, rawJson }),
  cycleCharacter: (delta) => ipcRenderer.send('pet:cycle-char', delta),
});

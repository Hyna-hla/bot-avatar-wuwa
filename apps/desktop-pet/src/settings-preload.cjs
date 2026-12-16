'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('settingsAPI', {
  getSnapshot: () => ipcRenderer.invoke('settings:get'),
  update: (patch) => ipcRenderer.invoke('settings:update', patch),
  action: (name, payload) => ipcRenderer.invoke('settings:action', name, payload),
  listModels: (config) => ipcRenderer.invoke('settings:list-models', config),
  testLlm: (config) => ipcRenderer.invoke('settings:test-llm', config),
  onChanged: (cb) => ipcRenderer.on('settings:changed', (_e, snapshot) => cb(snapshot)),
  close: () => ipcRenderer.send('settings:close'),
});
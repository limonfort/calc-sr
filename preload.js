const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  hasKey: () => ipcRenderer.invoke('key:get'),
  setKey: (key) => ipcRenderer.invoke('key:set', key),
  listModels: (key) => ipcRenderer.invoke('gemini:models', key),
  generate: (model, body) => ipcRenderer.invoke('gemini:generate', model, body),
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  setBadge: (n) => ipcRenderer.invoke('badge:set', n),
  version: () => ipcRenderer.invoke('app:version'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  onUpdate: (cb) => ipcRenderer.on('update:status', (_e, s) => cb(s)),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
});

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  hasKey: () => ipcRenderer.invoke('key:get'),
  setKey: (key) => ipcRenderer.invoke('key:set', key),
  listModels: (key) => ipcRenderer.invoke('gemini:models', key),
  generate: (model, body) => ipcRenderer.invoke('gemini:generate', model, body),
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  setBadge: (n) => ipcRenderer.invoke('badge:set', n),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
});

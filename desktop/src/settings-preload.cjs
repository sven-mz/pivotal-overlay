const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('settings', {
  get: () => ipcRenderer.invoke('settings:get'),
  save: values => ipcRenderer.invoke('settings:save', values),
  copy: text => ipcRenderer.invoke('settings:copy', text),
  folder: () => ipcRenderer.invoke('settings:folder'),
})

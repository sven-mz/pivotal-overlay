const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('settings', {
  get: () => ipcRenderer.invoke('settings:get'),
  save: values => ipcRenderer.invoke('settings:save', values),
  copy: text => ipcRenderer.invoke('settings:copy', text),
  update: () => ipcRenderer.invoke('settings:update'),
  onUpdate: show => ipcRenderer.on('update', (_event, label) => show(label)),
  station: () => ipcRenderer.invoke('settings:station'),
  folder: () => ipcRenderer.invoke('settings:folder'),
})

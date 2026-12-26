const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('pc', {
  get: () => ipcRenderer.invoke('pc:get'),
  choose: mode => ipcRenderer.invoke('pc:choose', mode),
  find: () => ipcRenderer.invoke('pc:find'),
  pair: (address, code) => ipcRenderer.invoke('pc:pair', address, code),
  unpair: () => ipcRenderer.invoke('pc:unpair'),
  copy: what => ipcRenderer.invoke('pc:copy', what),
  addToObs: () => ipcRenderer.invoke('pc:obs'),
  startCs2: () => ipcRenderer.invoke('pc:cs2'),
  update: () => ipcRenderer.invoke('pc:update'),
  onChange: show => {
    const listen = (_event, state) => show(state)
    ipcRenderer.on('pc', listen)
    return () => ipcRenderer.off('pc', listen)
  },
})

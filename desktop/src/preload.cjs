// The admin and the Director look for the key here, so nobody has to type it in the app.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktopApp', {
  settings: () => ipcRenderer.send('open-settings'),
  addToObs: id => ipcRenderer.invoke('obs:add', id),
  startCs2: port => ipcRenderer.invoke('cs2:start', port),
  checkPc: port => ipcRenderer.invoke('pc:check', port),
  obsLogin: () => ipcRenderer.invoke('obs:login'),
  hotkeys: keys => ipcRenderer.invoke('hotkeys', keys),
  onHotkey: perform => {
    const listen = (_event, action) => perform(action)
    ipcRenderer.on('hotkey', listen)
    return () => ipcRenderer.off('hotkey', listen)
  },
})
const { key, address, stored } = ipcRenderer.sendSync('key')
// The port was changed, and the storage of the old one comes along.
if (stored) {
  localStorage.clear()
  for (const [name, value] of Object.entries(stored)) localStorage.setItem(name, value)
}
// The Stations page starts with the address of this PC, which can change. One that was entered there stays.
const shown = localStorage.getItem('stations.address'), filled = localStorage.getItem('stations.address.app')
if (!shown || shown === filled) for (const name of ['stations.address', 'stations.address.app']) {
  if (address) localStorage.setItem(name, address)
  else localStorage.removeItem(name)
}
if (key) sessionStorage.setItem('pivotal-admin-key', key)
else if (location.protocol === 'http:') sessionStorage.removeItem('pivotal-admin-key')

// The admin and the Director have a window each, so a link from one to the other goes there.
const area = path => /^\/(admin|director)\//.exec(path)?.[1]
window.addEventListener('click', event => {
  const link = event.target instanceof Element && event.target.closest('a[href]')
  if (!link || event.button || event.ctrlKey || event.shiftKey || event.metaKey || link.target === '_blank' || link.hasAttribute('download')) return
  const url = new URL(link.href), to = area(url.pathname), from = area(location.pathname)
  if (url.origin !== location.origin || !to || !from || to === from) return
  event.preventDefault()
  ipcRenderer.send('go', url.pathname)
}, true)

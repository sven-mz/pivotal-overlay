// The admin and the Director look for the key here, so nobody has to type it in the app.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktopApp', { settings: () => ipcRenderer.send('open-settings') })
const { key, address } = ipcRenderer.sendSync('key')
// The Stations page starts with the address of this PC. One that was entered there stays.
if (address && !localStorage.getItem('stations.address')) localStorage.setItem('stations.address', address)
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

// The admin and the Director look for the key here, so nobody has to type it in the app.
const { ipcRenderer } = require('electron')
const key = ipcRenderer.sendSync('key')
if (key) sessionStorage.setItem('pivotal-admin-key', key)
else if (location.protocol === 'http:') sessionStorage.removeItem('pivotal-admin-key')

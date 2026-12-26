import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { Server } from './server.js'

const here = import.meta.dirname
const icon = nativeImage.createFromPath(path.join(here, '../build/icon.png'))
// Recordings can get large, so on Windows the data is not in the roaming profile.
const folder = process.env.PIVOTAL_FOLDER || (process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Pivotal Overlay') : app.getPath('userData'))
app.setPath('userData', path.join(folder, 'app'))

const file = path.join(folder, 'settings.json')
/** `network` lets other PCs in, and then every change needs the key. */
let settings = { port: 3000, network: false, key: randomBytes(24).toString('hex') }
let win, settingsWin, tray, quitting = false, hinted = false

const origin = () => `http://127.0.0.1:${settings.port}`
const isOwn = url => { try { return new URL(url).origin === origin() } catch { return false } }
const outside = url => { if (/^https?:/i.test(url)) shell.openExternal(url) }

const server = new Server({
  runtime: app.isPackaged ? path.join(process.resourcesPath, 'runtime') : path.join(here, '../runtime'),
  folder, version: app.getVersion(), onDown: failed,
})

function save() {
  mkdirSync(folder, { recursive: true })
  writeFileSync(file, JSON.stringify(settings, null, 2), { mode: 0o600 })
}

/** Pages of the overlay may open each other. Everything else belongs in the browser. */
function guard(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isOwn(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon } }
    outside(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', event => { if (!isOwn(event.url)) { event.preventDefault(); outside(event.url) } })
  // Without this, a form with unsaved changes would keep its window open without a word.
  contents.on('will-prevent-unload', event => {
    const leave = dialog.showMessageBoxSync({ type: 'question', message: 'Leave without saving?', detail: 'Changes on this page are not saved.',
      buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1, noLink: true })
    if (leave === 0) event.preventDefault()
  })
}
app.on('web-contents-created', (_event, contents) => { if (contents.getType() === 'window') guard(contents) })

function open(page) {
  if (!win) {
    win = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, icon, autoHideMenuBar: true, backgroundColor: '#101114',
      webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true } })
    win.on('close', event => {
      if (quitting) return
      // A window closed by mistake must not take the overlay off the air.
      event.preventDefault()
      win.hide()
      if (!hinted) tray.displayBalloon?.({ icon, title: 'Pivotal Overlay keeps running', content: 'The overlay stays on. To stop it, choose Quit here.' })
      hinted = true
    })
    win.on('closed', () => { win = undefined })
    page ??= '/admin/dashboard'
  }
  if (page) win.loadURL(origin() + page)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function openSettings() {
  if (settingsWin) return settingsWin.focus()
  settingsWin = new BrowserWindow({ width: 560, height: 620, title: 'Settings', icon, autoHideMenuBar: true, backgroundColor: '#101114',
    webPreferences: { preload: path.join(here, 'settings-preload.cjs'), sandbox: true } })
  settingsWin.on('closed', () => { settingsWin = undefined })
  settingsWin.loadFile(path.join(here, 'settings.html'))
}

/** Whether to go on, although a match may be on air. */
async function mayStop(action) {
  let live = false
  try { live = (await (await fetch(origin() + '/api/matches', { signal: AbortSignal.timeout(2000) })).json()).some(m => m.status === 'live') } catch { /* Without an answer nothing is on air. */ }
  if (!live) return true
  const { response } = await dialog.showMessageBox({ type: 'warning', message: 'A match is live.', detail: 'The overlay leaves the stream and running recordings end.',
    buttons: [action, 'Cancel'], defaultId: 1, cancelId: 1, noLink: true })
  return response === 0
}

async function quit() {
  if (!await mayStop('Quit')) return
  quitting = true
  await server.stop()
  app.exit()
}

async function failed(error) {
  const { response } = await dialog.showMessageBox({ type: 'error', message: error.message, detail: 'The log says more.',
    buttons: ['Try again', 'Settings', 'Open log', 'Quit'], cancelId: 3, noLink: true })
  if (response === 0) return run()
  if (response === 1) return openSettings()
  if (response === 2) { await shell.openPath(server.log); return failed(error) }
  await server.stop()
  app.exit()
}

/** Starts the server with the settings and shows the app. */
async function run() {
  try { await server.start(settings) } catch (error) { await failed(error); return }
  open(win ? new URL(win.webContents.getURL() || origin()).pathname : undefined)
}

const addresses = () => Object.values(networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address)

ipcMain.on('key', event => {
  // Only pages of this server get the key, and only while it asks for one.
  event.returnValue = settings.network && event.senderFrame && isOwn(event.senderFrame.url) ? settings.key : null
})
const fromSettings = work => (event, ...args) => { if (event.sender === settingsWin?.webContents) return work(...args) }
ipcMain.handle('settings:get', fromSettings(() => ({ ...settings, addresses: addresses(), version: app.getVersion() })))
ipcMain.handle('settings:copy', fromSettings(text => clipboard.writeText(String(text))))
ipcMain.handle('settings:folder', fromSettings(() => shell.openPath(server.data)))
ipcMain.handle('settings:save', fromSettings(async ({ port, network }) => {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return 'Use a port from 1024 to 65535.'
  if (port === settings.port && network === settings.network && server.wanted) return ''
  if (!await mayStop('Restart the server')) return 'Nothing was changed.'
  // The running server is found by the old settings, so it is stopped first.
  await server.stop()
  settings = { ...settings, port, network: !!network }
  save()
  await run()
  return ''
}))

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (server.wanted) open() })
  app.on('activate', () => { if (server.wanted) open() })
  app.on('window-all-closed', () => { /* The tray keeps the app running. */ })
  app.on('before-quit', event => { if (!quitting) { event.preventDefault(); quit() } })
  app.whenReady().then(() => {
    try { settings = { ...settings, ...JSON.parse(readFileSync(file, 'utf8')) } } catch { save() }
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: 'File', submenu: [{ label: 'Settings', click: openSettings }, { label: 'Open data folder', click: () => shell.openPath(server.data) }, { type: 'separator' }, { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: quit }] },
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
    ]))
    tray = new Tray(icon.resize({ width: 32, height: 32 }))
    tray.setToolTip('Pivotal Overlay')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open', click: () => open() },
      { label: 'Director', click: () => open('/director/console') },
      { label: 'Settings', click: openSettings },
      { label: 'Open data folder', click: () => shell.openPath(server.data) },
      { type: 'separator' },
      { label: 'Quit', click: quit },
    ]))
    tray.on('click', () => open())
    return run()
  })
}

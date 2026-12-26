import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, protocol, shell, Tray } from 'electron'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { isPort, startCs2 } from './cs2.js'
import { addOverlay, obsLogin, withObs } from './obs.js'
import { Server } from './server.js'
import { Station } from './station.js'
import { Updates } from './updates.js'

const here = import.meta.dirname
const icon = nativeImage.createFromPath(path.join(here, '../build/icon.png'))
// Recordings can get large, so on Windows the data is not in the roaming profile.
const folder = process.env.PIVOTAL_FOLDER || (process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Pivotal Overlay') : app.getPath('userData'))
app.setPath('userData', path.join(folder, 'app'))

const file = path.join(folder, 'settings.json')
/** `mode` is main or station, and missing until it was chosen. `network` lets other PCs in, and then every change needs the key.
    `station` is what this PC got when it was paired. */
let settings = { port: 3000, network: false, key: randomBytes(24).toString('hex') }
/** `starting` counts the starts and the messages about them that are still open. */
let settingsWin, pcWin, tray, starting = 0, quitting = false, hinted = false
const windows = {}, start = { admin: '/admin/dashboard', director: '/director/console' }

const origin = () => `http://127.0.0.1:${settings.port}`
const isOwn = url => { try { return new URL(url).origin === origin() } catch { return false } }
/** The page a window shows, if it is one of this server. */
const pathOf = win => { const url = win.webContents.getURL(); return isOwn(url) ? new URL(url).pathname : undefined }
const outside = url => { if (/^https?:/i.test(url)) shell.openExternal(url) }

const runtime = app.isPackaged ? path.join(process.resourcesPath, 'runtime') : path.join(here, '../runtime')
const server = new Server({
  runtime,
  folder, version: app.getVersion(), onDown: failed,
})

/** What touches CS2 on this PC. */
const tools = createRequire(import.meta.url)(path.join(runtime, 'server/dist/thisPc.js'))
const station = new Station({
  tools, onPort: save,
  version: app.getVersion(),
  onChange: () => {
    pcWin?.webContents.send('pc', pcState())
  },
})
const pcState = () => ({ mode: settings.mode, paired: !!settings.station, server: settings.station?.server,
  station: { ...station.state, name: station.state.name ?? settings.station?.name, age: station.state.age ?? null }, pc: station.pc, version: app.getVersion(), update: updates.label })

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

/** The admin and the Director each have a window. Closing one only hides it: the overlay stays on, and the Director goes on switching OBS. */
function show(name, page) {
  let win = windows[name]
  if (!win) {
    win = windows[name] = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, icon, autoHideMenuBar: true, backgroundColor: '#101114',
      webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, backgroundThrottling: name !== 'director' } })
    win.on('close', event => {
      if (quitting) return
      event.preventDefault()
      win.hide()
      if (hinted || Object.values(windows).some(w => w?.isVisible())) return
      hinted = true
      tray.displayBalloon?.({ icon, title: 'Pivotal Overlay keeps running', content: 'The overlay stays on. To stop it, choose Quit here.' })
    })
    win.on('closed', () => { windows[name] = undefined; if (name === 'director') globalShortcut.unregisterAll() })
    // A page that goes away cannot give its keys back.
    if (name === 'director') win.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => { if (isMainFrame && !isSameDocument) globalShortcut.unregisterAll() })
    page ??= start[name]
  }
  const now = pathOf(win)
  // The plain Director link means the match that is open there already.
  if (page && page !== now && !(page === start.director && now?.startsWith(page))) win.loadURL(origin() + page)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
const open = page => show('admin', page)
const openDirector = page => show('director', page ?? start.director)

/** The small window that asks what this PC is for, and shows a station how it is. */
function openPc() {
  if (!pcWin) {
    pcWin = new BrowserWindow({ width: 900, height: 720, minWidth: 420, minHeight: 400, icon, autoHideMenuBar: true, backgroundColor: '#101114',
      webPreferences: { preload: path.join(here, 'pc-preload.cjs'), sandbox: true } })
    pcWin.on('closed', () => {
      pcWin = undefined
      // Without an answer there is nothing to keep running.
      if (!settings.mode) app.exit()
    })
    pcWin.loadURL(appPage({ page: 'pc' }))
  }
  pcWin.show()
  pcWin.focus()
}
/** What a click on the icon brings up. */
function front() {
  if (settings.mode !== 'main') openPc()
  else whenUp(open)
}
/** Shows a page, and starts the server first if that failed before. */
async function whenUp(then) {
  if (!server.wanted && !server.launching && !starting && !quitting && settings.mode === 'main') await run()
  if (server.wanted) then()
}
function begin() {
  menus()
  if (settings.mode === 'main') return run()
  if (settings.station) station.start(settings.station)
  pcWin?.webContents.send('pc', pcState())
  return openPc()
}
function choose(mode) {
  const first = !settings.mode
  settings.mode = mode
  save()
  if (!first) { app.relaunch(); return app.exit() }
  if (mode === 'main') pcWin?.close()
  return begin()
}

/** The settings and the window about this PC are pages of the client, but the server may not run when they are needed. So the app hands out the built files itself. */
const appPage = query => 'pivotal://app/app.html?' + new URLSearchParams(query)
protocol.registerSchemesAsPrivileged([{ scheme: 'pivotal', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
async function clientFile(request) {
  const client = path.join(runtime, 'client/dist'), file = path.join(client, decodeURIComponent(new URL(request.url).pathname))
  if (!file.startsWith(client + path.sep)) return new Response(null, { status: 404 })
  try {
    const { body, headers } = await net.fetch(pathToFileURL(file).href)
    return new Response(body, { headers: { 'Content-Type': headers.get('Content-Type') ?? '',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self'" } })
  } catch { return new Response(null, { status: 404 }) }
}
/** Light or dark, as chosen in the menu of the admin. */
async function theme() {
  const win = Object.values(windows).find(w => w && pathOf(w))
  try { return await win?.webContents.executeJavaScript("localStorage.getItem('pivotal-theme')") } catch { /* The page is just loading. */ }
}

async function openSettings() {
  if (settingsWin) return settingsWin.focus()
  settingsWin = new BrowserWindow({ width: 900, height: 780, minWidth: 420, minHeight: 400, title: 'Settings', icon, autoHideMenuBar: true, backgroundColor: '#101114',
    webPreferences: { preload: path.join(here, 'settings-preload.cjs'), sandbox: true } })
  settingsWin.on('closed', () => { settingsWin = undefined })
  const light = await theme() === 'light'
  settingsWin?.loadURL(appPage({ page: 'settings', ...light && { theme: 'light' } }))
}

/** The match that is on air, `unknown` if that cannot be told, or undefined. */
async function onAir() {
  if (settings.mode === 'station') return !settings.station ? undefined : !station.state.online ? { unknown: true } : station.state.live ? { name: station.state.match } : undefined
  if (!server.wanted) return undefined
  try {
    const { live } = await (await fetch(origin() + '/health', { signal: AbortSignal.timeout(3000) })).json()
    return live.length ? { name: live.join(', ') } : undefined
  } catch { return { unknown: true } }
}

/** Whether to go on, although a match may be on air. */
async function mayStop(action) {
  // The overlay does not run on a station.
  const live = settings.mode === 'main' && await onAir()
  if (!live) return true
  const { response } = await dialog.showMessageBox({ type: 'warning', message: live.name ? live.name + ' is live.' : 'The server does not answer.',
    detail: (live.name ? '' : 'A match may be live. ') + 'The overlay leaves the stream and running recordings end.',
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
  starting++
  try {
    const { response } = await dialog.showMessageBox({ type: 'error', message: error.message, detail: 'The log says more.',
      buttons: ['Try again', 'Settings', 'Open log', 'Quit'], cancelId: 3, noLink: true })
    if (response === 0) return await run()
    if (response === 1) return openSettings()
    if (response === 2) { await shell.openPath(server.log); return await failed(error) }
  } finally { starting-- }
  await server.stop()
  app.exit()
}

/** Starts the server with the settings and shows the app. */
async function run() {
  starting++
  try { await server.start(settings) } catch (error) { if (!error.stopped) await failed(error); return } finally { starting-- }
  if (!windows.admin) return open()
  // The address may be a new one, and the pages need the key again.
  for (const win of Object.values(windows)) if (win) {
    const url = win.webContents.getURL()
    win.loadURL(origin() + (URL.canParse(url) ? new URL(url).pathname : ''))
  }
}

const updates = new Updates({
  onAir,
  onChange: () => { menus(); settingsWin?.webContents.send('update', updates.label); pcWin?.webContents.send('pc', pcState()) },
  stop: async () => {
    quitting = true
    station.stop()
    await server.stop()
    for (const win of BrowserWindow.getAllWindows()) win.destroy()
  },
  resume: () => { quitting = false; begin() },
})

function menus() {
  if (settings.mode !== 'main') {
    // Edit is needed for the shortcuts that copy and paste.
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }]))
    return tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open', click: openPc }, ...(settings.mode ? [{ label: updates.label, click: () => updates.click() }] : []), { type: 'separator' }, { label: 'Quit', click: quit },
    ]))
  }
  const settingsItem = { label: 'Settings', click: openSettings }, line = { type: 'separator' }
  const data = { label: 'Open data folder', click: () => shell.openPath(server.data) }
  const update = { id: 'update', label: updates.label, click: () => updates.click() }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [settingsItem, data, update, line, { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: quit }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
  ]))
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: front }, { label: 'Director', click: () => whenUp(openDirector) },
    settingsItem, data, update, line, { label: 'Quit', click: quit },
  ]))
}

const addresses = () => Object.values(networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address)

ipcMain.on('key', event => {
  // Only pages of this server get the key, and only while it asks for one.
  const allowed = settings.network && event.senderFrame && isOwn(event.senderFrame.url), found = addresses()
  // With several networks, only the user knows which one the other PCs are in.
  event.returnValue = allowed ? { key: settings.key, address: found.length === 1 ? found[0] : undefined } : {}
})
ipcMain.on('go', (event, page) => {
  if (!event.senderFrame || !isOwn(event.senderFrame.url) || typeof page !== 'string') return
  if (page.startsWith('/director/')) openDirector(page)
  else if (page.startsWith('/admin/')) open(page)
})
/** Keys that reach the Director while another program is in front. Returns the actions whose key was not free. */
ipcMain.handle('hotkeys', (event, keys) => {
  const director = windows.director?.webContents
  if (event.sender !== director || !isOwn(event.senderFrame?.url) || !Array.isArray(keys)) return
  globalShortcut.unregisterAll()
  return keys.filter(([action, key]) => {
    let last = 0
    try {
      return !globalShortcut.register(key, () => {
        // A key that is held down repeats, after up to a second, and must not switch back and forth.
        const held = Date.now() - last < 1050
        last = Date.now()
        if (!held) director.send('hotkey', action)
      })
    } catch { return true }
  }).map(([action]) => action)
})
/** Adds an overlay link to the OBS of this PC. Resolves to what was done, or to nothing if the user decided against it. */
async function addToObs(url, parent) {
  try {
    const login = await obsLogin()
    return { ok: true, text: await withObs(login, request => addOverlay(request, url, async scene => (await dialog.showMessageBox(parent, { type: 'question',
      message: `Replace the overlay in the OBS scene ${scene}?`, detail: 'It has the link of another match or station. If OBS is streaming this scene, the change is on air at once.',
      buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true })).response === 0)) }
  } catch (error) { return { ok: false, text: error.message } }
}
ipcMain.handle('obs:add', (event, id) => {
  if (!isOwn(event.senderFrame?.url) || !/^[\w-]+$/.test(id)) return
  return addToObs(origin() + '/overlay/' + id, BrowserWindow.fromWebContents(event.sender))
})
const launch = port => startCs2(port, tools).then(text => ({ ok: true, text }), error => ({ ok: false, text: error.message }))
ipcMain.handle('cs2:start', (event, port) => {
  if (!isOwn(event.senderFrame?.url)) return
  return isPort(port) ? launch(port) : { ok: false, text: 'Use a console port from 1024 to 65535.' }
})
/** For the Director, which talks to OBS itself. */
ipcMain.handle('obs:login', async event => {
  if (!isOwn(event.senderFrame?.url)) return
  try { return await obsLogin() } catch (error) { return error.message }
})
ipcMain.on('open-settings', event => { if (event.senderFrame && isOwn(event.senderFrame.url)) openSettings() })
const fromSettings = work => (event, ...args) => { if (event.sender === settingsWin?.webContents) return work(...args) }
ipcMain.handle('settings:get', fromSettings(() => ({ ...settings, addresses: addresses(), version: app.getVersion(), update: updates.label })))
ipcMain.handle('settings:update', fromSettings(() => updates.click()))
ipcMain.handle('settings:copy', fromSettings(text => clipboard.writeText(String(text))))
ipcMain.handle('settings:folder', fromSettings(() => shell.openPath(server.data)))
ipcMain.handle('settings:station', fromSettings(async () => {
  const { response } = await dialog.showMessageBox(settingsWin, { type: 'question', message: 'Use this PC as a station?',
    detail: 'The overlay, the admin and the Director then run on another PC. The data here stays, and you can change back.', buttons: ['Use as station', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true })
  if (response !== 0 || !await mayStop('Stop the overlay')) return
  await server.stop()
  choose('station')
}))
const fromPc = work => (event, ...args) => { if (event.sender === pcWin?.webContents) return work(...args) }
ipcMain.handle('pc:get', fromPc(pcState))
ipcMain.handle('pc:choose', fromPc(mode => { if (['main', 'station'].includes(mode) && mode !== settings.mode) choose(mode) }))
ipcMain.handle('pc:pair', fromPc(async (address, code) => {
  try {
    settings.station = await station.pair(String(address), String(code))
    save()
    station.start(settings.station)
    pcWin?.webContents.send('pc', pcState())
    return ''
  } catch (error) { return error.message }
}))
ipcMain.handle('pc:unpair', fromPc(() => {
  station.stop()
  settings.station = undefined
  save()
  pcWin?.webContents.send('pc', pcState())
}))
ipcMain.handle('pc:copy', fromPc(what => {
  const { server, id } = settings.station ?? {}
  if (server) clipboard.writeText(server + (what === 'dock' ? '/director/dock/station/' : '/overlay/station/') + id)
}))
ipcMain.handle('pc:obs', fromPc(() => {
  const { server, id } = settings.station ?? {}
  return server && addToObs(server + '/overlay/station/' + id, pcWin)
}))
ipcMain.handle('pc:cs2', fromPc(() => launch(settings.station?.port ?? 2020)))
ipcMain.handle('pc:update', fromPc(() => updates.click()))
ipcMain.handle('settings:save', fromSettings(async ({ port, network }) => {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return 'Use a port from 1024 to 65535.'
  if (port === settings.port && network === settings.network && server.wanted) return ''
  if (!await mayStop('Restart the server')) return 'Nothing was changed.'
  starting++
  try {
    // The running server is found by the old settings, so it is stopped first.
    await server.stop()
    settings = { ...settings, port, network: !!network }
    save()
    await run()
  } finally { starting-- }
  return ''
}))

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', front)
  app.on('activate', front)
  app.on('window-all-closed', () => { /* The tray keeps the app running. */ })
  app.on('before-quit', event => {
    if (updates.holds()) event.preventDefault()
    else if (!quitting) { event.preventDefault(); quit() }
  })
  // Windows shows notifications only for a known app.
  app.setAppUserModelId('de.agileowl.pivotal-overlay')
  app.whenReady().then(() => {
    protocol.handle('pivotal', clientFile)
    // Before there were stations, every app was the main one.
    try { settings = { ...settings, mode: 'main', ...JSON.parse(readFileSync(file, 'utf8')) } } catch { /* The first start asks what this PC is for. */ }
    tray = new Tray(icon.resize({ width: 32, height: 32 }))
    tray.setToolTip('Pivotal Overlay')
    tray.on('click', () => front())
    menus()
    updates.start()
    return settings.mode ? begin() : openPc()
  })
}

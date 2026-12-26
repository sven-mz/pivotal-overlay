import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron'
import { createRequire } from 'node:module'
import { renameSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import path from 'node:path'
import { serveClient } from './app-files.js'
import { checkPc } from './check.js'
import { isPort, startCs2 } from './cs2.js'
import { repeatTime } from './hotkey.js'
import { addOverlay, obsLogin, withObs } from './obs.js'
import { Pages } from './pages.js'
import { Server } from './server.js'
import { Settings } from './settings-file.js'
import { SmallWindow } from './small-window.js'
import { Station } from './station.js'
import { Updates } from './updates.js'

const here = import.meta.dirname
const icon = nativeImage.createFromPath(path.join(here, '../build/icon.png'))
// Recordings can get large, so on Windows the data is not in the roaming profile.
const folder = process.env.PIVOTAL_FOLDER || (process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Pivotal Overlay') : app.getPath('userData'))
app.setPath('userData', path.join(folder, 'app'))

/** `starting` counts the starts and the messages about them that are still open. */
let tray, starting = 0, quitting = false
const settings = new Settings(folder)
const pages = new Pages({ settings, icon, isQuitting: () => quitting,
  onHidden: () => tray.displayBalloon?.({ icon, title: 'Pivotal Overlay keeps running', content: 'The overlay stays on. To stop it, choose Quit here.' }) })
const settingsWin = new SmallWindow('settings', { width: 900, height: 780, title: 'Settings', icon },
  { query: async () => await pages.theme() === 'light' ? { theme: 'light' } : {} })
/** The small window that asks what this PC is for, and shows a station how it is. Without an answer there is nothing to keep running. */
const pcWin = new SmallWindow('pc', { width: 900, height: 720, icon }, { onClosed: () => { if (!settings.values.mode) app.exit() } })

const runtime = app.isPackaged ? path.join(process.resourcesPath, 'runtime') : path.join(here, '../runtime')
const server = new Server({
  runtime,
  folder, version: app.getVersion(), onDown: failed,
})

// The server reads this file itself, but Steam and CS2 are also looked for here. What is set already wins, as there.
try { process.loadEnvFile(path.join(server.data, '.env')) } catch { /* Most have none. */ }

/** What touches CS2 on this PC. */
const shared = name => createRequire(import.meta.url)(path.join(runtime, 'server/dist', name))
const tools = shared('thisPc.js'), { searchMainPcs } = shared('discovery.js')
const station = new Station({
  tools, onPort: () => settings.save(),
  version: app.getVersion(),
  onChange: tellPc,
})
const pcState = () => ({ mode: settings.values.mode, paired: !!settings.values.station, server: settings.values.station?.server,
  station: { ...station.state, name: station.state.name ?? settings.values.station?.name, age: station.state.age ?? null }, pc: station.pc, version: app.getVersion(), update: updates.label })

function tellPc() { pcWin.send('pc', pcState()) }

/** Takes over the saved settings. Returns whether the app can go on. */
function load() {
  for (;;) {
    try { settings.load(); return true } catch (error) {
      const answer = dialog.showMessageBoxSync({ type: 'error', message: 'The settings could not be read.',
        detail: `${error.message}\n\nStart over keeps the file as settings.json.old. This PC then gets a new admin key, and a station must be paired again.`,
        buttons: ['Try again', 'Start over', 'Quit'], defaultId: 0, cancelId: 2, noLink: true })
      if (answer === 2) return false
      if (answer === 1) try { renameSync(settings.file, settings.file + '.old') } catch { /* Then the question comes again. */ }
    }
  }
}

app.on('web-contents-created', (_event, contents) => { if (contents.getType() === 'window') pages.guard(contents) })

/** What a click on the icon brings up. */
function front() {
  if (settings.values.mode !== 'main') pcWin.open()
  else whenUp(() => pages.openAdmin())
}
/** Shows a page, and starts the server first if that failed before. */
async function whenUp(then) {
  if (!server.wanted && !server.launching && !starting && !quitting && settings.values.mode === 'main') await run()
  if (server.wanted) then()
}
function begin() {
  menus()
  if (settings.values.mode === 'main') return run()
  if (settings.values.station) station.start(settings.values.station)
  tellPc()
  return pcWin.open()
}
function choose(mode) {
  const first = !settings.values.mode
  settings.change({ mode })
  if (!first) { app.relaunch(); return app.exit() }
  if (mode === 'main') pcWin.close()
  return begin()
}

/** The match that is on air, `unknown` if that cannot be told, or undefined. */
async function onAir() {
  if (settings.values.mode === 'station') return !settings.values.station ? undefined : !station.state.online ? { unknown: true } : station.state.live ? { name: station.state.match } : undefined
  if (!server.wanted) return undefined
  try {
    const { live } = await (await fetch(settings.origin + '/health', { signal: AbortSignal.timeout(3000) })).json()
    return live.length ? { name: live.join(', ') } : undefined
  } catch { return { unknown: true } }
}

/** Whether to go on, although a match may be on air. */
async function mayStop(action) {
  // The overlay does not run on a station.
  const live = settings.values.mode === 'main' && await onAir()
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
    if (response === 1) return settingsWin.open()
    if (response === 2) { await shell.openPath(server.log); return await failed(error) }
  } finally { starting-- }
  await server.stop()
  app.exit()
}

/** Starts the server with the settings and shows the app. */
async function run() {
  starting++
  try { await server.start(settings.values) } catch (error) { if (!error.stopped) await failed(error); return } finally { starting-- }
  if (!pages.windows.admin) return pages.openAdmin()
  pages.reload()
}

const updates = new Updates({
  onAir,
  onChange: () => { menus(); settingsWin.send('update', updates.label); tellPc() },
  stop: async () => {
    quitting = true
    station.stop()
    await server.stop()
    for (const win of BrowserWindow.getAllWindows()) win.destroy()
  },
  resume: () => { quitting = false; begin() },
})

function menus() {
  if (settings.values.mode !== 'main') {
    // Edit is needed for the shortcuts that copy and paste.
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }]))
    return tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open', click: () => pcWin.open() }, ...(settings.values.mode ? [{ label: updates.label, click: () => updates.click() }] : []), { type: 'separator' }, { label: 'Quit', click: quit },
    ]))
  }
  const settingsItem = { label: 'Settings', click: () => settingsWin.open() }, line = { type: 'separator' }
  const data = { label: 'Open data folder', click: () => shell.openPath(server.data) }
  const update = { id: 'update', label: updates.label, click: () => updates.click() }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [settingsItem, data, update, line, { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: quit }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
  ]))
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open', click: front }, { label: 'Director', click: () => whenUp(() => pages.openDirector()) },
    settingsItem, data, update, line, { label: 'Quit', click: quit },
  ]))
}

const addresses = () => Object.values(networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address)

/** Whether a page of this server asks. */
const fromPage = event => settings.owns(event.senderFrame?.url)
ipcMain.on('key', event => {
  // Only pages of this server get the key, and only while it asks for one.
  const own = fromPage(event), found = addresses()
  // With several networks, only the user knows which one the other PCs are in.
  event.returnValue = { stored: own ? pages.storageFor(event.sender) : undefined,
    ...(own && settings.values.network && { key: settings.values.key, address: found.length === 1 ? found[0] : undefined }) }
})
ipcMain.on('go', (event, page) => {
  if (!fromPage(event) || typeof page !== 'string') return
  if (page.startsWith('/director/')) pages.openDirector(page)
  else if (page.startsWith('/admin/')) pages.openAdmin(page)
})
ipcMain.handle('hotkeys', (event, keys) => fromPage(event) ? pages.bindKeys(event.sender, keys) : undefined)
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
  if (!fromPage(event) || !/^[\w-]+$/.test(id)) return
  return addToObs(settings.origin + '/overlay/' + id, BrowserWindow.fromWebContents(event.sender))
})
const launch = port => startCs2(port, tools).then(text => ({ ok: true, text }), error => ({ ok: false, text: error.message }))
ipcMain.handle('cs2:start', (event, port) => {
  if (!fromPage(event)) return
  return isPort(port) ? launch(port) : { ok: false, text: 'Use a console port from 1024 to 65535.' }
})
/** For the setup check of the admin. A link in OBS may also have the network address of this PC. */
ipcMain.handle('pc:check', (event, port) => {
  if (!fromPage(event) || !isPort(port)) return
  const hosts = ['127.0.0.1', 'localhost', ...addresses()].map(host => `${host}:${settings.values.port}`)
  return checkPc({ port, network: settings.values.network, isOwn: link => hosts.includes(new URL(link).host) })
})
/** For the Director, which talks to OBS itself. */
ipcMain.handle('obs:login', async event => {
  if (!fromPage(event)) return
  try { return await obsLogin() } catch (error) { return error.message }
})
ipcMain.on('open-settings', event => { if (fromPage(event)) settingsWin.open() })
ipcMain.handle('settings:get', settingsWin.only(() => ({ ...settings.values, addresses: addresses(), version: app.getVersion(), update: updates.label })))
ipcMain.handle('settings:update', settingsWin.only(() => updates.click()))
ipcMain.handle('settings:copy', settingsWin.only(text => clipboard.writeText(String(text))))
ipcMain.handle('settings:folder', settingsWin.only(() => shell.openPath(server.data)))
ipcMain.handle('settings:station', settingsWin.only(async () => {
  const { response } = await dialog.showMessageBox(settingsWin.win, { type: 'question', message: 'Use this PC as a station?',
    detail: 'The overlay, the admin and the Director then run on another PC. The data here stays, and you can change back.', buttons: ['Use as station', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true })
  if (response !== 0 || !await mayStop('Stop the overlay')) return
  await server.stop()
  choose('station')
}))
ipcMain.handle('pc:get', pcWin.only(pcState))
ipcMain.handle('pc:choose', pcWin.only(mode => { if (['main', 'station'].includes(mode) && mode !== settings.values.mode) choose(mode) }))
ipcMain.handle('pc:find', pcWin.only(() => searchMainPcs()))
ipcMain.handle('pc:pair', pcWin.only(async (address, code) => {
  try {
    settings.change({ station: await station.pair(String(address), String(code)) })
    station.start(settings.values.station)
    tellPc()
    return ''
  } catch (error) { return error.message }
}))
ipcMain.handle('pc:unpair', pcWin.only(() => {
  station.stop()
  settings.change({ station: undefined })
  tellPc()
}))
ipcMain.handle('pc:copy', pcWin.only(what => {
  const { server, id } = settings.values.station ?? {}
  if (server) clipboard.writeText(server + (what === 'dock' ? '/director/dock/station/' : '/overlay/station/') + id)
}))
ipcMain.handle('pc:obs', pcWin.only(() => {
  const { server, id } = settings.values.station ?? {}
  return server && addToObs(server + '/overlay/station/' + id, pcWin.win)
}))
ipcMain.handle('pc:cs2', pcWin.only(() => launch(settings.values.station?.port ?? 2020)))
ipcMain.handle('pc:update', pcWin.only(() => updates.click()))
ipcMain.handle('settings:save', settingsWin.only(async ({ port, network }) => {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return 'Use a port from 1024 to 65535.'
  if (port === settings.values.port && network === settings.values.network && server.wanted) return ''
  if (!await mayStop('Restart the server')) return 'Nothing was changed.'
  starting++
  try {
    if (port !== settings.values.port) await pages.takeStorage()
    // The running server is found by the old settings, so it is stopped first.
    await server.stop()
    settings.change({ port, network: !!network })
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
    serveClient(path.join(runtime, 'client/dist'))
    if (!load()) return app.exit()
    repeatTime().then(time => { pages.repeat = time })
    tray = new Tray(icon.resize({ width: 32, height: 32 }))
    tray.setToolTip('Pivotal Overlay')
    tray.on('click', () => front())
    menus()
    updates.start()
    return settings.values.mode ? begin() : pcWin.open()
  })
}

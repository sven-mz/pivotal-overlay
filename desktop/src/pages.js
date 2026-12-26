import { BrowserWindow, dialog, globalShortcut, shell } from 'electron'
import path from 'node:path'

const here = import.meta.dirname
const start = { admin: '/admin/dashboard', director: '/director/console' }
const outside = url => { if (/^https?:/i.test(url)) shell.openExternal(url) }

/** The windows with pages of the server: the admin and the Director. */
export class Pages {
  windows = {}
  /** Whether somebody was told that closing a window does not stop the overlay. */
  hinted = false

  /** @param {{settings:import('./settings-file.js').Settings, icon:Electron.NativeImage, isQuitting:()=>boolean, onHidden:()=>void}} options
      `onHidden` is called once, when the last window is closed for the first time. */
  constructor(options) {
    Object.assign(this, options)
  }

  get all() { return Object.values(this.windows).filter(Boolean) }

  /** The page a window shows, if it is one of this server. */
  pathOf(win) {
    const url = win.webContents.getURL()
    return this.settings.owns(url) ? new URL(url).pathname : undefined
  }

  /** Light or dark, as chosen in the menu of the admin. */
  async theme() {
    const win = this.all.find(w => this.pathOf(w))
    try { return await win?.webContents.executeJavaScript("localStorage.getItem('pivotal-theme')") } catch { /* The page is just loading. */ }
  }

  /** Pages of the overlay may open each other. Everything else belongs in the browser. */
  guard(contents) {
    contents.setWindowOpenHandler(({ url }) => {
      if (this.settings.owns(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: this.icon } }
      outside(url)
      return { action: 'deny' }
    })
    contents.on('will-navigate', event => { if (!this.settings.owns(event.url)) { event.preventDefault(); outside(event.url) } })
    // Without this, a form with unsaved changes would keep its window open without a word.
    contents.on('will-prevent-unload', event => {
      const leave = dialog.showMessageBoxSync({ type: 'question', message: 'Leave without saving?', detail: 'Changes on this page are not saved.',
        buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1, noLink: true })
      if (leave === 0) event.preventDefault()
    })
  }

  openAdmin(page) { this.show('admin', page) }
  openDirector(page = start.director) { this.show('director', page) }

  /** Closing a window only hides it: the overlay stays on, and the Director goes on switching OBS. */
  show(name, page) {
    let win = this.windows[name]
    if (!win) {
      win = this.windows[name] = new BrowserWindow({ width: 1440, height: 900, minWidth: 900, minHeight: 600, icon: this.icon, autoHideMenuBar: true, backgroundColor: '#101114',
        webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, backgroundThrottling: name !== 'director' } })
      win.on('close', event => {
        if (this.isQuitting()) return
        event.preventDefault()
        win.hide()
        if (this.hinted || this.all.some(w => w.isVisible())) return
        this.hinted = true
        this.onHidden()
      })
      win.on('closed', () => { this.windows[name] = undefined; if (name === 'director') globalShortcut.unregisterAll() })
      // A page that goes away cannot give its keys back.
      if (name === 'director') win.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => { if (isMainFrame && !isSameDocument) globalShortcut.unregisterAll() })
      page ??= start[name]
    }
    const now = this.pathOf(win)
    // The plain Director link means the match that is open there already.
    if (page && page !== now && !(page === start.director && now?.startsWith(page))) win.loadURL(this.settings.origin + page)
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }

  /** Shows the same pages again, after the server started. The address may be a new one, and the pages need the key again. */
  reload() {
    for (const win of this.all) {
      const url = win.webContents.getURL()
      win.loadURL(this.settings.origin + (URL.canParse(url) ? new URL(url).pathname : ''))
    }
  }

  /** The storage of the pages belongs to their port. Without this, a new one would lose the OBS login, the scenes and the shortcuts. */
  async takeStorage() {
    const from = this.all.find(win => this.pathOf(win))
    // After a start that failed, no page is open, and what was taken before still waits.
    const saved = from && await from.webContents.executeJavaScript('({ ...localStorage })').catch(() => undefined)
    if (saved) this.moving = { saved }
    if (this.moving) this.moving.to = new Set(this.all.map(win => win.webContents))
  }
  /** What a page saved at the old port. Each page gets it once. */
  storageFor(contents) {
    const { moving } = this
    if (!moving?.to.delete(contents)) return
    if (!moving.to.size) this.moving = undefined
    return moving.saved
  }

  /** Keys that reach the Director while another program is in front. Returns the actions whose key was not free. */
  bindKeys(contents, keys) {
    const director = this.windows.director?.webContents
    if (contents !== director || !Array.isArray(keys)) return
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
  }
}

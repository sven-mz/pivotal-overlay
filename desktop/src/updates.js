import { app, dialog, Notification } from 'electron'
import { existsSync } from 'node:fs'
import updater from 'electron-updater'

const { autoUpdater } = updater
const HOURS = 4 * 3600e3

/** Looks for published releases on GitHub. A new version is loaded in the background, but only a click installs it. */
export class Updates {
  /** @param {{onAir:()=>Promise<{name?:string, unknown?:boolean}|undefined>, stop:()=>Promise<void>, resume:()=>void, onChange:()=>void}} options */
  constructor(options) {
    Object.assign(this, options)
    /** The version that is ready to be installed. */
    this.ready = undefined
    this.installing = false
    // Other builds have no installer that could replace them.
    this.supported = app.isPackaged && process.platform === 'win32'
  }

  start() {
    if (!this.supported) return
    // Closing the app between two matches must not start an installer.
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.on('update-downloaded', ({ version }) => {
      if (this.ready === version) return
      this.ready = version
      this.onChange()
      this.tell()
    })
    autoUpdater.on('error', error => {
      console.error('Update:', error.message)
      // After the updater has asked the app to quit, or that would still end it.
      setImmediate(() => this.failed(error))
    })
    // The updater quits the app without waiting for its installer, and does not always report one that cannot start.
    const spawnLog = autoUpdater.spawnLog
    autoUpdater.spawnLog = async (...args) => {
      try {
        const result = await spawnLog.apply(autoUpdater, args)
        this.launched = true
        if (this.held) app.quit()
        return result
      } catch (error) {
        if (error.code === 'ENOENT') setImmediate(() => this.failed(error))
        throw error
      }
    }
    const look = this.look = () => { autoUpdater.checkForUpdates().catch(() => { /* Offline. The next look may work. */ }) }
    look()
    setInterval(look, HOURS)
  }

  /** Whether the app must stay, because the installer does not run yet. */
  holds() { return this.held = this.installing && !this.launched }

  /** Brings the overlay back when the installer did not start. */
  failed(error) {
    if (!this.installing || this.launched) return
    clearTimeout(this.limit)
    this.installing = this.held = false
    autoUpdater.quitAndInstallCalled = false
    this.resume()
    dialog.showMessageBox({ type: 'error', message: 'The update could not be installed.', detail: error.message, buttons: ['OK'], noLink: true })
  }

  /** Nothing may pop up during a match, so the message waits. The settings and the menu show the update meanwhile. */
  async tell() {
    const version = this.ready
    if (await this.onAir()) return setTimeout(() => { if (this.ready === version) this.tell() }, 60000)
    if (!Notification.isSupported()) return
    this.note = new Notification({ title: 'Update ready', body: `Version ${version} can be installed. Click here, or open Settings later.`, silent: true })
    this.note.on('click', () => this.install())
    this.note.show()
  }

  get label() { return this.ready ? `Restart to update to ${this.ready}` : 'Check for updates' }

  /** What the menu entry does. */
  async click() {
    if (this.ready) return this.install()
    const say = (message, detail) => dialog.showMessageBox({ type: 'info', message, detail, buttons: ['OK'], noLink: true })
    if (!this.supported) return say('Only the installed Windows app updates itself.')
    try {
      const found = await autoUpdater.checkForUpdates()
      if (!found?.isUpdateAvailable) return await say('You have the latest version.', `Version ${app.getVersion()}`)
      if (!this.ready) await say(`Version ${found.updateInfo.version} is being downloaded.`, 'A message appears when it is ready.')
    } catch (error) { await say('Could not look for updates.', error.message.split('\n')[0]) }
  }

  async install() {
    if (this.installing) return
    const live = await this.onAir()
    if (live?.name) {
      return dialog.showMessageBox({ type: 'info', message: live.name + ' is live.', detail: 'Install the update after it. The overlay is off for a moment meanwhile.', buttons: ['OK'], noLink: true })
    }
    const { response } = await dialog.showMessageBox({ type: 'question', message: `Install version ${this.ready} now?`,
      detail: (live ? 'The server does not answer, so a match may be live. ' : '') + 'The app and the overlay restart, which takes about a minute. Your data stays.',
      buttons: ['Restart and update', 'Later'], defaultId: live ? 1 : 0, cancelId: 1, noLink: true })
    if (response !== 0 || this.installing) return
    // A virus scanner may have removed it. The overlay stays on then.
    if (!existsSync(autoUpdater.installerPath ?? '')) {
      this.ready = undefined
      this.onChange()
      this.look()
      return dialog.showMessageBox({ type: 'error', message: 'The downloaded update is gone.', detail: 'A virus scanner may have removed it. It is being downloaded again.', buttons: ['OK'], noLink: true })
    }
    this.installing = true
    this.launched = this.held = false
    // The server runs from the folder that gets replaced.
    await this.stop()
    this.limit = setTimeout(() => this.failed(Error('The installer did not start.')), 20000)
    autoUpdater.quitAndInstall(true, true)
  }
}

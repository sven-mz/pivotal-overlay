import { app, dialog, Notification } from 'electron'
import updater from 'electron-updater'

const { autoUpdater } = updater
const HOURS = 4 * 3600e3

/** Looks for published releases on GitHub. A new version is loaded in the background, but only a click installs it. */
export class Updates {
  /** @param {{isLive:()=>Promise<boolean>, stop:()=>Promise<void>, resume:()=>void, onChange:()=>void}} options */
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
      if (!this.installing) return
      this.installing = false
      dialog.showErrorBox('The update could not be installed.', error.message)
      this.resume()
    })
    const look = () => { autoUpdater.checkForUpdates().catch(() => { /* Offline. The next look may work. */ }) }
    look()
    setInterval(look, HOURS)
  }

  /** Nothing may pop up during a match, so the message waits. The settings and the menu show the update meanwhile. */
  async tell() {
    const version = this.ready
    if (await this.isLive()) return setTimeout(() => { if (this.ready === version) this.tell() }, 60000)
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
    if (await this.isLive()) {
      return dialog.showMessageBox({ type: 'info', message: 'A match is live.', detail: 'Install the update after it. The overlay is off for a moment meanwhile.', buttons: ['OK'], noLink: true })
    }
    const { response } = await dialog.showMessageBox({ type: 'question', message: `Install version ${this.ready} now?`,
      detail: 'The app and the overlay restart, which takes about a minute. Your data stays.', buttons: ['Restart and update', 'Later'], defaultId: 0, cancelId: 1, noLink: true })
    if (response !== 0 || this.installing) return
    this.installing = true
    // The server runs from the folder that gets replaced.
    await this.stop()
    autoUpdater.quitAndInstall(true, true)
  }
}

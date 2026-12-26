import { BrowserWindow } from 'electron'
import path from 'node:path'

const here = import.meta.dirname

/** A window of the app itself, with a page and a preload script of its own. There is at most one of each. */
export class SmallWindow {
  /** @param {string} page name of the page, such as `settings` for settings.html and settings-preload.cjs
      @param {Electron.BrowserWindowConstructorOptions} options
      @param {() => void} [onClosed] */
  constructor(page, options, onClosed) {
    Object.assign(this, { page, options, onClosed })
  }

  open() {
    if (!this.win) {
      this.win = new BrowserWindow({ autoHideMenuBar: true, backgroundColor: '#101114', ...this.options,
        webPreferences: { preload: path.join(here, this.page + '-preload.cjs'), sandbox: true } })
      this.win.on('closed', () => {
        this.win = undefined
        this.onClosed?.()
      })
      this.win.loadFile(path.join(here, this.page + '.html'))
    }
    this.win.show()
    this.win.focus()
  }

  close() { this.win?.close() }

  send(channel, value) { this.win?.webContents.send(channel, value) }

  /** Makes a handler that only answers this window. */
  only(work) {
    return (event, ...args) => { if (event.sender === this.win?.webContents) return work(...args) }
  }
}

import { BrowserWindow } from 'electron'
import path from 'node:path'
import { appPage } from './app-files.js'

const here = import.meta.dirname

/** A window of the app itself, with a page of the client and a preload script of its own. There is at most one of each. */
export class SmallWindow {
  /** @param {string} page name of the page, such as `settings`, which has settings-preload.cjs
      @param {Electron.BrowserWindowConstructorOptions} options
      @param {{onClosed?:()=>void, query?:()=>Promise<object>}} [more] `query` adds to the address of the page */
  constructor(page, options, { onClosed, query } = {}) {
    Object.assign(this, { page, options, onClosed, query })
  }

  open() {
    if (!this.win) {
      this.win = new BrowserWindow({ minWidth: 420, minHeight: 400, autoHideMenuBar: true, backgroundColor: '#101114', ...this.options,
        webPreferences: { preload: path.join(here, this.page + '-preload.cjs'), sandbox: true } })
      this.win.on('closed', () => {
        this.win = undefined
        this.onClosed?.()
      })
      this.load()
    }
    this.win.show()
    this.win.focus()
  }

  async load() {
    const query = await this.query?.()
    // It may be closed again by now.
    this.win?.loadURL(appPage({ page: this.page, ...query }))
  }

  close() { this.win?.close() }

  send(channel, value) { this.win?.webContents.send(channel, value) }

  /** Makes a handler that only answers this window. */
  only(work) {
    return (event, ...args) => { if (event.sender === this.win?.webContents) return work(...args) }
  }
}

import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { readSettings, writeSettings } from './store.js'

/** What was chosen for this PC, kept in a file. */
export class Settings {
  /** `mode` is main or station, and missing until it was chosen. `network` lets other PCs in, and then every change needs the key.
      `station` is what this PC got when it was paired. */
  values = { port: 3000, network: false, key: randomBytes(24).toString('hex') }

  constructor(folder) {
    this.file = path.join(folder, 'settings.json')
  }

  /** Throws if there is a file that cannot be read. */
  load() {
    const saved = readSettings(this.file)
    // Before there were stations, every app was the main one. Without a file, the first start asks what this PC is for.
    if (saved) this.values = { ...this.values, mode: 'main', ...saved }
  }

  save() {
    writeSettings(this.file, this.values)
  }

  /** The values that were there before stay as they are, because the running server is known by them. */
  change(values) {
    this.values = { ...this.values, ...values }
    this.save()
  }

  /** The address of the server on this PC. */
  get origin() { return `http://127.0.0.1:${this.values.port}` }

  /** Whether a page belongs to the server on this PC. */
  owns(url) {
    try { return new URL(url).origin === this.origin } catch { return false }
  }
}

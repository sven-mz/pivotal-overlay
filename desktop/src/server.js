import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const wait = ms => new Promise(done => setTimeout(done, ms))
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }

/** The overlay server as a process of its own. It outlives a crash of the app, and the next start takes it over. */
export class Server {
  /** @param {{runtime:string, folder:string, version:string, onDown:(error:Error)=>void}} options */
  constructor(options) {
    Object.assign(this, options)
    this.data = path.join(this.folder, 'data')
    this.log = path.join(this.folder, 'server.log')
    this.state = path.join(this.folder, 'server.json')
    /** Restarts after a crash, so a server that keeps crashing is reported. */
    this.crashes = []
    this.wanted = false
  }

  async health(port) {
    try { return await (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) })).json() } catch { return undefined }
  }

  async start(settings) {
    this.settings = settings
    clearInterval(this.watch)
    const old = this.saved()
    // The process ID may belong to another program by now, so only the answer of the server itself counts.
    if (old && alive(old.pid) && (await this.health(old.port))?.instance === old.instance) {
      this.pid = old.pid
      if (old.version !== this.version || old.settings !== JSON.stringify(settings)) await this.stop()
    } else this.pid = undefined
    if (!this.pid) await this.launch(settings)
    this.wanted = true
    this.watch = setInterval(() => { if (this.wanted && !alive(this.pid)) this.revive() }, 1000)
  }

  saved() {
    try { return JSON.parse(readFileSync(this.state, 'utf8')) } catch { return undefined }
  }

  async launch(settings) {
    const { port, network, key } = settings
    mkdirSync(this.data, { recursive: true })
    try { if (statSync(this.log).size > 5e6) renameSync(this.log, this.log + '.old') } catch { /* There is no log yet. */ }
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', DESKTOP_APP: '1' }
    // Settings of a development copy on this PC must not reach the app.
    for (const name of ['OVERLAY_DB', 'HUDS_DIR', 'RECORDINGS_DIR', 'WS_PORT', 'CLIENT_PORT', 'CLIENT_ORIGINS']) delete env[name]
    const instance = randomBytes(16).toString('hex')
    Object.assign(env, { DATA_DIR: this.data, INSTANCE_ID: instance, SERVER_PORT: String(port), ADMIN_KEY: key,
      SERVER_HOST: network ? '0.0.0.0' : '127.0.0.1', REQUIRE_ADMIN_KEY: String(network) })
    const out = openSync(this.log, 'a')
    const child = spawn(process.execPath, [path.join(this.runtime, 'server/dist/index.js')],
      { cwd: this.data, env, detached: true, windowsHide: true, stdio: ['ignore', out, out] })
    closeSync(out)
    let ended = false
    child.on('exit', () => { ended = true })
    child.on('error', () => { ended = true })
    child.unref()
    // The first start fills the database, which can take a while on a slow disk.
    for (const end = Date.now() + 30000; !ended && Date.now() < end; await wait(150)) {
      if ((await this.health(port))?.instance !== instance) continue
      this.pid = child.pid
      writeFileSync(this.state, JSON.stringify({ pid: child.pid, port, instance, version: this.version, settings: JSON.stringify(settings) }), { mode: 0o600 })
      return
    }
    if (!ended) child.kill()
    throw Error(ended ? `The server stopped at the start. Another program may already use port ${port}.` : 'The server does not answer.')
  }

  async revive() {
    this.wanted = false
    this.crashes = [...this.crashes.filter(at => Date.now() - at < 60000), Date.now()]
    try {
      if (this.crashes.length > 5) throw Error('The server keeps stopping.')
      await this.launch(this.settings)
      this.wanted = true
    } catch (error) { this.onDown(error) }
  }

  async stop() {
    this.wanted = false
    clearInterval(this.watch)
    if (this.pid && alive(this.pid)) {
      process.kill(this.pid)
      for (let i = 0; i < 50 && alive(this.pid); i++) await wait(100)
    }
    this.pid = undefined
    rmSync(this.state, { force: true })
  }
}

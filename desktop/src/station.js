import { execFile } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** "192.168.1.20" and the like as the address of a server, or undefined. */
export function serverOf(text) {
  try {
    const url = new URL(/^http:\/\//i.test(text.trim()) ? text.trim() : 'http://' + text.trim())
    if (url.protocol !== 'http:' || !url.hostname || url.username || url.password) return undefined
    return 'http://' + url.hostname + ':' + (url.port || 3000)
  } catch { return undefined }
}

/** What a program prints, empty if it fails. */
export const run = (command, args) => new Promise(done => execFile(command, args, { windowsHide: true, maxBuffer: 1e7 }, (_error, out) => done(out || '')))
export const windows = process.platform === 'win32'

/** The programs that run, by the name of their file, with their process ID. */
export async function programs() {
  const lines = (await run(...windows ? ['tasklist', ['/FO', 'CSV', '/NH']] : ['ps', ['-eo', 'comm=,pid=']])).split('\n')
  return new Map(lines.map(line => windows ? /^"([^"]*)","(\d+)"/.exec(line) : /^(.+?)\s+(\d+)\s*$/.exec(line)).filter(Boolean).map(([, name, pid]) => [name.toLowerCase(), Number(pid)]))
}
/** When a program was started, or undefined if the system does not tell. */
export async function startOf(pid) {
  const out = await run(...windows ? ['powershell', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`]]
    : ['ps', ['-o', 'lstart=', '-p', String(pid)]])
  return Date.parse(out.trim()) || undefined
}

/** This PC as a station: it asks the server on the main PC once a second what belongs here. */
export class Station {
  /** @param {{tools:typeof import('../../server/src/thisPc'), version:string, onChange:()=>void, onPort:()=>void}} options */
  constructor(options) {
    Object.assign(this, options)
    this.state = { online: false }
    this.pc = { cs2: false, obs: false, restart: false, problem: undefined }
  }

  /** Trades a code for the secret of the station. */
  async pair(address, code) {
    const server = serverOf(address)
    if (!server) throw Error('Choose the main PC, or enter its address as the Stations page shows it, such as 192.168.1.20:3000.')
    let answer
    try { answer = await this.post(server, 'pair', { code }) } catch {
      throw Error('The main PC does not answer. Check the address, and that Let other PCs connect is on in the Settings there.')
    }
    const data = await answer.json().catch(() => ({}))
    if (!answer.ok) throw Error(data.error || 'The main PC refused. Check that its app is up to date.')
    return { server, id: data.id, name: data.name, secret: data.secret }
  }

  post(server, what, body) {
    return fetch(server + '/api/station-app/' + what, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(4000) })
  }

  start(link) {
    this.stop()
    this.link = link
    this.state = { online: false, name: link.name }
    // A round that still runs for an old link must not go on.
    const turn = this.turn = Symbol('turn')
    const round = async () => {
      await this.look()
      if (this.turn !== turn) return
      await this.poll(turn)
      if (this.turn === turn) this.timer = setTimeout(round, 1000)
    }
    round()
  }

  stop() {
    clearTimeout(this.timer)
    this.turn = this.link = this.done = undefined
    this.state = { online: false }
  }

  /** Every five seconds is enough for programs that a person starts. */
  async look() {
    if (Date.now() - (this.looked ?? 0) < 5000) return
    this.looked = Date.now()
    const found = await programs()
    const game = found.get('cs2.exe') ?? found.get('cs2')
    this.pc.cs2 = !!game
    if (game !== this.game) {
      this.game = game
      this.started = undefined
      // PowerShell is slow, so this is asked once for every start of CS2, and nothing waits for it.
      if (game) startOf(game).then(at => { if (this.game === game) this.started = at })
    }
    this.pc.obs = found.has('obs64.exe') || found.has('obs')
  }

  async poll(turn) {
    const { server, secret } = this.link, { done } = this
    let reply
    try {
      const answer = await this.post(server, 'poll', { secret, version: this.version, ...this.pc, done })
      if (this.turn !== turn) return
      // The right server may come back, so the station keeps its secret and goes on asking.
      if (answer.status === 401) { this.state = { online: false, unknown: true, name: this.state.name }; return this.onChange() }
      if (!answer.ok) throw Error()
      reply = await answer.json()
    } catch {
      if (this.turn === turn) { this.state = { online: false, name: this.state.name }; this.onChange() }
      return
    }
    if (this.done === done) this.done = undefined
    this.install(server, reply.token)
    if (reply.job && reply.job.id !== this.lastJob) await this.work(reply.job)
    if (this.turn !== turn) return
    this.state = { online: true, name: reply.name, match: reply.match, live: reply.live, age: reply.age }
    this.onChange()
  }

  /** Sets the keys. The next round tells the main PC how it went. */
  async work({ id, port, names }) {
    this.lastJob = id
    const { keyCommands, safeName, sendConsole } = this.tools, { link } = this
    try {
      const keys = Object.entries(names)
      if (!Number.isInteger(port) || port < 1024 || port > 65535 || !keys.every(([key, name]) => /^\d$/.test(key) && safeName(name))) throw Error()
      // Start CS2 on this PC uses the port that the Director asked for last.
      if (link.port !== port) { link.port = port; this.onPort() }
      await sendConsole(port, keyCommands(names))
      this.done = { id }
    } catch { this.done = { id, error: 'CS2 did not answer.' } }
  }

  /** The main PC only sends the token. Everything else in the files comes from this app. */
  install(server, token) {
    if (!this.folder || !existsSync(this.folder)) {
      if (Date.now() - (this.searched ?? 0) < 15000) return
      this.searched = Date.now()
      this.folder = this.tools.findCs2()
    }
    if (!this.folder) { this.pc.problem = 'CS2 was not found on the station PC.'; return }
    if (!/^\w{16,128}$/.test(token)) { this.pc.problem = 'The main PC has another version. Update both apps.'; return }
    const { configName, gsiConfig, hudConfigs } = this.tools, config = path.join(this.folder, configName)
    try {
      for (const [name, text] of Object.entries({ [configName]: gsiConfig(server + '/api/gsi', token), ...hudConfigs })) {
        const file = path.join(this.folder, name)
        if (existsSync(file) && readFileSync(file, 'utf8') === text) continue
        writeFileSync(file, text)
      }
      // CS2 reads its config only at the start. The times also tell that after a restart of this app.
      this.pc.restart = this.pc.cs2 && !!this.started && this.started < statSync(config).mtimeMs
      this.pc.problem = undefined
    } catch { this.pc.problem = 'The CS2 config could not be written on the station PC.' }
  }
}

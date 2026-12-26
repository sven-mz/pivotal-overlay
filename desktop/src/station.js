import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** "192.168.1.20" and the like as the address of a server, or undefined. */
export function serverOf(text) {
  try {
    const url = new URL(/^http:\/\//i.test(text.trim()) ? text.trim() : 'http://' + text.trim())
    if (url.protocol !== 'http:' || !url.hostname || url.username || url.password) return undefined
    return 'http://' + url.hostname + ':' + (url.port || 3000)
  } catch { return undefined }
}

/** The programs that run, by the name of their file. */
function programs() {
  const [command, args] = process.platform === 'win32' ? ['tasklist', ['/FO', 'CSV', '/NH']] : ['ps', ['-eo', 'comm']]
  return new Promise(done => execFile(command, args, { windowsHide: true, maxBuffer: 1e7 }, (_error, out) =>
    done(new Set((out || '').split('\n').map(line => line.trim().replace(/^"([^"]*)".*/, '$1').toLowerCase())))))
}

/** This PC as a station: it asks the server on the main PC once a second what belongs here. */
export class Station {
  /** @param {{tools:typeof import('../../server/src/thisPc'), version:string, onChange:()=>void}} options */
  constructor(options) {
    Object.assign(this, options)
    this.state = { online: false }
    this.pc = { cs2: false, obs: false, restart: false, problem: undefined }
  }

  /** Trades a code for the secret of the station. */
  async pair(address, code) {
    const server = serverOf(address)
    if (!server) throw Error('Enter the address as the Stations page shows it, such as 192.168.1.20:3000.')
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
    this.pc.cs2 = found.has('cs2.exe') || found.has('cs2')
    this.pc.obs = found.has('obs64.exe') || found.has('obs')
    if (!this.pc.cs2) this.pc.restart = false
  }

  async poll(turn) {
    const { server, secret } = this.link, { done } = this
    let reply
    try {
      const answer = await this.post(server, 'poll', { secret, server, version: this.version, ...this.pc, done })
      if (this.turn !== turn) return
      if (answer.status === 401) { this.stop(); this.removed = true; return this.onChange() }
      if (!answer.ok) throw Error()
      reply = await answer.json()
    } catch {
      if (this.turn === turn) { this.state = { ...this.state, online: false }; this.onChange() }
      return
    }
    if (this.done === done) this.done = undefined
    this.install(reply.files)
    if (reply.job && reply.job.id !== this.lastJob) await this.work(reply.job)
    if (this.turn !== turn) return
    this.state = { online: true, name: reply.name, match: reply.match, live: reply.live, age: reply.age }
    this.onChange()
  }

  /** Sets the keys. The next round tells the main PC how it went. */
  async work({ id, port, lines }) {
    this.lastJob = id
    try { await this.tools.sendConsole(port, lines); this.done = { id } } catch { this.done = { id, error: 'CS2 did not answer.' } }
  }

  /** Only the files that Pivotal Overlay has in the CS2 folder, whatever the main PC sends. */
  install(files) {
    if (!this.folder || !existsSync(this.folder)) {
      if (Date.now() - (this.searched ?? 0) < 15000) return
      this.searched = Date.now()
      this.folder = this.tools.findCs2()
    }
    if (!this.folder) { this.pc.problem = 'CS2 was not found on the station PC.'; return }
    try {
      for (const name of [this.tools.configName, ...Object.keys(this.tools.hudConfigs)]) {
        const file = path.join(this.folder, name), text = files?.[name]
        if (typeof text !== 'string' || (existsSync(file) && readFileSync(file, 'utf8') === text)) continue
        writeFileSync(file, text)
        // CS2 reads this one only at its start.
        if (name === this.tools.configName && this.pc.cs2) this.pc.restart = true
      }
      this.pc.problem = undefined
    } catch { this.pc.problem = 'The CS2 config could not be written on the station PC.' }
  }
}

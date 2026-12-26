import { spawn } from 'node:child_process'
import net from 'node:net'
import { programs } from './station.js'

export const isPort = port => Number.isInteger(port) && port >= 1024 && port <= 65535
/** Whether a program on this PC takes connections there. */
export const listens = port => new Promise(done => {
  const socket = net.connect({ host: '127.0.0.1', port, timeout: 1000 })
  const end = open => { socket.destroy(); done(open) }
  socket.on('connect', () => end(true)).on('error', () => end(false)).on('timeout', () => end(false))
})

/** Starts CS2 through Steam with its console port open, which the fixed observer keys need. Says what was done, the errors what to do.
    @param {typeof import('../../server/src/thisPc')} tools */
export async function startCs2(port, tools, runs) {
  runs ??= await programs().then(found => found.has('cs2.exe') || found.has('cs2'))
  if (runs) {
    if (await listens(port)) return `CS2 already runs with console port ${port}.`
    throw Error(`CS2 already runs, but without console port ${port}. Close it, then start it here.`)
  }
  const steam = tools.findSteam()
  if (!steam) throw Error('Steam was not found on this PC.')
  if (!tools.findCs2()) throw Error('CS2 was not found on this PC.')
  await new Promise((good, bad) => {
    // Steam adds these to the launch options that are set for CS2 there.
    const child = spawn(steam, ['-applaunch', '730', '-netconport', String(port)], { detached: true, stdio: 'ignore' })
    child.on('spawn', good).on('error', () => bad(Error('Steam could not be started.')))
    child.unref()
  })
  return `Steam starts CS2 with console port ${port}.`
}

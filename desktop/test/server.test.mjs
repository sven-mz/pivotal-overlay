import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Server } from '../src/server.js'

let folder, server, other, settings
beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'server-'))
  // Stands in for the overlay server, and takes a while to start.
  mkdirSync(path.join(folder, 'server/dist'), { recursive: true })
  writeFileSync(path.join(folder, 'server/dist/index.js'), `setTimeout(() => require('node:http')
    .createServer((_req, res) => res.end(JSON.stringify({ instance: process.env.INSTANCE_ID }))).listen(process.env.SERVER_PORT, '127.0.0.1'), 1000)`)
  const free = net.createServer().listen(0, '127.0.0.1')
  await new Promise(done => free.once('listening', done))
  settings = { port: free.address().port, network: false, key: 'k' }
  await new Promise(done => free.close(done))
  server = make()
})
afterEach(async () => {
  await server.stop()
  other?.kill()
  other = undefined
  rmSync(folder, { recursive: true, force: true, maxRetries: 10 })
})
const make = () => new Server({ runtime: folder, folder, version: '1', onDown: error => { throw error } })
const state = () => path.join(folder, 'server.json')

test('a process that got the ID of a server that is gone holds nothing up', async () => {
  other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
  writeFileSync(state(), JSON.stringify({ pid: other.pid, port: settings.port, instance: 'old', version: '1', settings: JSON.stringify(settings) }))
  const hour = new Date(Date.now() - 3600000)
  utimesSync(state(), hour, hour)
  const began = Date.now()
  await server.start(settings)
  assert.ok(Date.now() - began < 9000, `${Date.now() - began} ms`)
  assert.notEqual(server.pid, other.pid)
  assert.equal(other.exitCode ?? other.signalCode, null)
})
test('a server that asks for another start gets it', async () => {
  const script = path.join(folder, 'server/dist/index.js'), once = path.join(folder, 'once')
  // As after restored data that did not work.
  writeFileSync(script, `const fs = require('node:fs'); if (!fs.existsSync(${JSON.stringify(once)})) { fs.writeFileSync(${JSON.stringify(once)}, ''); process.exit(75) }\n` + readFileSync(script, 'utf8'))
  await server.start(settings)
  assert.equal((await server.health(settings.port)).instance, server.saved().instance)
  writeFileSync(script, 'process.exit(1)')
  await server.stop()
  await assert.rejects(server.start(settings), /stopped at the start/)
})
test('a server that is still starting is taken over', async () => {
  const left = make(), launch = left.launch(settings)
  const { pid } = JSON.parse(readFileSync(state(), 'utf8'))
  await server.start(settings)
  await launch
  assert.equal(server.pid, pid)
})

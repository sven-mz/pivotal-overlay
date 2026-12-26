import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { startCs2 } from '../src/cs2.js'

const tools = { findSteam: () => null, findCs2: () => null }
test('a running CS2 is left alone, and says whether it has the console port', async () => {
  const server = net.createServer().listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  const { port } = server.address()
  assert.match(await startCs2(port, tools, true), /already runs with/)
  await new Promise(done => server.close(done))
  await assert.rejects(startCs2(port, tools, true), /Close it/)
})
test('without Steam or CS2 nothing is started', async () => {
  await assert.rejects(startCs2(2020, tools, false), /Steam was not found/)
  await assert.rejects(startCs2(2020, { ...tools, findSteam: () => '/none' }, false), /CS2 was not found/)
  await assert.rejects(startCs2(2020, { findSteam: () => '/none', findCs2: () => '/cfg' }, false), /could not be started/)
})

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { Settings } from '../src/settings-file.js'

function folder(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'settings-'))
  t.after(() => rmSync(dir, { recursive: true }))
  return dir
}

test('the first start has a key of its own and asks what the PC is for', t => {
  const dir = folder(t), settings = new Settings(dir)
  settings.load()
  assert.equal(settings.values.mode, undefined)
  assert.match(settings.values.key, /^[0-9a-f]{48}$/)
  assert.notEqual(new Settings(dir).values.key, settings.values.key)
})
test('a file from before there were stations is one of a main PC', t => {
  const dir = folder(t)
  writeFileSync(path.join(dir, 'settings.json'), '{"port":3111,"network":true,"key":"k"}')
  const settings = new Settings(dir)
  settings.load()
  assert.deepEqual(settings.values, { port: 3111, network: true, key: 'k', mode: 'main' })
})
test('a change is saved and leaves the values of the running server alone', t => {
  const dir = path.join(folder(t), 'new'), settings = new Settings(dir), running = settings.values
  settings.change({ port: 3222 })
  assert.equal(running.port, 3000)
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'settings.json'), 'utf8')).port, 3222)
})
test('only pages at the address of the server are its own', t => {
  const settings = new Settings(folder(t))
  assert.ok(settings.owns('http://127.0.0.1:3000/admin/dashboard'))
  for (const url of ['http://127.0.0.1:3001/', 'https://127.0.0.1:3000/', 'http://example.com/', 'file:///x', '', undefined]) assert.ok(!settings.owns(url))
})

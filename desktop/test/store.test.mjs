import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readSettings, writeSettings } from '../src/store.js'

const temp = mkdtempSync(path.join(tmpdir(), 'store-')), folder = path.join(temp, 'new'), file = path.join(folder, 'settings.json')
after(() => rmSync(temp, { recursive: true, force: true }))

test('only a missing file is a first start', () => {
  assert.equal(readSettings(file), undefined)
  writeSettings(file, { port: 3000, key: 'a' })
  writeSettings(file, { port: 3001, key: 'a' })
  assert.deepEqual(readSettings(file), { port: 3001, key: 'a' })
  assert.deepEqual(readdirSync(folder), ['settings.json'])
  for (const broken of ['', '{"port":30', '\0\0\0', 'null', '[]']) {
    writeFileSync(file, broken)
    assert.throws(() => readSettings(file))
    assert.equal(readFileSync(file, 'utf8'), broken)
  }
  // Something else that cannot be read.
  assert.throws(() => readSettings(folder))
})

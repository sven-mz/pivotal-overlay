import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firewall, letsIn } from '../src/firewall.js'

const on = ['Domain', 'Private', 'Public'], allow = profile => ({ action: 'Allow', profile }), block = profile => ({ action: 'Block', profile })
test('other PCs get in where the rules of a network allow it', () => {
  assert.equal(letsIn({ on, networks: ['Private'], rules: [] }), false)
  assert.equal(letsIn({ on, networks: ['Private'], rules: [allow('Private')] }), true)
  assert.equal(letsIn({ on, networks: ['Public'], rules: [allow('Private')] }), false)
  assert.equal(letsIn({ on, networks: ['Public', 'Private'], rules: [allow('Domain, Private')] }), true)
  assert.equal(letsIn({ on, networks: ['DomainAuthenticated'], rules: [allow('Any')] }), true)
  // Cancel on the question of Windows leaves rules that block.
  assert.equal(letsIn({ on, networks: ['Private'], rules: [allow('Any'), block('Private')] }), false)
  assert.equal(letsIn({ on: ['Public'], networks: ['Private'], rules: [] }), true)
  assert.equal(letsIn({ on, networks: [], rules: [] }), false)
})
test('Windows tells about its firewall, and other systems nothing', { timeout: 60000 }, async () => {
  assert.equal(typeof await firewall(process.execPath), process.platform === 'win32' ? 'boolean' : 'undefined')
})

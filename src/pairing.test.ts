import assert from 'node:assert/strict'
import test from 'node:test'

import { parsePairingUrl } from './pairing.ts'

const payload = (base: string, code: string) =>
  `localreel://pair?u=${encodeURIComponent(base)}&c=${code}`

test('the console payload names the address and the code', () => {
  assert.deepEqual(parsePairingUrl(payload('http://192.168.1.20:3001', '9V3MLFJD')), {
    baseUrl: 'http://192.168.1.20:3001',
    code: '9V3MLFJD',
  })
})

test('the code keeps its meaning when the scanner adds a dash or lower case', () => {
  assert.deepEqual(parsePairingUrl(payload('http://nas.local:8080', '9v3m-lfjd')), {
    baseUrl: 'http://nas.local:8080',
    code: '9V3MLFJD',
  })
})

test('whitespace around the payload is ignored', () => {
  const url = `  ${payload('https://reel.example', 'ABCD1234')}\n`
  assert.equal(parsePairingUrl(url)?.baseUrl, 'https://reel.example')
})

test('anything that is not a pairing payload is refused', () => {
  assert.equal(parsePairingUrl(''), null)
  assert.equal(parsePairingUrl('hello'), null)
  assert.equal(parsePairingUrl('https://example.com/pair?u=x&c=12345678'), null)
  assert.equal(parsePairingUrl('localreel://settings?u=x&c=12345678'), null)
})

test('a payload without a usable address is refused', () => {
  assert.equal(parsePairingUrl('localreel://pair?u=192.168.1.20%3A3001&c=9V3MLFJD'), null)
  assert.equal(parsePairingUrl('localreel://pair?c=9V3MLFJD'), null)
})

test('a truncated code is not treated as a code', () => {
  assert.equal(parsePairingUrl(payload('http://192.168.1.20:3001', '9V3M')), null)
  assert.equal(parsePairingUrl(payload('http://192.168.1.20:3001', '')), null)
})

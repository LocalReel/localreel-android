import assert from 'node:assert/strict'
import test from 'node:test'

import { normalizeBaseUrl } from './api.ts'

test('a bare host gets http and no trailing slash', () => {
  assert.equal(normalizeBaseUrl('192.168.1.20:3001'), 'http://192.168.1.20:3001')
  assert.equal(normalizeBaseUrl('http://192.168.1.20:3001/'), 'http://192.168.1.20:3001')
})

test('a path is dropped: LocalReel is served from the origin', () => {
  assert.equal(normalizeBaseUrl('https://nas.local:3001/library/'), 'https://nas.local:3001')
})

test('empty or unparseable addresses are rejected', () => {
  assert.throws(() => normalizeBaseUrl(''))
  assert.throws(() => normalizeBaseUrl('http://'))
  assert.throws(() => normalizeBaseUrl(':::'))
})

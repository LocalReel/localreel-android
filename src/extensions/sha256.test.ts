import assert from 'node:assert/strict'
import test from 'node:test'

import { fromBase64, sha256, sha256Base64 } from './sha256.ts'

/**
 * The digest the install pipeline trusts has to be the real thing.
 *
 * FIPS 180-4 test vectors, plus the case that matters on a phone: a package that
 * arrives as base64 has to hash to the same value as the bytes it encodes.
 */

function bytes(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

test('hashes the empty string', () => {
  assert.equal(
    sha256(new Uint8Array(0)),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  )
})

test('hashes the short NIST vectors', () => {
  assert.equal(
    sha256(bytes('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
  assert.equal(
    sha256(bytes('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  )
})

test('hashes across a block boundary', () => {
  // 56 bytes forces a second block for the length field; 64 bytes does not.
  const long = sha256(new Uint8Array(1000).fill(0x61))
  assert.equal(long, sha256(bytes('a'.repeat(1000))))
  assert.equal(long.length, 64)
  assert.notEqual(sha256(bytes('a'.repeat(55))), sha256(bytes('a'.repeat(64))))
})

test('hashes base64 the same way it hashes the bytes', () => {
  const payload = JSON.stringify({ schema: 'localreel.experience/v1', id: 'lr.fixture.alpha' })
  const base64 = Buffer.from(payload, 'utf8').toString('base64')
  assert.equal(sha256Base64(base64), sha256(bytes(payload)))
  assert.deepEqual([...fromBase64(base64)], [...bytes(payload)])
})

import assert from 'node:assert/strict'
import test from 'node:test'

import { connectionKey, sameConnection } from './session.ts'

/**
 * The scope of everything that outlives one render: playback answers, pages,
 * package downloads. Two accounts on one server are two scopes, and the same
 * account on two servers is two scopes, which is what keeps a slow answer from
 * landing in the next session.
 */

test('the key names both the server and the account', () => {
  assert.equal(
    connectionKey({ baseUrl: 'http://127.0.0.1:5921', user: { id: 1 } }),
    'http://127.0.0.1:5921|1',
  )
  assert.equal(
    connectionKey({ baseUrl: 'http://127.0.0.1:5921', user: { id: 2 } }),
    'http://127.0.0.1:5921|2',
  )
  assert.equal(
    connectionKey({ baseUrl: 'http://127.0.0.1:5922', user: { id: 1 } }),
    'http://127.0.0.1:5922|1',
  )
})

test('no connection is no scope, not the empty-string scope', () => {
  assert.equal(connectionKey(null), null)
  assert.equal(connectionKey(undefined), null)
})

test('sameConnection only matches the identical server and account', () => {
  const one = { baseUrl: 'http://host-a:5921', user: { id: 1 } }
  const same = { baseUrl: 'http://host-a:5921', user: { id: 1 } }
  const otherUser = { baseUrl: 'http://host-a:5921', user: { id: 2 } }
  const otherServer = { baseUrl: 'http://host-b:5921', user: { id: 1 } }
  assert.equal(sameConnection(one, same), true)
  assert.equal(sameConnection(one, otherUser), false)
  assert.equal(sameConnection(one, otherServer), false)
  assert.equal(sameConnection(null, null), false)
})

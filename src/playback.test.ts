import assert from 'node:assert/strict'
import test from 'node:test'

import type { Connection } from './api.ts'
import { clearPlaybackCache, peekPlayback, prefetchPlayback } from './playback.ts'

/**
 * The playback answer cache is per server and account.
 *
 * R1 reproduced the defect on the 0.1.5 build: after signing in to a second
 * server, opening media id 3 issued `GET /media/3/stream` without ever asking
 * the new server `POST /media/3/playback`, because the answer for "id 3" from
 * the first server was still in the module cache. `media_id` is a row id, so an
 * answer asked of one library must never be used for another.
 */

function connection(baseUrl: string, id: number): Connection {
  return {
    baseUrl,
    token: 'test-token',
    user: { id, username: 'owner' } as Connection['user'],
  }
}

function readyPlayback(url: string) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ mode: 'ready', url, code: null, message: null, job_id: null }),
  }
}

async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 20))
}

test('a prefetched answer is scoped to its server and account', async () => {
  const original = globalThis.fetch
  globalThis.fetch = (async () => readyPlayback('/api/v1/media/3/stream')) as unknown as typeof fetch
  try {
    const serverOne = connection('http://host-a:5921', 1)
    const serverTwo = connection('http://host-b:5922', 1)
    const sameServerOtherAccount = connection('http://host-a:5921', 2)

    prefetchPlayback(serverOne, 3)
    await settle()

    assert.equal(peekPlayback(serverOne, 3)?.url, '/api/v1/media/3/stream')
    // The two lines below are the regression: before the fix both returned the
    // answer asked of server one.
    assert.equal(peekPlayback(serverTwo, 3), null)
    assert.equal(peekPlayback(sameServerOtherAccount, 3), null)
  } finally {
    globalThis.fetch = original
    clearPlaybackCache()
  }
})

test('compatible and direct are separate answers for the same media', async () => {
  const original = globalThis.fetch
  globalThis.fetch = (async () => readyPlayback('/api/v1/media/4/stream')) as unknown as typeof fetch
  try {
    const one = connection('http://host-a:5921', 1)
    prefetchPlayback(one, 4, false)
    await settle()
    assert.equal(peekPlayback(one, 4, false)?.url, '/api/v1/media/4/stream')
    assert.equal(peekPlayback(one, 4, true), null)
  } finally {
    globalThis.fetch = original
    clearPlaybackCache()
  }
})

test('clearing the cache forgets every scope', async () => {
  const original = globalThis.fetch
  globalThis.fetch = (async () => readyPlayback('/api/v1/media/5/stream')) as unknown as typeof fetch
  try {
    const one = connection('http://host-a:5921', 1)
    prefetchPlayback(one, 5)
    await settle()
    assert.notEqual(peekPlayback(one, 5), null)
    clearPlaybackCache()
    assert.equal(peekPlayback(one, 5), null)
  } finally {
    globalThis.fetch = original
  }
})

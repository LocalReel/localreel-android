import assert from 'node:assert/strict'
import test from 'node:test'

import { fetchHistoryReplay, normalizeBaseUrl, removeHistoryEvents, type Connection } from './api.ts'

const testConnection = { baseUrl: 'http://local.test', token: '', user: {} } as Connection

test('a filtered day replay keeps the search term across pages and preserves repeat visits', async t => {
  const cursors: (string | null)[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const params = new URL(url).searchParams
    assert.equal(params.get('q'), '夏天 & A')
    assert.equal(params.get('direction'), 'asc')
    assert.equal(params.get('from'), '100')
    assert.equal(params.get('to'), '200')
    cursors.push(params.get('cursor'))
    return Response.json({ items: [{ media_id: 6, event_id: `e${cursors.length}` }], more: cursors.length === 1, next_cursor: '110:42' })
  })
  const replay = await fetchHistoryReplay(testConnection, 100, 200, '夏天 & A')
  assert.deepEqual(cursors, [null, '110:42'])
  assert.deepEqual(replay.items.map(item => item.event_id), ['e1', 'e2'])
})

test('history delete respects the server batch limit without dropping selected events', async t => {
  const batches: string[][] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const ids: string[] = JSON.parse(String(init.body)).event_ids
    assert.ok(ids.length <= 200)
    batches.push(ids)
    return Response.json({ removed: ids.length })
  })
  const ids = Array.from({ length: 401 }, (_, i) => `id-${i}`)
  assert.equal((await removeHistoryEvents(testConnection, ids)).removed, 401)
  assert.deepEqual(batches.flat(), ids)
})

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

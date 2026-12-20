import assert from 'node:assert/strict'
import test from 'node:test'

import {
  fetchHistoryReplay,
  pairDevice,
  deviceLogin,
  normalizeBaseUrl,
  preparePlayback,
  removeHistoryEvents,
  type Connection,
} from './api.ts'
import { buildNegotiationBody, probePlaybackCapabilities } from './playbackCapabilities.ts'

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

test('preparePlayback without a negotiation body is the legacy POST request', async t => {
  const calls: { url: string; init: RequestInit }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    return Response.json({ mode: 'ready', url: '/api/v1/media/7/stream' })
  })
  const connection = {
    baseUrl: 'http://local.test',
    token: 'device-token',
    user: { id: 1 },
  } as Connection

  const answer = await preparePlayback(connection, 7)
  assert.equal(answer.mode, 'ready')
  const plain = calls[0]
  assert.ok(plain)
  assert.equal(plain.url, 'http://local.test/api/v1/media/7/playback')
  assert.equal(plain.init.method, 'POST')
  // No body and no Content-Type: exactly the pre-T05 request.
  assert.equal(plain.init.body, undefined)
  const headers = new Headers(plain.init.headers)
  assert.equal(headers.get('content-type'), null)
  assert.equal(headers.has('x-localreel-processing-trial'), false)
  assert.equal(headers.get('authorization'), 'Bearer device-token')
  assert.equal(headers.get('accept'), 'application/json')

  // format/retry keep their old query semantics.
  await preparePlayback(connection, 8, { format: 'hls', retry: true })
  const legacyQuery = calls[1]
  assert.ok(legacyQuery)
  assert.equal(legacyQuery.url, 'http://local.test/api/v1/media/8/playback?format=hls&retry=true')
  assert.equal(legacyQuery.init.body, undefined)
  assert.equal(new Headers(legacyQuery.init.headers).get('content-type'), null)
})

test('preparePlayback posts a negotiation body as JSON with Content-Type and keeps format/retry', async t => {
  const calls: { url: string; init: RequestInit }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    return Response.json({
      mode: 'failed',
      code: 'authorization_required',
      message: 'Authorize trying the original?',
      decision: {
        status: 'needs_authorization',
        action: 'direct',
        target: null,
        legacy_preset: null,
        reasons: ['try_original_requires_authorization'],
        unknowns: ['client_resolution_limit'],
        constraints: [],
        requires_authorization: true,
        requires_new_job: false,
        subtitle: 'none',
        subtitle_stream: null,
      },
    })
  })
  const connection = {
    baseUrl: 'http://local.test',
    token: 'device-token',
    user: { id: 1 },
  } as Connection
  const capabilities = probePlaybackCapabilities()
  assert.ok(capabilities)
  const body = buildNegotiationBody(capabilities, { allow_direct: true }, { bandwidth_bps: 2_500_000 })
  assert.ok(body)

  const answer = await preparePlayback(connection, 9, {
    format: 'hls',
    retry: true,
    negotiation: body,
  })
  assert.equal(answer.mode, 'failed')
  assert.equal(answer.code, 'authorization_required')
  assert.equal(answer.decision?.status, 'needs_authorization')

  const call = calls[0]
  assert.ok(call)
  assert.equal(call.url, 'http://local.test/api/v1/media/9/playback?format=hls&retry=true')
  assert.equal(call.init.method, 'POST')
  const headers = new Headers(call.init.headers)
  assert.equal(headers.get('content-type'), 'application/json')
  assert.equal(headers.get('accept'), 'application/json')
  assert.equal(headers.get('authorization'), 'Bearer device-token')
  const sent = JSON.parse(String(call.init.body)) as Record<string, unknown>
  assert.deepEqual(sent, body)
  assert.equal(sent.version, 1)
  assert.deepEqual(sent.capabilities, capabilities)
  assert.deepEqual(sent.preferences, { allow_direct: true })
  assert.deepEqual(sent.network, { bandwidth_bps: 2_500_000 })
  assert.equal(headers.has('x-localreel-processing-trial'), false)
  await preparePlayback(connection, 9, { negotiation: body })
  assert.equal(new Headers(calls[1]?.init.headers).get('x-localreel-processing-trial'), '1')
})

test('pairing ends after eight seconds even when native fetch ignores abort', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal: AbortSignal | undefined
  const fetch = t.mock.method(globalThis, 'fetch', (_url: string, init: RequestInit) => {
    signal = init.signal!
    return new Promise(() => {})
  })
  const result = pairDevice('local.test', 'sample', 'test')
  t.mock.timers.tick(8000)
  assert.equal(signal?.aborted, true)
  await assert.rejects(result, { code: 'timeout' })
  assert.equal(fetch.mock.callCount(), 1)
})

test('login distinguishes network failures from rejected credentials', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('java.net.ConnectException') })
  await assert.rejects(deviceLogin('local.test', 'name', 'test', 'phone'), { code: 'network' })
  t.mock.restoreAll()
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 'invalid_code' } }, { status: 401 }))
  await assert.rejects(pairDevice('local.test', 'sample', 'phone'), { status: 401, code: 'invalid_code' })
})

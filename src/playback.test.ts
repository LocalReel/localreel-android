import assert from 'node:assert/strict'
import test from 'node:test'

import type { Connection } from './api.ts'
import { t as translate } from './i18n.ts'
import {
  clearPlaybackCache,
  isAuthorizationRequired,
  peekPlayback,
  playbackNegotiationBody,
  prefetchPlayback,
  runPlaybackFlow,
  type PlaybackFlowState,
} from './playback.ts'
import { probePlaybackCapabilities } from './playbackCapabilities.ts'
import type { PlaybackDecision } from './types.ts'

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

// --- T05 (K05) capability negotiation -------------------------------------

async function waitFor(check: () => boolean, what: string): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  throw new Error(`timed out waiting for ${what}`)
}

function parsedBody(init: RequestInit): Record<string, unknown> | undefined {
  return init.body === undefined
    ? undefined
    : (JSON.parse(String(init.body)) as Record<string, unknown>)
}

const needsAuthorizationDecision: PlaybackDecision = {
  status: 'needs_authorization',
  action: 'direct',
  target: null,
  legacy_preset: null,
  reasons: ['try_original_requires_authorization', 'client_resolution_limit_unknown'],
  unknowns: ['client_resolution_limit'],
  constraints: [],
  requires_authorization: true,
  requires_new_job: false,
  subtitle: 'none',
  subtitle_stream: null,
}

const blockedDecision: PlaybackDecision = {
  status: 'blocked',
  action: 'direct',
  target: null,
  legacy_preset: null,
  reasons: ['no_allowed_plan'],
  unknowns: [],
  constraints: [],
  requires_authorization: false,
  requires_new_job: false,
  subtitle: 'none',
  subtitle_stream: null,
}

test('negotiation is off by default: no body is sent and the cache stays on the legacy key', async t => {
  clearPlaybackCache()
  const calls: { body: unknown; contentType: string | null }[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit = {}) => {
    calls.push({ body: init.body, contentType: new Headers(init.headers).get('content-type') })
    return readyPlayback('/api/v1/media/30/stream')
  })
  const one = connection('http://host-a:5921', 1)

  // Default call sites (no options) stay on the legacy wire request.
  prefetchPlayback(one, 30)
  await waitFor(() => peekPlayback(one, 30) !== null, 'legacy prefetch')
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.body, undefined)
  assert.equal(calls[0]?.contentType, null)

  // Omitted and explicitly false are both "off"; the cache hit avoids a request.
  assert.equal(playbackNegotiationBody(), undefined)
  assert.equal(playbackNegotiationBody({ negotiate: false }), undefined)
  prefetchPlayback(one, 30, false, { negotiate: false })
  await settle()
  assert.equal(calls.length, 1)

  // A negotiate-on lookup does not see the legacy answer; a failed probe asks
  // the same wire request, so it maps to the same legacy key.
  assert.equal(peekPlayback(one, 30, false, { negotiate: true }), null)
  assert.equal(
    peekPlayback(one, 30, false, { negotiate: true, probe: () => null })?.url,
    '/api/v1/media/30/stream',
  )
})

test('a throwing or empty probe falls back to the legacy request instead of failing playback', async t => {
  clearPlaybackCache()
  const bodies: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit = {}) => {
    bodies.push(init.body)
    return readyPlayback('/api/v1/media/40/stream')
  })
  const throwing = {
    negotiate: true,
    probe: (): never => {
      throw new Error('probe crashed')
    },
  }
  assert.equal(playbackNegotiationBody(throwing), undefined)
  assert.equal(playbackNegotiationBody({ negotiate: true, probe: () => null }), undefined)

  const one = connection('http://host-a:5921', 1)
  prefetchPlayback(one, 40, false, throwing)
  await waitFor(() => peekPlayback(one, 40) !== null, 'legacy fallback cache')
  assert.deepEqual(bodies, [undefined])
})

test('opt-in negotiation sends the capability body with preferences/network and caches under a negotiation key', async t => {
  clearPlaybackCache()
  const calls: { body: Record<string, unknown> | undefined; contentType: string | null }[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit = {}) => {
    calls.push({
      body: parsedBody(init),
      contentType: new Headers(init.headers).get('content-type'),
    })
    return readyPlayback('/api/v1/media/31/stream')
  })
  const one = connection('http://host-a:5921', 1)
  const otherAccount = connection('http://host-a:5921', 2)
  const caps = probePlaybackCapabilities()
  assert.ok(caps)
  const options = {
    negotiate: true,
    preferences: { allow_direct: true, degrade_acceptance: 'quality_only' as const },
    network: { bandwidth_bps: 2_500_000 },
  }

  prefetchPlayback(one, 31, false, options)
  await waitFor(() => peekPlayback(one, 31, false, options) !== null, 'negotiated prefetch')
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.contentType, 'application/json')
  assert.deepEqual(calls[0]?.body, {
    version: 1,
    capabilities: caps,
    preferences: { allow_direct: true, degrade_acceptance: 'quality_only' },
    network: { bandwidth_bps: 2_500_000 },
  })

  // Same server/account/media/compatible but a different negotiation state:
  // legacy, different capabilities, preferences, network, account or mode
  // must never reuse the negotiated answer.
  assert.equal(peekPlayback(one, 31, false), null)
  assert.equal(peekPlayback(one, 31, false, { negotiate: false }), null)
  assert.equal(
    peekPlayback(one, 31, false, { negotiate: true, probe: () => ({ ...caps, hls: 'unknown' }) }),
    null,
  )
  assert.equal(
    peekPlayback(one, 31, false, { ...options, preferences: { allow_direct: false } }),
    null,
  )
  assert.equal(
    peekPlayback(one, 31, false, { ...options, network: { bandwidth_bps: 1_000_000 } }),
    null,
  )
  assert.equal(peekPlayback(otherAccount, 31, false, options), null)
  assert.equal(peekPlayback(one, 31, true, options), null)

  // A probe-failed request sends no body at all and caches on the legacy key.
  prefetchPlayback(one, 31, false, { ...options, probe: () => null })
  await waitFor(() => peekPlayback(one, 31, false) !== null, 'probe-failed legacy fallback')
  assert.equal(calls.length, 2)
  assert.equal(calls[1]?.body, undefined)
  assert.equal(calls[1]?.contentType, null)
})

test('a default (opt-out) flow sends the legacy request and handles a direct answer as before', async t => {
  clearPlaybackCache()
  const bodies: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit = {}) => {
    bodies.push(init.body)
    return Response.json({ mode: 'direct', url: '/api/v1/media/41/stream' })
  })
  const one = connection('http://host-a:5921', 1)
  const snapshots: PlaybackFlowState[] = []
  const flow = runPlaybackFlow(one, 41, false, undefined, state => snapshots.push(state))
  await waitFor(() => snapshots.at(-1)?.status === 'ready', 'legacy direct')
  assert.deepEqual(bodies, [undefined])
  const last = snapshots.at(-1)
  assert.ok(last)
  assert.equal(last.playback?.mode, 'direct')
  assert.equal(last.playback?.url, '/api/v1/media/41/stream')
  assert.equal(last.needsAuthorization, false)
  assert.equal(last.forId, 41)
  flow.cancel()
})

test('an old server answer without decision keeps the old ready/failed/retry behavior even when a body was sent', async t => {
  clearPlaybackCache()
  let call = 0
  const bodies: (Record<string, unknown> | undefined)[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit = {}) => {
    call += 1
    bodies.push(parsedBody(init))
    if (call === 1) {
      // Old server ignoring the body: no `decision` field at all.
      return Response.json({ mode: 'ready', url: '/api/v1/media/33/stream' })
    }
    if (call === 2) {
      return Response.json({
        mode: 'failed',
        message: 'The server could not prepare this file.',
      })
    }
    return Response.json({ mode: 'ready', url: '/api/v1/media/33/stream' })
  })
  const one = connection('http://host-a:5921', 1)

  const snapshots: PlaybackFlowState[] = []
  const flow = runPlaybackFlow(one, 33, false, { negotiate: true }, state => snapshots.push(state))
  await waitFor(() => snapshots.at(-1)?.status === 'ready', 'old-server ready')
  let last = snapshots.at(-1)
  assert.ok(last)
  assert.equal(last.needsAuthorization, false)
  assert.equal(last.playback?.mode, 'ready')
  assert.equal(last.playback?.decision, undefined)
  assert.equal(last.forId, 33)
  assert.equal(bodies.length, 1)
  assert.deepEqual(bodies[0], { version: 1, capabilities: probePlaybackCapabilities() })
  assert.equal(peekPlayback(one, 33, false, { negotiate: true })?.url, '/api/v1/media/33/stream')
  flow.cancel()

  // Old failure without a decision: old error text, no authorization gate,
  // and the old retry action asks the server again.
  const failures: PlaybackFlowState[] = []
  const second = runPlaybackFlow(one, 34, false, { negotiate: true }, state => failures.push(state))
  await waitFor(() => failures.at(-1)?.status === 'failed', 'old-server failed')
  last = failures.at(-1)
  assert.ok(last)
  assert.equal(last.needsAuthorization, false)
  assert.equal(last.error, 'The server could not prepare this file.')
  assert.equal(last.playback?.mode, 'failed')
  assert.deepEqual(bodies[1], { version: 1, capabilities: probePlaybackCapabilities() })
  second.retry()
  await waitFor(() => failures.at(-1)?.status === 'ready', 'retry after old failure')
  last = failures.at(-1)
  assert.ok(last)
  assert.equal(last.playback?.mode, 'ready')
  assert.equal(last.error, null)
  second.cancel()
})

test('authorization_required exposes needsAuthorization; authorizeOriginal retries with allow_try_original_on_unknown=true and then plays', async t => {
  clearPlaybackCache()
  const bodies: Record<string, unknown>[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit = {}) => {
    const body = parsedBody(init)
    assert.ok(body, 'negotiated requests always carry a body')
    bodies.push(body)
    const preferences = body.preferences as Record<string, unknown> | undefined
    if (preferences?.allow_try_original_on_unknown === true) {
      return Response.json({
        mode: 'direct',
        url: '/api/v1/media/35/stream',
        decision: {
          status: 'executable',
          action: 'direct',
          target: null,
          legacy_preset: null,
          reasons: ['try_original_authorized'],
          unknowns: ['client_resolution_limit'],
          constraints: [],
          requires_authorization: false,
          requires_new_job: false,
          subtitle: 'none',
          subtitle_stream: null,
        },
      })
    }
    return Response.json({
      mode: 'failed',
      code: 'authorization_required',
      message: 'Authorize trying the original?',
      decision: needsAuthorizationDecision,
    })
  })
  const one = connection('http://host-a:5921', 1)
  const options = {
    negotiate: true,
    preferences: { allow_direct: true, allow_remux: false },
  }
  const snapshots: PlaybackFlowState[] = []
  const flow = runPlaybackFlow(one, 35, false, options, state => snapshots.push(state))

  await waitFor(() => snapshots.at(-1)?.needsAuthorization === true, 'authorization gate')
  let last = snapshots.at(-1)
  assert.ok(last)
  assert.equal(last.status, 'failed')
  assert.equal(last.needsAuthorization, true)
  assert.equal(last.error, 'Authorize trying the original?')
  assert.equal(last.playback?.code, 'authorization_required')
  assert.equal(last.playback?.decision?.status, 'needs_authorization')
  assert.equal(last.forId, 35)
  // The first request did not authorize anything, and nothing retried itself.
  assert.equal(bodies.length, 1)
  assert.deepEqual(bodies[0]?.preferences, { allow_direct: true, allow_remux: false })
  await new Promise(resolve => setTimeout(resolve, 40))
  assert.equal(bodies.length, 1)
  assert.equal(snapshots.at(-1)?.needsAuthorization, true)

  // Explicit user action: retry with the original trial allowed, keeping the
  // other preferences.
  flow.authorizeOriginal()
  await waitFor(() => snapshots.at(-1)?.status === 'ready', 'authorized retry')
  last = snapshots.at(-1)
  assert.ok(last)
  assert.equal(last.status, 'ready')
  assert.equal(last.needsAuthorization, false)
  assert.equal(last.error, null)
  assert.equal(last.playback?.mode, 'direct')
  assert.equal(last.playback?.url, '/api/v1/media/35/stream')
  assert.equal(last.playback?.decision?.status, 'executable')
  assert.equal(bodies.length, 2)
  assert.deepEqual(bodies[1]?.preferences, {
    allow_direct: true,
    allow_remux: false,
    allow_try_original_on_unknown: true,
  })
  assert.deepEqual(bodies[1]?.capabilities, bodies[0]?.capabilities)

  // The authorized answer is cached under the authorized body only; the
  // unauthorized key, the legacy key and other media never see it.
  const authorizedOptions = {
    negotiate: true,
    preferences: { allow_direct: true, allow_remux: false, allow_try_original_on_unknown: true },
  }
  assert.equal(peekPlayback(one, 35, false, options), null)
  assert.equal(peekPlayback(one, 35, false), null)
  assert.equal(
    peekPlayback(one, 35, false, authorizedOptions)?.url,
    '/api/v1/media/35/stream',
  )
  flow.cancel()
})

test('other failed responses (blocked / probe_required) keep the old error text and retry, without an authorization action', async t => {
  clearPlaybackCache()
  const attempts = new Map<number, number>()
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const id = Number(/\/media\/(\d+)\/playback/.exec(url)?.[1])
    const count = (attempts.get(id) ?? 0) + 1
    attempts.set(id, count)
    if (count > 1) return Response.json({ mode: 'ready', url: `/api/v1/media/${id}/stream` })
    if (id === 36) {
      return Response.json({
        mode: 'failed',
        code: 'playback_blocked',
        message: 'Blocked by policy',
        decision: blockedDecision,
      })
    }
    return Response.json({
      mode: 'failed',
      code: 'probe_required',
      message: 'The server needs more information before it can prepare this file.',
    })
  })
  const one = connection('http://host-a:5921', 1)
  const cases = [
    [36, 'playback_blocked', 'Blocked by policy'],
    [37, 'probe_required', 'The server needs more information before it can prepare this file.'],
  ] as const

  for (const [mediaId, code, message] of cases) {
    const snapshots: PlaybackFlowState[] = []
    const flow = runPlaybackFlow(one, mediaId, false, { negotiate: true }, state =>
      snapshots.push(state),
    )
    await waitFor(() => snapshots.at(-1)?.status === 'failed', `${code} failure`)
    let last = snapshots.at(-1)
    assert.ok(last)
    assert.equal(last.needsAuthorization, false)
    assert.equal(last.error, message)
    assert.equal(last.playback?.code, code)

    // Old retry path: asks again and can succeed.
    flow.retry()
    await waitFor(() => snapshots.at(-1)?.status === 'ready', `retry after ${code}`)
    last = snapshots.at(-1)
    assert.ok(last)
    assert.equal(last.playback?.mode, 'ready')
    assert.equal(last.error, null)
    assert.equal(last.needsAuthorization, false)
    flow.cancel()
  }
})

test('preparing keeps the old poll loop for negotiated requests and repeats the same body', async t => {
  clearPlaybackCache()
  let call = 0
  const bodies: (Record<string, unknown> | undefined)[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit = {}) => {
    call += 1
    bodies.push(parsedBody(init))
    if (call <= 2) return Response.json({ mode: 'preparing', job_id: `job-${call}` })
    return Response.json({ mode: 'ready', url: '/api/v1/media/38/stream' })
  })
  const one = connection('http://host-a:5921', 1)
  const snapshots: PlaybackFlowState[] = []
  const flow = runPlaybackFlow(one, 38, false, { negotiate: true }, state => snapshots.push(state), {
    pollMs: 1,
    maxPolls: 5,
  })
  await waitFor(() => snapshots.at(-1)?.status === 'ready', 'poll to ready')
  const preparing = snapshots.find(state => state.playback?.mode === 'preparing')
  assert.ok(preparing)
  assert.equal(preparing.status, 'loading')
  assert.equal(preparing.forId, 38)
  const last = snapshots.at(-1)
  assert.ok(last)
  assert.equal(last.playback?.mode, 'ready')
  assert.equal(last.error, null)
  assert.equal(call, 3)
  assert.deepEqual(bodies[0], { version: 1, capabilities: probePlaybackCapabilities() })
  assert.deepEqual(bodies[1], bodies[0])
  assert.deepEqual(bodies[2], bodies[0])
  flow.cancel()
})

test('polling timeout keeps the old timeout error and never becomes an authorization gate', async t => {
  clearPlaybackCache()
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ mode: 'preparing', job_id: 'job-long' }),
  )
  const one = connection('http://host-a:5921', 1)
  const snapshots: PlaybackFlowState[] = []
  const flow = runPlaybackFlow(one, 39, false, { negotiate: true }, state => snapshots.push(state), {
    pollMs: 1,
    maxPolls: 2,
  })
  await waitFor(() => snapshots.at(-1)?.status === 'failed', 'poll timeout')
  const last = snapshots.at(-1)
  assert.ok(last)
  assert.equal(last.error, translate('error.prepareTimeout'))
  assert.equal(last.needsAuthorization, false)
  assert.equal(last.playback?.mode, 'preparing')
  flow.cancel()
})

test('only failed + authorization_required is treated as the authorization gate', () => {
  assert.equal(isAuthorizationRequired({ mode: 'failed', code: 'authorization_required' }), true)
  assert.equal(
    isAuthorizationRequired({
      mode: 'failed',
      code: 'authorization_required',
      message: 'Authorize trying the original?',
      decision: needsAuthorizationDecision,
    }),
    true,
  )
  // A decision alone (server variant without the legacy code) is the same gate.
  assert.equal(
    isAuthorizationRequired({ mode: 'failed', decision: needsAuthorizationDecision }),
    true,
  )
  assert.equal(isAuthorizationRequired({ mode: 'failed', code: 'playback_blocked' }), false)
  assert.equal(
    isAuthorizationRequired({
      mode: 'failed',
      code: 'playback_blocked',
      decision: blockedDecision,
    }),
    false,
  )
  assert.equal(isAuthorizationRequired({ mode: 'failed', message: 'plain failure' }), false)
  assert.equal(isAuthorizationRequired({ mode: 'preparing', job_id: 'job-1' }), false)
  assert.equal(isAuthorizationRequired({ mode: 'ready', url: '/api/v1/media/1/stream' }), false)
})

import { useCallback, useEffect, useRef, useState } from 'react'

import { preparePlayback, type Connection } from './api.ts'
import { t } from './i18n.ts'
import { buildNegotiationBody, probePlaybackCapabilities } from './playbackCapabilities.ts'
import { connectionKey } from './session.ts'
import type {
  ClientPlaybackCapabilities,
  Playback,
  PlaybackNegotiationRequest,
  PlaybackNetworkConditions,
  PlaybackRequestPreferences,
} from './types.ts'

export type PlaybackStatus = 'loading' | 'ready' | 'failed'

/**
 * T05 (K05) capability negotiation options. `negotiate` is an explicit
 * per-device opt-in and defaults to false: unless a device turns it on, every
 * request is the legacy POST with no body. It is never enabled automatically
 * and a failed probe silently falls back to the legacy request as well.
 */
export interface PlaybackNegotiationOptions {
  /** Explicit per-device opt-in. Default false; never enabled automatically. */
  negotiate?: boolean
  /** Optional preferences forwarded with the negotiated request. */
  preferences?: PlaybackRequestPreferences
  /** Optional measured network conditions; omitted/unknown stays unknown. */
  network?: PlaybackNetworkConditions
  /** Injectable probe; defaults to the pinned Android/expo-video probe. */
  probe?: () => ClientPlaybackCapabilities | null
}

export interface PlaybackState {
  status: PlaybackStatus
  playback: Playback | null
  /** Which media the answer in `playback` belongs to; null while loading. A
   *  player must never be handed an answer for a different media than the one
   *  its title and save target describe. */
  forId: number | null
  error: string | null
  /**
   * True when the server answered `failed` + `authorization_required`: the
   * original may be tried only after the user explicitly allows it. The user
   * action is `authorizeOriginal()`, which retries with
   * `preferences.allow_try_original_on_unknown=true`. Nothing is retried
   * automatically.
   */
  needsAuthorization: boolean
  retry: () => void
  /** Explicit user action: retry this media with allow_try_original_on_unknown=true. */
  authorizeOriginal: () => void
}

const POLL_MS = 1500
const MAX_POLLS = 80

// One answered `prepare` per file, kept for the session. The feed asks for the
// next clip while the current one plays, so that by the time the swipe settles
// the answer is already here and the card has nothing to wait for. A `preparing`
// answer is deliberately not kept: it is not an answer, it is a job.
const resolved = new Map<string, Playback>()

/**
 * Build the negotiation body that would be sent for these options, or
 * `undefined` when the legacy request must be sent instead.
 *
 * A body is produced only when `negotiate === true`, the probe returns a
 * capability declaration, and the request is built. `authorized` is the
 * explicit user authorization for trying the original: it forces
 * `allow_try_original_on_unknown` to true while keeping the other preferences.
 * A probe that throws is treated as unavailable — it must never block playback.
 */
export function playbackNegotiationBody(
  options: PlaybackNegotiationOptions = {},
  authorized = false,
): PlaybackNegotiationRequest | undefined {
  if (options.negotiate !== true) return undefined
  let capabilities: ClientPlaybackCapabilities | null = null
  try {
    capabilities = options.probe ? options.probe() : probePlaybackCapabilities()
  } catch {
    capabilities = null
  }
  if (!capabilities) return undefined
  const preferences: PlaybackRequestPreferences = { ...(options.preferences ?? {}) }
  if (authorized) preferences.allow_try_original_on_unknown = true
  return buildNegotiationBody(capabilities, preferences, options.network)
}

/**
 * The cache key includes the connection and the negotiation identity.
 *
 * `media_id` is a server-local row id: id 3 on one server is a different file
 * from id 3 on another, and the same account on another server is another
 * answer. Keying by media alone let a signed-in phone reuse an answer that was
 * asked of the previous server, skipping that server's own preparation.
 *
 * The negotiation suffix is the exact request body (capabilities plus any
 * declared preferences/network), or `legacy` when no body is sent. An answer
 * asked with capabilities can differ from one asked without them (and so can
 * answers for different declared capabilities, preferences, or an authorized
 * try-original), so none of them may share a cache entry. A failed probe sends
 * no body and therefore uses the same `legacy` key as negotiation off.
 */
function cacheKeyFor(
  connection: Connection,
  mediaId: number,
  compatible: boolean,
  body: PlaybackNegotiationRequest | undefined,
): string {
  const mode = compatible ? 'hls' : 'direct'
  const negotiation = body ? `negotiate:${JSON.stringify(body)}` : 'legacy'
  return `${connectionKey(connection)}|${mediaId}|${mode}|${negotiation}`
}

function cacheKey(
  connection: Connection,
  mediaId: number,
  compatible: boolean,
  options: PlaybackNegotiationOptions = {},
): string {
  return cacheKeyFor(connection, mediaId, compatible, playbackNegotiationBody(options))
}

/**
 * Stable identity of the request these options would send (the cache-key
 * negotiation suffix). Used as the hook effect dependency so an inline options
 * object does not restart a request while a real change to the negotiation
 * switch, probe result, preferences or network does.
 */
export function playbackRequestIdentity(options: PlaybackNegotiationOptions = {}): string {
  const body = playbackNegotiationBody(options)
  return body ? JSON.stringify(body) : 'legacy'
}

/** The answer already in hand for this file, if any. */
export function peekPlayback(
  connection: Connection | null,
  mediaId: number,
  compatible = false,
  options: PlaybackNegotiationOptions = {},
): Playback | null {
  if (!connection) return null
  return resolved.get(cacheKey(connection, mediaId, compatible, options)) ?? null
}

/** Forget every cached answer; called when the app signs out. */
export function clearPlaybackCache(): void {
  resolved.clear()
}

/**
 * True when a response is the T05 authorization gate: `failed` with
 * `code: "authorization_required"` (a `decision` saying needs_authorization /
 * requires_authorization is accepted as the same gate). This is the only
 * failure the client turns into a user action; every other failed/blocked
 * response keeps the old error text and retry.
 */
export function isAuthorizationRequired(playback: Playback): boolean {
  if (playback.mode !== 'failed') return false
  if (playback.code === 'authorization_required') return true
  return (
    playback.decision?.status === 'needs_authorization' ||
    playback.decision?.requires_authorization === true
  )
}

/**
 * Ask the server about a clip that is not on screen yet.
 *
 * Called one item ahead of the active one. It never throws: if the answer never
 * comes, the card's own request will ask again when it mounts. When
 * negotiation is enabled and the probe succeeds the same capability body is
 * sent, and the answer is cached under the matching negotiation key.
 */
export function prefetchPlayback(
  connection: Connection | null,
  mediaId: number,
  compatible = false,
  options: PlaybackNegotiationOptions = {},
): void {
  if (!connection) return
  const body = playbackNegotiationBody(options)
  const key = cacheKeyFor(connection, mediaId, compatible, body)
  if (resolved.has(key)) return
  void preparePlayback(connection, mediaId, {
    format: compatible ? 'hls' : undefined,
    ...(body ? { negotiation: body } : {}),
  })
    .then(playback => {
      if (playback.mode === 'ready' && playback.url) {
        resolved.set(key, playback)
      }
    })
    .catch(() => {})
}

export interface PlaybackAttempt {
  playback: Playback
  /** The negotiation body actually sent, or undefined for the legacy request. */
  body: PlaybackNegotiationRequest | undefined
  needsAuthorization: boolean
}

/**
 * One prepare round: send the negotiated body when enabled and the probe
 * succeeds, otherwise the legacy request. Returns the response together with
 * the body that was actually sent. Polling is the caller's job (see
 * `runPlaybackFlow`).
 */
export async function preparePlaybackAttempt(
  connection: Connection,
  mediaId: number,
  compatible: boolean,
  options: PlaybackNegotiationOptions = {},
  authorized = false,
): Promise<PlaybackAttempt> {
  const body = playbackNegotiationBody(options, authorized)
  const playback = await preparePlayback(connection, mediaId, {
    format: compatible ? 'hls' : undefined,
    ...(body ? { negotiation: body } : {}),
  })
  return { playback, body, needsAuthorization: isAuthorizationRequired(playback) }
}

/** Visible state of one playback preparation; the hook returns this plus actions. */
export interface PlaybackFlowState {
  status: PlaybackStatus
  playback: Playback | null
  forId: number | null
  error: string | null
  needsAuthorization: boolean
}

export interface PlaybackFlow {
  /** Retry after a failure; keeps an explicit authorization already granted for this media. */
  retry: () => void
  /** Explicit user action: retry this media with allow_try_original_on_unknown=true. */
  authorizeOriginal: () => void
  cancel: () => void
}

/** Timer knobs for tests; the app uses the old POLL_MS/MAX_POLLS defaults. */
export interface PlaybackFlowDeps {
  pollMs?: number
  maxPolls?: number
  schedule?: (run: () => void, ms: number) => unknown
  cancelSchedule?: (handle: unknown) => void
}

const LOADING_STATE: PlaybackFlowState = {
  status: 'loading',
  playback: null,
  forId: null,
  error: null,
  needsAuthorization: false,
}

/**
 * Drive one playback preparation to a settled state: POST, keep polling while
 * `preparing`, cache a `ready`/`direct` answer with a URL, and surface
 * `authorization_required` as a user-gated state instead of a dead failure.
 *
 * `usePlayback` binds this to React state; tests drive it directly so the
 * whole opt-in -> authorization -> authorized retry chain is exercised without
 * a renderer. `retry()`/`authorizeOriginal()` restart the request in place;
 * `authorizeOriginal()` is the only place `authorized` becomes true, and it is
 * cleared only by cancelling the flow (media/connection/options change or
 * unmount), so it can never carry over to another media or another connection.
 */
export function runPlaybackFlow(
  connection: Connection,
  mediaId: number,
  compatible = false,
  options: PlaybackNegotiationOptions = {},
  onState: (state: PlaybackFlowState) => void,
  deps: PlaybackFlowDeps = {},
): PlaybackFlow {
  const pollMs = deps.pollMs ?? POLL_MS
  const maxPolls = deps.maxPolls ?? MAX_POLLS
  const schedule = deps.schedule ?? ((run: () => void, ms: number) => setTimeout(run, ms))
  const cancelSchedule =
    deps.cancelSchedule ??
    ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  let generation = 0
  let timer: unknown
  let wake: (() => void) | null = null
  let authorized = false
  let cancelled = false
  let view: PlaybackFlowState = { ...LOADING_STATE }

  const emit = (patch: Partial<PlaybackFlowState>) => {
    view = { ...view, ...patch }
    onState(view)
  }

  const stopTimer = () => {
    if (timer !== undefined) {
      cancelSchedule(timer)
      timer = undefined
    }
  }

  const start = (useCache: boolean) => {
    generation += 1
    const current = generation
    stopTimer()
    if (useCache) {
      const cached = peekPlayback(connection, mediaId, compatible, options)
      if (cached) {
        emit({
          status: 'ready',
          playback: cached,
          forId: mediaId,
          error: null,
          needsAuthorization: false,
        })
        return
      }
    }
    view = { ...LOADING_STATE }
    onState(view)
    void (async () => {
      let polls = 0
      for (;;) {
        try {
          const { playback: next, body } = await preparePlaybackAttempt(
            connection,
            mediaId,
            compatible,
            options,
            authorized,
          )
          if (cancelled || current !== generation) return
          if (next.mode === 'failed') {
            if (isAuthorizationRequired(next)) {
              // A gate, not a dead failure: the caller shows the explicit
              // "try the original" action. Nothing is retried automatically.
              emit({
                status: 'failed',
                playback: next,
                forId: mediaId,
                error: next.message ?? t('error.prepare'),
                needsAuthorization: true,
              })
              return
            }
            emit({
              status: 'failed',
              playback: next,
              forId: mediaId,
              error: next.message ?? t('error.prepare'),
              needsAuthorization: false,
            })
            return
          }
          if (next.mode === 'preparing') {
            emit({ playback: next, forId: mediaId })
            polls += 1
            if (polls > maxPolls) {
              emit({
                status: 'failed',
                error: t('error.prepareTimeout'),
                needsAuthorization: false,
              })
              return
            }
            await new Promise<void>(resolve => {
              wake = resolve
              timer = schedule(() => {
                timer = undefined
                wake = null
                resolve()
              }, pollMs)
            })
            if (cancelled || current !== generation) return
            continue
          }
          // `ready`/`direct`: an answer with a URL is kept for the session,
          // under the exact negotiation body that produced it.
          if (next.url) {
            resolved.set(cacheKeyFor(connection, mediaId, compatible, body), next)
          }
          emit({
            status: 'ready',
            playback: next,
            forId: mediaId,
            error: null,
            needsAuthorization: false,
          })
          return
        } catch (cause) {
          if (cancelled || current !== generation) return
          // Same shape as the pre-T05 hook: the failed/queued playback stays
          // visible while the error text says why this request failed.
          emit({
            status: 'failed',
            error: cause instanceof Error ? cause.message : t('error.prepareFailed'),
            needsAuthorization: false,
          })
          return
        }
      }
    })()
  }

  start(true)

  return {
    retry() {
      if (cancelled) return
      start(false)
    },
    authorizeOriginal() {
      if (cancelled) return
      authorized = true
      start(false)
    },
    cancel() {
      cancelled = true
      generation += 1
      stopTimer()
      const pending = wake
      wake = null
      pending?.()
    },
  }
}

function initialPlaybackState(
  connection: Connection | null,
  mediaId: number,
  compatible: boolean,
  options: PlaybackNegotiationOptions,
): PlaybackFlowState {
  const cached = connection ? peekPlayback(connection, mediaId, compatible, options) : null
  return cached
    ? {
        status: 'ready',
        playback: cached,
        forId: mediaId,
        error: null,
        needsAuthorization: false,
      }
    : { ...LOADING_STATE }
}

/**
 * Ask the server how to play one file, and keep asking while a transcode runs.
 *
 * The server answers `preparing` (202) until the cached variant exists, then
 * `ready` with a URL. `failed` is a normal outcome (a missing file, a broken
 * encoder) and is rendered rather than thrown.
 *
 * T05: pass `{ negotiate: true }` (explicit per-device opt-in) to send the
 * capability body; the default stays the legacy request. When the server
 * answers `failed` + `authorization_required`, `needsAuthorization` is exposed
 * and `authorizeOriginal()` retries with
 * `preferences.allow_try_original_on_unknown=true` after the user asks for it.
 */
export function usePlayback(
  connection: Connection | null,
  mediaId: number,
  compatible = false,
  options: PlaybackNegotiationOptions = {},
): PlaybackState {
  const [state, setState] = useState<PlaybackFlowState>(() =>
    initialPlaybackState(connection, mediaId, compatible, options),
  )
  const flowRef = useRef<PlaybackFlow | null>(null)
  const identity = playbackRequestIdentity(options)

  useEffect(() => {
    if (!connection) return
    const flow = runPlaybackFlow(connection, mediaId, compatible, options, setState)
    flowRef.current = flow
    return () => {
      flow.cancel()
      if (flowRef.current === flow) flowRef.current = null
    }
    // `identity` captures every request-affecting input of `options` (the
    // switch, probe result, preferences, network) as a value, so an inline
    // options object does not restart the request while a real change does.
    // The flow holds the authorization for this mount/media and resets when
    // this effect restarts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compatible, connection, identity, mediaId])

  const retry = useCallback(() => {
    flowRef.current?.retry()
  }, [])
  const authorizeOriginal = useCallback(() => {
    flowRef.current?.authorizeOriginal()
  }, [])

  return { ...state, retry, authorizeOriginal }
}

/** Absolute media URL for the player, with the device token in its headers. */
export function playbackUri(connection: Connection, playback: Playback | null): string | null {
  if (!playback?.url) return null
  if (/^https?:\/\//i.test(playback.url)) return playback.url
  return `${connection.baseUrl}${playback.url}`
}

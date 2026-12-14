import { useCallback, useEffect, useState } from 'react'

import { preparePlayback, type Connection } from './api.ts'
import { t } from './i18n.ts'
import { connectionKey } from './session.ts'
import type { Playback } from './types.ts'

export type PlaybackStatus = 'loading' | 'ready' | 'failed'

export interface PlaybackState {
  status: PlaybackStatus
  playback: Playback | null
  /** Which media the answer in `playback` belongs to; null while loading. A
   *  player must never be handed an answer for a different media than the one
   *  its title and save target describe. */
  forId: number | null
  error: string | null
  retry: () => void
}

const POLL_MS = 1500
const MAX_POLLS = 80

// One answered `prepare` per file, kept for the session. The feed asks for the
// next clip while the current one plays, so that by the time the swipe settles
// the answer is already here and the card has nothing to wait for. A `preparing`
// answer is deliberately not kept: it is not an answer, it is a job.
const resolved = new Map<string, Playback>()

/**
 * The cache key includes the connection.
 *
 * `media_id` is a server-local row id: id 3 on one server is a different file
 * from id 3 on another, and the same account on another server is another
 * answer. Keying by media alone let a signed-in phone reuse an answer that was
 * asked of the previous server, skipping that server's own preparation.
 */
function cacheKey(connection: Connection, mediaId: number, compatible: boolean): string {
  return `${connectionKey(connection)}|${mediaId}|${compatible ? 'hls' : 'direct'}`
}

/** The answer already in hand for this file, if any. */
export function peekPlayback(
  connection: Connection | null,
  mediaId: number,
  compatible = false,
): Playback | null {
  if (!connection) return null
  return resolved.get(cacheKey(connection, mediaId, compatible)) ?? null
}

/** Forget every cached answer; called when the app signs out. */
export function clearPlaybackCache(): void {
  resolved.clear()
}

/**
 * Ask the server about a clip that is not on screen yet.
 *
 * Called one item ahead of the active one. It never throws: if the answer never
 * comes, the card's own request will ask again when it mounts.
 */
export function prefetchPlayback(
  connection: Connection | null,
  mediaId: number,
  compatible = false,
): void {
  if (!connection) return
  const key = cacheKey(connection, mediaId, compatible)
  if (resolved.has(key)) return
  void preparePlayback(connection, mediaId, {
    format: compatible ? 'hls' : undefined,
  })
    .then(playback => {
      if (playback.mode === 'ready' && playback.url) resolved.set(key, playback)
    })
    .catch(() => {})
}

/**
 * Ask the server how to play one file, and keep asking while a transcode runs.
 *
 * The server answers `preparing` (202) until the cached variant exists, then
 * `ready` with a URL. `failed` is a normal outcome (a missing file, a broken
 * encoder) and is rendered rather than thrown.
 */
export function usePlayback(
  connection: Connection | null,
  mediaId: number,
  compatible = false,
): PlaybackState {
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<PlaybackStatus>(() =>
    peekPlayback(connection, mediaId, compatible) ? 'ready' : 'loading',
  )
  const [playback, setPlayback] = useState<Playback | null>(() =>
    peekPlayback(connection, mediaId, compatible),
  )
  const [forId, setForId] = useState<number | null>(() =>
    peekPlayback(connection, mediaId, compatible) ? mediaId : null,
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!connection) return
    // A prefetched answer is already on screen; asking again would only make
    // the card flicker back through "preparing". The state initializer only
    // runs on mount, so when `mediaId` changes we must copy the cached answer
    // into state ourselves; otherwise the old media's URL stays on the player
    // while the title already shows the new episode.
    const cached = attempt === 0 ? peekPlayback(connection, mediaId, compatible) : null
    if (cached) {
      setPlayback(cached)
      setForId(mediaId)
      setStatus('ready')
      setError(null)
      return
    }
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let polls = 0
    setStatus('loading')
    setError(null)
    setPlayback(null)
    setForId(null)

    const resolve = async () => {
      try {
        const next = await preparePlayback(connection, mediaId, {
          format: compatible ? 'hls' : undefined,
        })
        if (cancelled) return
        setPlayback(next)
        setForId(mediaId)
        if (next.mode === 'failed') {
          setStatus('failed')
          setError(next.message ?? t('error.prepare'))
          return
        }
        if (next.mode === 'preparing') {
          polls += 1
          if (polls > MAX_POLLS) {
            setStatus('failed')
            setError(t('error.prepareTimeout'))
            return
          }
          timer = setTimeout(() => void resolve(), POLL_MS)
          return
        }
        if (next.url) resolved.set(cacheKey(connection, mediaId, compatible), next)
        setStatus('ready')
      } catch (cause) {
        if (cancelled) return
        setStatus('failed')
        setError(cause instanceof Error ? cause.message : t('error.prepareFailed'))
      }
    }

    void resolve()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [attempt, compatible, connection, mediaId])

  const retry = useCallback(() => setAttempt(value => value + 1), [])
  return { status, playback, forId, error, retry }
}

/** Absolute media URL for the player, with the device token in its headers. */
export function playbackUri(connection: Connection, playback: Playback | null): string | null {
  if (!playback?.url) return null
  if (/^https?:\/\//i.test(playback.url)) return playback.url
  return `${connection.baseUrl}${playback.url}`
}

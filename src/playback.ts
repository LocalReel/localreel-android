import { useCallback, useEffect, useState } from 'react'

import { preparePlayback, type Connection } from './api'
import { t } from './i18n.ts'
import type { Playback } from './types'

export type PlaybackStatus = 'loading' | 'ready' | 'failed'

export interface PlaybackState {
  status: PlaybackStatus
  playback: Playback | null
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

function cacheKey(mediaId: number, compatible: boolean): string {
  return `${mediaId}:${compatible ? 'hls' : 'direct'}`
}

/** The answer already in hand for this file, if any. */
export function peekPlayback(mediaId: number, compatible = false): Playback | null {
  return resolved.get(cacheKey(mediaId, compatible)) ?? null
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
  const key = cacheKey(mediaId, compatible)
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
    peekPlayback(mediaId, compatible) ? 'ready' : 'loading',
  )
  const [playback, setPlayback] = useState<Playback | null>(() =>
    peekPlayback(mediaId, compatible),
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!connection) return
    // A prefetched answer is already on screen; asking again would only make
    // the card flicker back through "preparing".
    if (attempt === 0 && peekPlayback(mediaId, compatible)) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let polls = 0
    setStatus('loading')
    setError(null)
    setPlayback(null)

    const resolve = async () => {
      try {
        const next = await preparePlayback(connection, mediaId, {
          format: compatible ? 'hls' : undefined,
        })
        if (cancelled) return
        setPlayback(next)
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
        if (next.url) resolved.set(cacheKey(mediaId, compatible), next)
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
  return { status, playback, error, retry }
}

/** Absolute media URL for the player, with the device token in its headers. */
export function playbackUri(connection: Connection, playback: Playback | null): string | null {
  if (!playback?.url) return null
  if (/^https?:\/\//i.test(playback.url)) return playback.url
  return `${connection.baseUrl}${playback.url}`
}

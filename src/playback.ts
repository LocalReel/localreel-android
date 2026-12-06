import { useCallback, useEffect, useState } from 'react'

import { preparePlayback, type Connection } from './api'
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
  const [status, setStatus] = useState<PlaybackStatus>('loading')
  const [playback, setPlayback] = useState<Playback | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!connection) return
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
          setError(next.message ?? 'This file could not be prepared.')
          return
        }
        if (next.mode === 'preparing') {
          polls += 1
          if (polls > MAX_POLLS) {
            setStatus('failed')
            setError('The server is taking too long to prepare this file.')
            return
          }
          timer = setTimeout(() => void resolve(), POLL_MS)
          return
        }
        setStatus('ready')
      } catch (cause) {
        if (cancelled) return
        setStatus('failed')
        setError(cause instanceof Error ? cause.message : 'The server could not prepare this file.')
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

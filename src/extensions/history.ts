import { useCallback, useRef } from 'react'
import type { Connection } from '../api'
import type { Media } from '../types'
import { playbackFeatures } from './navigation'
import { useExtensions } from './context'
import { enqueueHistory } from './delivery'

/** The view reports its first rendered frame. Reattaching a surface does not start another visit. */
export function useHistoryRecorder(
  connection: Connection | null,
  media: Pick<Media, 'id' | 'duration' | 'episode'> | null,
  workId: string | null,
  visit = 0,
) {
  const { docs } = useExtensions()
  const { history: enabled } = playbackFeatures(docs)
  const sent = useRef(false)
  const identity = useRef('')
  const key = media && connection ? `${connection.baseUrl}:${connection.user.id}:${media.id}:${visit}` : ''
  if (identity.current !== key) {
    identity.current = key
    sent.current = false
  }
  const onFirstFrame = useCallback((position: number) => {
    if (!connection || !media || identity.current !== key || sent.current) return
    sent.current = true
    if (!enabled) return
    const now = Date.now()
    void enqueueHistory(connection, {
      event_id: `${media.id}-${now.toString(36)}-${Math.random().toString(36).slice(2)}`,
      media_id: media.id, work_id: workId, episode: media.episode ?? null,
      position: Math.max(0, position || 0), duration: media.duration ?? 0,
      watched_at: Math.floor(now / 1000),
    }).catch(() => { sent.current = false })
  }, [connection, media, workId, enabled, key])
  return { historyEnabled: enabled, onFirstFrame }
}

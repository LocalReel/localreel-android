/**
 * The answer a fullscreen player gives back to the feed.
 *
 * Entering fullscreen from the immersive stage opens the Watch screen, which is
 * a different route with its own player. When that screen closes, the feed has to
 * show the episode the person actually ended on, at the position they stopped,
 * rather than the episode it was showing before. A module-level record is enough:
 * it is one hand-off between two screens in the same session, it is consumed
 * once, and it expires so a stale hand-off can never move a later visit.
 */
export interface WatchReturn {
  workId: string
  mediaId: number
  position: number
  at: number
}

const MAX_AGE_MS = 120_000

let pending: WatchReturn | null = null

export function rememberWatchReturn(value: WatchReturn): void {
  pending = value
}

/** Read the hand-off for one work, if it is still fresh and applies to it. */
export function takeWatchReturn(workId: string | null): WatchReturn | null {
  if (!pending || !workId || pending.workId !== workId) return null
  if (Date.now() - pending.at > MAX_AGE_MS) {
    pending = null
    return null
  }
  const value = pending
  pending = null
  return value
}

/** Test seam: forget any pending hand-off. */
export function clearWatchReturn(): void {
  pending = null
}

/**
 * Where a released page lands.
 *
 * The feed uses `pagingEnabled`, so the list snaps to the nearest page once the
 * finger lifts. Rounding the offset is therefore the same answer the native
 * pager gives, without subscribing to viewability on every frame — and the page
 * is known at release and at rest alike.
 */
export function pageIndexAt(offsetY: number, pageHeight: number): number {
  if (!Number.isFinite(offsetY) || !(pageHeight > 0)) return 0
  return Math.max(0, Math.round(offsetY / pageHeight))
}

/**
 * The "continue watching" list: works with unfinished progress, in the order
 * the server returned them. It runs over the whole scoped list, not over one
 * random page, so a work watched yesterday is still found at any position.
 */
export function continueWorks<T extends { position: number; finished: boolean }>(works: T[]): T[] {
  return works.filter(work => work.position > 0 && !work.finished)
}

export type EndPolicy = 'nextEpisode' | 'nextWork' | 'loop' | 'pause'

export interface EndContext {
  hasNextEpisode: boolean
  hasNextWork: boolean
}

/**
 * What one finished playthrough should do. Both players (and the feed) read the
 * same table, so "loop" never turns into "next episode" and a work without a
 * successor always lands on the finished card instead of silently doing nothing.
 */
export function decideOnEnd(policy: EndPolicy, context: EndContext): EndPolicy | 'ended' {
  if (policy === 'loop') return 'loop'
  if (policy === 'nextEpisode') return context.hasNextEpisode ? 'nextEpisode' : 'ended'
  if (policy === 'nextWork') return context.hasNextWork ? 'nextWork' : 'ended'
  return 'ended'
}

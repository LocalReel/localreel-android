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

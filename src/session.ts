/**
 * Which server and account the app is talking to right now.
 *
 * A `Connection` object is replaced whenever the person signs out, pairs again,
 * or switches account. Anything that outlives one render — a prefetched playback
 * answer, a page of results, a package download — has to remember which
 * connection it belongs to, or a slow answer can land in the next session.
 *
 * The key is deliberately `baseUrl + user id`: the same account on the same
 * address is the same scope, a different account or a different server is not.
 * A server that moved to another address is a different scope (conservative:
 * caches are forgotten instead of reused against a stranger).
 */
export interface ConnectionIdentity {
  baseUrl: string
  user: { id: number }
}

export function connectionKey(connection: ConnectionIdentity | null | undefined): string | null {
  if (!connection) return null
  return `${connection.baseUrl}|${connection.user.id}`
}

/** True when both identities are present and equal. */
export function sameConnection(
  a: ConnectionIdentity | null | undefined,
  b: ConnectionIdentity | null | undefined,
): boolean {
  const left = connectionKey(a)
  return left !== null && left === connectionKey(b)
}

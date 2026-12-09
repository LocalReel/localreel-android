/**
 * The pairing payload the console draws into its QR code:
 * `localreel://pair?u=<percent-encoded base>&c=<code>`.
 *
 * Split out of the screen so the parsing — the part that has rules — can be
 * tested without a camera. The console strips the dash from the code before
 * encoding it, while a person types the dash; the server accepts both, so the
 * parser keeps only the characters that carry meaning.
 */
export interface PairingPayload {
  baseUrl: string
  code: string
}

export function parsePairingUrl(raw: string): PairingPayload | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'localreel:') return null

  // `localreel://pair` parses as host "pair"; some scanners render the same
  // payload as `localreel:pair`, where the word lands in the path.
  const action = (url.hostname || url.pathname.replace(/^\/+/, '')).toLowerCase()
  if (action !== 'pair') return null

  const baseUrl = (url.searchParams.get('u') ?? '').trim()
  if (!/^https?:\/\//i.test(baseUrl)) return null

  const code = (url.searchParams.get('c') ?? '')
    .replace(/[^0-9a-z]/gi, '')
    .toUpperCase()
  // The server's codes are eight characters; a shorter one is a truncated read,
  // not a code, and sending it would only produce a "that code is not valid".
  if (code.length < 8) return null

  return { baseUrl, code }
}

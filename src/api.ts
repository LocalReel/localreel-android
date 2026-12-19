import { t } from './i18n.ts'
import type {
  AuthStatus,
  DeviceLoginResponse,
  FeedPage,
  Health,
  Media,
  MediaDetail,
  MediaPage,
  MediaState,
  Playback,
  PlaybackNegotiationRequest,
  SeriesDetail,
  SeriesList,
  StatePatch,
  Track,
  User,
} from './types'

/**
 * The LocalReel server, as the Android app sees it.
 *
 * Every request carries a bearer device token. That is deliberate: a native
 * player issues its own HTTP Range requests and cannot share a browser cookie
 * jar, so the token has to be a header the app can hand to ExoPlayer as well.
 */

export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export interface Connection {
  baseUrl: string
  token: string
  user: User
  /** Added by the app once it has fetched /auth/me or the health endpoint. */
  serverName?: string
}

const REQUEST_TIMEOUT_MS = 20_000

export function normalizeBaseUrl(raw: string): string {
  let value = raw.trim()
  if (!value) throw new Error(t('error.addressRequired'))
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error(t('error.addressInvalid'))
  }
  if (!url.hostname) throw new Error(t('error.addressInvalid'))
  return `${url.protocol}//${url.host}`
}

async function readError(response: Response): Promise<ApiError> {
  let code = `http_${response.status}`
  let message = `The server answered ${response.status}.`
  try {
    const body = (await response.json()) as {
      error?: { code?: string; message?: string }
    }
    if (body.error?.code) code = body.error.code
    if (body.error?.message) message = body.error.message
  } catch {
    // A non-JSON error body keeps the status message.
  }
  return new ApiError(response.status, code, message)
}

async function request<T>(
  connection: Connection,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${connection.token}`)
    headers.set('Accept', 'application/json')
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    const response = await fetch(`${connection.baseUrl}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    })
    if (!response.ok) throw await readError(response)
    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    const message = cause instanceof Error ? cause.message : ''
    // React Native's fetch reports an aborted request as a plain TypeError with
    // "Fetch request has been canceled", not an AbortError, so the timeout has
    // to be recognised by the message as well.
    if (
      (cause instanceof Error && cause.name === 'AbortError') ||
      /cancel+ed|abort/i.test(message)
    ) {
      throw new ApiError(0, 'timeout', t('error.timeout'))
    }
    throw new ApiError(
      0,
      'network',
      message || t('error.serverUnreachable'),
    )
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Trade a pairing code for a device token.
 *
 * This is `deviceLogin` without the password: the code proves the caller can see
 * the console, and stops being true two minutes later. The response is the same
 * shape, so the app stores it exactly the way a password sign-in is stored.
 */
export async function pairDevice(
  baseUrl: string,
  code: string,
  deviceName: string,
): Promise<DeviceLoginResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(`${normalizeBaseUrl(baseUrl)}/api/v1/auth/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: code.trim(), name: deviceName }),
      signal: controller.signal,
    })
    if (!response.ok) throw await readError(response)
    return (await response.json()) as DeviceLoginResponse
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    if (cause instanceof Error && cause.name === 'AbortError') {
      throw new ApiError(0, 'timeout', t('error.timeout'))
    }
    throw new ApiError(0, 'network', cause instanceof Error ? cause.message : String(cause))
  } finally {
    clearTimeout(timer)
  }
}
/** Sign in and receive a long-lived device token. */
export async function deviceLogin(
  baseUrl: string,
  username: string,
  password: string,
  deviceName: string,
): Promise<DeviceLoginResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(`${normalizeBaseUrl(baseUrl)}/api/v1/auth/device`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username, password, name: deviceName }),
      signal: controller.signal,
    })
    if (!response.ok) throw await readError(response)
    return (await response.json()) as DeviceLoginResponse
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    if (cause instanceof Error && cause.name === 'AbortError') {
      throw new ApiError(0, 'timeout', t('error.timeout'))
    }
    throw new ApiError(
      0,
      'network',
      cause instanceof Error ? cause.message : t('error.serverUnreachable'),
    )
  } finally {
    clearTimeout(timer)
  }
}

export function fetchAuthStatus(connection: Connection): Promise<AuthStatus> {
  return request<AuthStatus>(connection, '/api/v1/auth/status')
}

export function fetchMe(connection: Connection): Promise<User> {
  return request<User>(connection, '/api/v1/auth/me')
}

export function fetchHealth(connection: Connection): Promise<Health> {
  return request<Health>(connection, '/api/v1/health')
}

/** One recorded viewing, as the history extension reads it. */
export interface WatchEvent {
  id: number
  event_id: string
  media_id: number
  work_id: string | null
  episode: number | null
  position: number
  duration: number
  watched_at: number
}

export interface HistoryEntry extends WatchEvent {
  title: string | null
  filename: string
  series_title: string | null
  series_id: string | null
  thumbnail_path: string | null
  media_duration: number
  missing: boolean
  available: boolean
}

export interface HistoryPage {
  items: HistoryEntry[]
  next_cursor: string | null
  more: boolean
}

export interface HistoryQuery {
  from?: number
  to?: number
  q?: string
  limit?: number
  cursor?: string
  direction?: 'asc' | 'desc'
}

export function fetchHistory(connection: Connection, query: HistoryQuery = {}): Promise<HistoryPage> {
  const params = new URLSearchParams()
  if (query.from !== undefined) params.set('from', String(query.from))
  if (query.to !== undefined) params.set('to', String(query.to))
  if (query.q) params.set('q', query.q)
  if (query.limit) params.set('limit', String(query.limit))
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.direction) params.set('direction', query.direction)
  const suffix = params.toString()
  return request<HistoryPage>(connection, `/api/v1/history?${suffix}`)
}

export async function fetchHistoryReplay(
  connection: Connection,
  from: number,
  to: number,
  q?: string,
): Promise<{ items: HistoryEntry[] }> {
  // The day replay endpoint on older servers ignores search terms. Freeze the
  // filtered events in chronological order before starting playback instead.
  if (q) {
    const items: HistoryEntry[] = []
    const cursors = new Set<string>()
    let cursor: string | undefined
    for (;;) {
      const page = await fetchHistory(connection, { from, to, q, cursor, direction: 'asc', limit: 100 })
      items.push(...page.items)
      if (items.length > 10_000) throw new Error(t('history.replayFailed'))
      if (!page.more) return { items }
      if (!page.next_cursor || cursors.has(page.next_cursor) || !page.items.length) {
        throw new Error(t('history.replayFailed'))
      }
      cursor = page.next_cursor
      cursors.add(cursor)
    }
  }
  return request<{ items: HistoryEntry[] }>(
    connection,
    `/api/v1/history/replay?from=${from}&to=${to}`,
  )
}

export function recordHistoryEvent(
  connection: Connection,
  event: {
    event_id: string
    media_id: number
    work_id?: string | null
    episode?: number | null
    position?: number
    duration?: number
    watched_at?: number
  },
): Promise<{ event: WatchEvent }> {
  return request<{ event: WatchEvent }>(connection, '/api/v1/history/events', {
    method: 'POST',
    body: JSON.stringify(event),
  })
}

export async function removeHistoryEvents(
  connection: Connection,
  eventIds: string[],
): Promise<{ removed: number }> {
  let removed = 0
  for (let index = 0; index < eventIds.length; index += 200) {
    const result = await request<{ removed: number }>(connection, '/api/v1/history/remove', {
      method: 'POST',
      body: JSON.stringify({ event_ids: eventIds.slice(index, index + 200) }),
    })
    removed += result.removed
  }
  return { removed }
}

export function fetchFeed(connection: Connection, limit = 60, offset = 0): Promise<FeedPage> {
  return request<FeedPage>(connection, `/api/v1/feed?limit=${limit}&offset=${offset}`)
}

export interface MediaQuery {
  sort?: string
  q?: string
  filter?: 'favorites' | 'continue' | 'liked'
  limit?: number
  offset?: number
  /** A folder path from /library/folders; absent means the whole library. */
  folder?: string
}

export function fetchMedia(connection: Connection, query: MediaQuery = {}): Promise<MediaPage> {
  const params = new URLSearchParams()
  if (query.q) params.set('q', query.q)
  if (query.sort) params.set('sort', query.sort)
  if (query.filter) params.set('filter', query.filter)
  if (query.folder !== undefined) params.set('folder', query.folder)
  params.set('limit', String(query.limit ?? 40))
  if (query.offset) params.set('offset', String(query.offset))
  return request<MediaPage>(connection, `/api/v1/media?${params.toString()}`)
}

/** One work: a folder of episodes, or a standalone file. */
export interface Work {
  work_id: string
  media_id: number
  title: string | null
  filename: string
  series_title: string | null
  series_id: string | null
  episode: number | null
  episode_count: number
  thumbnail_path: string | null
  duration: number
  width: number | null
  height: number | null
  position: number
  finished: boolean
}

export interface DiscoveryPage {
  seed: number
  offset: number
  items: Work[]
  next_cursor: number | null
  exhausted: boolean
}

export function fetchDiscovery(
  connection: Connection,
  query: { grouped?: boolean; shuffle?: boolean; seed: number; offset?: number; limit?: number; folder?: string },
): Promise<DiscoveryPage> {
  const params = new URLSearchParams()
  params.set('seed', String(query.seed))
  if (query.grouped !== undefined) params.set('grouped', String(query.grouped))
  if (query.shuffle !== undefined) params.set('shuffle', String(query.shuffle))
  if (query.offset) params.set('offset', String(query.offset))
  if (query.limit) params.set('limit', String(query.limit))
  if (query.folder !== undefined) params.set('folder', query.folder)
  return request<DiscoveryPage>(connection, `/api/v1/works/discovery?${params.toString()}`)
}

export function fetchContinuePage(
  connection: Connection,
  query: { grouped?: boolean; cursor?: string; limit: number; folder?: string },
): Promise<{ items: Work[]; next_cursor: string | null; exhausted: boolean }> {
  const params = new URLSearchParams({ limit: String(query.limit) })
  if (query.grouped !== undefined) params.set('grouped', String(query.grouped))
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.folder !== undefined) params.set('folder', query.folder)
  return request(connection, `/api/v1/works/continue?${params.toString()}`)
}

export function fetchWorks(
  connection: Connection,
  folder?: string,
): Promise<{ items: Work[]; total: number }> {
  const suffix = folder !== undefined ? `?folder=${encodeURIComponent(folder)}` : ''
  return request<{ items: Work[]; total: number }>(connection, `/api/v1/works${suffix}`)
}

export function fetchWorkEpisodes(
  connection: Connection,
  workId: string,
): Promise<{ work_id: string; items: Media[]; count: number }> {
  return request<{ work_id: string; items: Media[]; count: number }>(
    connection,
    `/api/v1/works/${encodeURIComponent(workId)}/episodes`,
  )
}
export interface LibraryFolder {
  path: string
  count: number
  duration: number
}

export interface LibraryFolders {
  folders: LibraryFolder[]
  total: { clips: number; duration: number }
}

export function fetchFolders(connection: Connection): Promise<LibraryFolders> {
  return request<LibraryFolders>(connection, '/api/v1/library/folders')
}

export function fetchSeries(connection: Connection): Promise<SeriesList> {
  return request<SeriesList>(connection, '/api/v1/series')
}

export function fetchSeriesDetail(connection: Connection, id: string): Promise<SeriesDetail> {
  return request<SeriesDetail>(connection, `/api/v1/series/${encodeURIComponent(id)}`)
}

export function fetchMediaDetail(connection: Connection, id: number): Promise<MediaDetail> {
  return request<MediaDetail>(connection, `/api/v1/media/${id}`)
}

export interface PreparePlaybackOptions {
  format?: 'hls'
  retry?: boolean
  /**
   * T05 capability negotiation body. When absent the request is exactly the
   * legacy POST (no body, no Content-Type); when present it is sent as JSON.
   */
  negotiation?: PlaybackNegotiationRequest
}

export function preparePlayback(
  connection: Connection,
  id: number,
  options: PreparePlaybackOptions = {},
): Promise<Playback> {
  const params = new URLSearchParams()
  if (options.format) params.set('format', options.format)
  if (options.retry) params.set('retry', 'true')
  const suffix = params.toString() ? `?${params.toString()}` : ''
  return request<Playback>(connection, `/api/v1/media/${id}/playback${suffix}`, {
    method: 'POST',
    ...(options.negotiation
      ? {
          headers: {
            'Content-Type': 'application/json',
            ...(options.format === 'hls' ? {} : { 'x-localreel-processing-trial': '1' }),
          },
          body: JSON.stringify(options.negotiation),
        }
      : {}),
  })
}

export function fetchTracks(connection: Connection, id: number): Promise<Track[]> {
  return request<Track[]>(connection, `/api/v1/media/${id}/tracks`)
}

export function fetchState(connection: Connection, id: number): Promise<MediaState> {
  return request<MediaState>(connection, `/api/v1/media/${id}/state`)
}

export function saveState(
  connection: Connection,
  id: number,
  patch: StatePatch,
): Promise<MediaState> {
  return request<MediaState>(connection, `/api/v1/media/${id}/state`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
}

/** Revoke this app's own token when the user disconnects. */
export async function revokeThisDevice(connection: Connection): Promise<void> {
  try {
    await request<void>(connection, '/api/v1/auth/device/revoke', { method: 'POST' })
  } catch {
    // Forgetting the connection must work while the server is offline.
  }
}

export function authHeaders(connection: Connection): Record<string, string> {
  return { Authorization: `Bearer ${connection.token}` }
}

/** Join an asset directory and a relative path, escaping each segment. */
export function assetUrl(
  baseUrl: string,
  prefix: string,
  path: string | null | undefined,
): string | null {
  if (!path) return null
  const escaped = path.split('/').map(encodeURIComponent).join('/')
  return `${baseUrl}${prefix}/${escaped}`
}

export function thumbnailUrl(connection: Connection, path: string | null | undefined): string | null {
  return assetUrl(connection.baseUrl, '/thumbnails', path)
}

export function posterUrl(connection: Connection, path: string | null | undefined): string | null {
  return assetUrl(connection.baseUrl, '/posters', path)
}

export function streamUrl(connection: Connection, id: number): string {
  return `${connection.baseUrl}/api/v1/media/${id}/stream`
}

export function episodeLabel(media: Pick<Media, 'series_title' | 'episode' | 'title'>): string {
  if (media.series_title && media.episode != null) {
    return `${media.series_title} · Episode ${media.episode}`
  }
  return media.title ?? media.series_title ?? t('common.untitled')
}

import type { Connection } from '../api.ts'
import { ApiError } from '../api.ts'

/**
 * The server's extension surface, as the phone sees it.
 *
 * The catalog says what exists and what this build can run. The document is
 * fetched separately so a slow link does not carry every page tree to list a
 * name. The artifact is downloaded only when the person installs something.
 */

export interface CatalogEntry {
  id: string
  version: string
  kind: 'experience' | 'bundle'
  digest: string
  bytes: number
  name: { en: string; zh?: string }
  description?: { en: string; zh?: string } | null
  publisher?: string | null
  license?: string | null
  capabilities: string[]
  permissions: string[]
  requires: Array<{ id: string; range: string }>
  conflicts: string[]
  platforms: string[]
  host: { min: string; max: string }
  icon?: string | null
  has_icon?: boolean
  published_at: number
  published_by?: string
  status: 'published' | 'withdrawn'
  /** A bundle names the exact member versions it locks. */
  members?: Array<{ id: string; version: string }>
  incompatible?: string
  artifact_url: string
  document_url: string
}

export interface CatalogResponse {
  server_id: string
  revision: number
  platform: string
  host_api: string
  entries: CatalogEntry[]
  incompatible: CatalogEntry[]
  withdrawn: Array<{ id: string; version: string; at: number | null }>
}

export interface ExtensionEvent {
  revision: number
  kind: 'published' | 'withdrawn' | 'removed'
  id: string
  version: string
  at: number
}

export interface EventsResponse {
  revision: number
  events: ExtensionEvent[]
}

const TIMEOUT_MS = 15_000

async function request<T>(
  connection: Connection,
  path: string,
  init: RequestInit = {},
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  if (init.signal?.aborted) cancel()
  init.signal?.addEventListener('abort', cancel)
  const timer = setTimeout(cancel, timeoutMs)
  try {
    const response = await fetch(`${connection.baseUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${connection.token}`,
        ...(init.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    })
    if (!response.ok) {
      let code = `http_${response.status}`
      let message = `The server answered ${response.status}.`
      try {
        const body = (await response.json()) as { error?: { code?: string; message?: string } }
        if (body.error?.code) code = body.error.code
        if (body.error?.message) message = body.error.message
      } catch {
        // A non-JSON error body keeps the status.
      }
      throw new ApiError(response.status, code, message)
    }
    return (await response.json()) as T
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    if (cause instanceof Error && cause.name === 'AbortError') {
      throw new ApiError(0, 'timeout', 'The server did not answer in time.')
    }
    throw new ApiError(
      0,
      'network',
      cause instanceof Error ? cause.message : 'The server could not be reached.',
    )
  } finally {
    init.signal?.removeEventListener('abort', cancel)
    clearTimeout(timer)
  }
}

export function fetchCatalog(connection: Connection, hostApi: string): Promise<CatalogResponse> {
  return request<CatalogResponse>(
    connection,
    `/api/v1/extensions/catalog?platform=android&host_api=${encodeURIComponent(hostApi)}`,
  )
}

export function fetchDocument(
  connection: Connection,
  entry: Pick<CatalogEntry, 'id' | 'version'>,
): Promise<unknown> {
  return request<unknown>(
    connection,
    `/api/v1/extensions/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.version)}/document`,
  )
}

export function fetchEvents(connection: Connection, since: number, signal?: AbortSignal): Promise<EventsResponse> {
  return request<EventsResponse>(
    connection,
    `/api/v1/extensions/events?since=${Math.max(0, Math.floor(since))}&wait=25`,
    { signal }, 32_000,
  )
}

export interface Artifact {
  bytes: Uint8Array
  digest: string
}

/**
 * Download a package body. The caller verifies it against the digest the
 * catalog published; this function only reports what arrived.
 */
export async function downloadArtifact(
  connection: Connection,
  entry: Pick<CatalogEntry, 'id' | 'version'>,
  onProgress?: (received: number, total: number) => void,
): Promise<Artifact> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60_000)
  try {
    const response = await fetch(
      `${connection.baseUrl}/api/v1/extensions/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.version)}/artifact`,
      {
        headers: { Authorization: `Bearer ${connection.token}` },
        signal: controller.signal,
      },
    )
    if (!response.ok) {
      throw new ApiError(
        response.status,
        `http_${response.status}`,
        `The package could not be downloaded (${response.status}).`,
      )
    }
    const total = Number(response.headers.get('content-length') ?? 0)
    onProgress?.(0, total)
    const buffer = await response.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    onProgress?.(bytes.byteLength, total || bytes.byteLength)
    return {
      bytes,
      digest: (response.headers.get('x-localreel-digest') ?? '').toLowerCase(),
    }
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    if (cause instanceof Error && cause.name === 'AbortError') {
      throw new ApiError(0, 'timeout', 'The download did not finish in time.')
    }
    throw new ApiError(
      0,
      'network',
      cause instanceof Error ? cause.message : 'The package could not be downloaded.',
    )
  } finally {
    clearTimeout(timer)
  }
}

export function isMissingEndpoint(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

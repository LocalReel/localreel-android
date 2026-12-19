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
  /**
   * Present only on entries mapped from a unified `.lrplug` package. Legacy
   * `.lrexp` entries leave these unset, which is what keeps the old install
   * path byte-for-byte the same.
   */
  format?: 'legacy' | 'localreel.package' | string
  /** The one selected declarative component of a unified package. */
  component?: string
  /** Capabilities the selected unified component provides to other packages. */
  provides?: string[]
  /** The preview report the server produced for this device. */
  preview?: PreviewReport
  /**
   * The catalogue entry exists but its preview could not be fetched right now
   * (network/timeout). `incompatible` is set so it is not installable, while
   * safe-boot recovery ignores this transient marker.
   */
  previewUnavailable?: boolean
}

export interface CatalogResponse {
  server_id: string
  revision: number
  platform: string
  host_api: string
  entries: CatalogEntry[]
  incompatible: CatalogEntry[]
  withdrawn: Array<{ id: string; version: string; at: number | null }>
  /** Opt-in only (`include=unified`); absent when the server is older. */
  unified?: UnifiedEntry[]
  unified_withdrawn?: UnifiedWithdrawn[]
}

/** A component as the unified catalog summary describes it. */
export interface UnifiedComponent {
  id: string
  title?: { en: string; zh?: string }
  description?: { en: string; zh?: string }
  runtime?: string
  required?: boolean
  group?: string
  roles?: string[]
  host_api?: { min: string; max: string }
  platforms?: string[]
  arch?: string[]
  permissions?: Array<string | { name: string }>
  /** Required capability names, as published by the server. */
  capabilities?: Array<string | { capability?: string; name?: string }>
  /** Provided capabilities, when the server includes them. */
  provides?: Array<string | { capability?: string; version?: string }>
  requires?: Array<{ capability: string; range?: string; optional?: boolean; source?: string }>
  conflicts?: Array<{ id: string; range?: string }>
}

/** A published unified package, as listed by `GET /extensions/catalog?include=unified`. */
export interface UnifiedEntry {
  id: string
  version: string
  format?: string
  kind?: string
  digest: string
  bytes?: number
  name?: { en: string; zh?: string } | null
  description?: { en: string; zh?: string } | null
  publisher?: string | null
  license?: string | null
  roles?: string[]
  components?: UnifiedComponent[]
  status?: string
  published_at?: number
  published_by?: string
  artifact_url?: string
  preview_url?: string
}

export interface UnifiedWithdrawn {
  id: string
  version: string
  at?: number | null
}

/** One capability entry in a preview environment (`name` is accepted by T15). */
export interface DeviceCapability {
  name?: string
  capability?: string
  version?: string
  provider?: string
}

export interface DeviceInstalledComponent {
  id: string
  active?: boolean
  provides?: DeviceCapability[]
}

/** An installed package as the device reports it for a preview. */
export interface DeviceInstalledPackage {
  id: string
  version?: string
  publisher?: string | null
  legacy?: string | null
  digest?: string
  components?: DeviceInstalledComponent[]
  provides?: DeviceCapability[]
}

/** A permission grant recorded on this device (T15 structured form). */
export interface DeviceGrant {
  subject?: string
  source?: string
  device?: string
  component?: string
  permission: string
  scope_digest?: string
}

/**
 * The pure input to `POST /api/v1/extensions/preview`, mirroring T15
 * `Environment`. It deliberately has no token, server address, account or
 * device identity fields: the server evaluates a package, it does not learn
 * who is asking.
 */
export interface DeviceEnvironment {
  role: string
  platform: string
  arch: string
  host_api: string
  /** Optional identity fields; omitted (server defaults them to `local`). */
  subject?: string
  source?: string
  device?: string
  supported_runtimes: string[]
  host_capabilities: DeviceCapability[]
  paired_services: DeviceCapability[]
  installed: DeviceInstalledPackage[]
  grants: DeviceGrant[]
  preferences: Record<string, unknown>
  permission_decisions: { denied: string[] }
}

export interface PreviewSelectedComponent {
  component: string
  group?: string
  runtime: string
  match?: string
  required?: boolean
}

export interface PreviewDependency {
  capability: string
  range?: string
  required_by: string
  required?: boolean
  source?: string
  status?: string
  provider?: string | null
  provider_source?: string | null
  candidates?: string[]
  hint?: string
  cycle?: string
}

export interface PreviewPermissions {
  added: string[]
  existing: string[]
  removed: string[]
  requires_confirmation: boolean
}

export interface PreviewPackage {
  format?: string
  format_version?: number
  origin?: string
  id: string
  version: string
  publisher?: string | null
  digest?: string
  signature?: string
  legacy?: unknown
}

/** T15's canonical preview report, returned as-is by `/extensions/preview`. */
export interface PreviewReport {
  status: string
  blocked_reasons: string[]
  package?: PreviewPackage
  environment?: { role?: string; platform?: string; arch?: string; host_api?: string }
  selected: PreviewSelectedComponent[]
  skipped?: unknown[]
  rejected?: unknown[]
  groups?: unknown[]
  dependencies?: PreviewDependency[]
  conflicts?: unknown[]
  permissions?: Partial<PreviewPermissions>
  would_activate?: string[]
}

export interface PreviewRequest {
  id: string
  version: string
  environment: DeviceEnvironment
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

/**
 * Opt-in unified catalogue.
 *
 * The extra query parameters are the whole opt-in: an old server ignores them
 * and answers with the legacy catalogue (no `unified` field), so the caller can
 * fall back to the old experience list without a second round trip. The legacy
 * `fetchCatalog` above is untouched for callers that must keep the old shape.
 */
export function fetchUnifiedCatalog(
  connection: Connection,
  hostApi: string,
  arch = 'arm64',
): Promise<CatalogResponse> {
  return request<CatalogResponse>(
    connection,
    `/api/v1/extensions/catalog?include=unified&role=android&platform=android&arch=${encodeURIComponent(arch)}&host_api=${encodeURIComponent(hostApi)}`,
  )
}

/**
 * Ask the server to evaluate a published package against this device's
 * environment. Pure on the server: no install, no grant, no device choice is
 * stored there.
 */
export async function fetchPreview(
  connection: Connection,
  preview: PreviewRequest,
): Promise<PreviewReport> {
  const raw = await request<PreviewReport | { preview?: PreviewReport }>(
    connection,
    '/api/v1/extensions/preview',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preview),
    },
  )
  // The contract returns the report directly; tolerate a `{preview}` envelope
  // as well so a newer server cannot break this client.
  if (raw && typeof raw === 'object' && 'preview' in raw && raw.preview) return raw.preview
  return raw as PreviewReport
}

/** The document of one declarative component inside a published unified package. */
export function fetchUnifiedDocument(
  connection: Connection,
  entry: Pick<CatalogEntry, 'id' | 'version'> & { component?: string },
  component = entry.component,
): Promise<unknown> {
  if (!component) return Promise.reject(new ApiError(0, 'component_missing', 'The package has no selected component.'))
  return request<unknown>(
    connection,
    `/api/v1/extensions/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.version)}/components/${encodeURIComponent(component)}/document`,
  )
}

export interface ComponentAsset {
  bytes: Uint8Array
  contentType: string
}

function safeAssetPath(path: string): string | null {
  const parts = path.split('/')
  if (parts.length === 0) return null
  for (const part of parts) {
    if (!part || part === '.' || part === '..' || part.includes('\\') || part.includes(':')) return null
  }
  return parts.map(part => encodeURIComponent(part)).join('/')
}

/**
 * A declared asset (icon, image) from one component of a unified package.
 *
 * Only manifest-listed files are served by the server, so the phone only ever
 * asks for a relative, safe member path; anything that looks like a path escape
 * is refused before a request is made.
 */
export async function fetchComponentAsset(
  connection: Connection,
  entry: Pick<CatalogEntry, 'id' | 'version'> & { component?: string },
  component: string,
  path: string,
): Promise<ComponentAsset> {
  const safe = safeAssetPath(path)
  if (!safe) throw new ApiError(0, 'unsafe_path', 'The asset path is not a safe relative member.')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  try {
    const response = await fetch(
      `${connection.baseUrl}/api/v1/extensions/${encodeURIComponent(entry.id)}/${encodeURIComponent(entry.version)}/components/${encodeURIComponent(component)}/assets/${safe}`,
      { headers: { Authorization: `Bearer ${connection.token}` }, signal: controller.signal },
    )
    if (!response.ok) {
      throw new ApiError(
        response.status,
        `http_${response.status}`,
        `The asset could not be downloaded (${response.status}).`,
      )
    }
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get('content-type') ?? 'application/octet-stream',
    }
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    if (cause instanceof Error && cause.name === 'AbortError') {
      throw new ApiError(0, 'timeout', 'The asset did not finish downloading in time.')
    }
    throw new ApiError(
      0,
      'network',
      cause instanceof Error ? cause.message : 'The asset could not be downloaded.',
    )
  } finally {
    clearTimeout(timer)
  }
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

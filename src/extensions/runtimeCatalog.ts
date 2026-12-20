import { parseMediaFlow } from '../../vendor/experiences/flow.ts'
import { parseDocument, type ExperienceDocument } from './schema.ts'
import type {
  CatalogResponse,
  DeviceEnvironment,
  PreviewReport,
  PreviewRequest,
  UnifiedEntry,
} from './api.ts'
import type { Source } from './bundled.ts'

/** A compatible Android declarative experience resolved from the server catalog. */
export interface RuntimeCatalogResult {
  catalog: Source[]
  source: 'server' | 'offline'
  revision: number | null
  diagnostics: string[]
}

export interface AndroidRuntimeTransports {
  fetchCatalog(connection: unknown): Promise<CatalogResponse>
  preview(connection: unknown, request: PreviewRequest): Promise<PreviewReport>
  fetchDocument(connection: unknown, id: string, version: string, component: string): Promise<unknown>
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function label(value: UnifiedEntry['name'], fallback: string): { en: string; zh: string } {
  if (value && typeof value === 'object') {
    const en = typeof value.en === 'string' && value.en ? value.en : fallback
    const zh = typeof value.zh === 'string' && value.zh ? value.zh : en
    return { en, zh }
  }
  return { en: fallback, zh: fallback }
}

/** Only the extension-centre document (all tabs are the `extensions` page) owns the optional slot. */
export function slotForAndroidDocument(document: ExperienceDocument): 'main' | 'extensions' | null {
  const tabs = document.tabs
  if (!tabs || tabs.length === 0) return document.startup ? 'main' : null
  if (tabs.every(tab => tab.page === 'extensions')) return 'extensions'
  if (tabs.some(tab => tab.page !== 'extensions') || document.startup) return 'main'
  return null
}

function preinstallFor(id: string): boolean {
  return id === 'localreel.standard' || id === 'localreel.extensions'
}

/**
 * Resolve runtime unified packages through preview and the selected declarative
 * Android document. Blocked or incompatible packages are omitted; online
 * results never fall back to embedded documents.
 */
export async function buildAndroidRuntimeCatalog(
  response: CatalogResponse,
  environment: DeviceEnvironment,
  connection: unknown,
  transports: AndroidRuntimeTransports,
): Promise<RuntimeCatalogResult> {
  if (!Array.isArray(response.unified)) throw new Error('server catalog has no unified list')
  const catalog: Source[] = []
  const diagnostics: string[] = []
  const seen = new Set<string>()
  for (const raw of response.unified) {
    const entry = raw as Partial<UnifiedEntry> | null | undefined
    const key = `${entry?.id ?? '?'}@${entry?.version ?? '?'}`
    try {
      if (typeof entry?.id !== 'string' || !entry.id ||
          typeof entry.version !== 'string' || !entry.version ||
          typeof entry.digest !== 'string' || !/^[0-9a-f]{64}$/.test(entry.digest)) {
        diagnostics.push(`${key}: invalid catalog entry`)
        continue
      }
      if (seen.has(key) || seen.has(`digest:${entry.digest}`)) continue
      let report: PreviewReport
      try {
        report = await transports.preview(connection, {
          id: entry.id,
          version: entry.version,
          environment,
        })
      } catch (error) {
        diagnostics.push(`${key}: preview failed: ${errorText(error)}`)
        continue
      }
      if (report.status !== 'applicable') {
        diagnostics.push(`${key}: preview ${report.status}`)
        continue
      }
      const identity = report.package
      if (!identity || identity.id !== entry.id || identity.version !== entry.version || identity.digest !== entry.digest) {
        diagnostics.push(`${key}: preview identity/digest does not match catalog`)
        continue
      }
      const declarative = (report.selected ?? []).filter(item => item.runtime === 'declarative' && item.component)
      const selected = declarative[0]
      if (declarative.length !== 1 || !selected?.component) {
        diagnostics.push(`${key}: preview selected ${declarative.length} declarative Android components`)
        continue
      }
      let rawDocument: unknown
      try {
        rawDocument = await transports.fetchDocument(connection, entry.id, entry.version, selected.component)
      } catch (error) {
        diagnostics.push(`${key}: document failed: ${errorText(error)}`)
        continue
      }
      const flow = parseMediaFlow(rawDocument, selected.component)
      const parsed = flow ? null : parseDocument(rawDocument, selected.component)
      if (!flow && (!parsed?.ok || (typeof rawDocument === 'object' && rawDocument && 'flow' in rawDocument))) {
        diagnostics.push(`${key}: invalid Android document for ${selected.component}`)
        continue
      }
      const slot = flow ? 'main' : parsed?.ok ? slotForAndroidDocument(parsed.value) : null
      if (!slot) {
        diagnostics.push(`${key}: document has no interface tabs or startup route`)
        continue
      }
      seen.add(key)
      seen.add(`digest:${entry.digest}`)
      catalog.push({
        id: entry.id,
        slot,
        version: entry.version,
        digest: entry.digest,
        preinstall: !flow && preinstallFor(entry.id),
        name: label(entry.name, entry.id),
        android: rawDocument,
        componentId: selected.component,
      })
    } catch (error) {
      diagnostics.push(`${key}: ${errorText(error)}`)
    }
  }
  return { catalog, source: 'server', revision: response.revision ?? null, diagnostics }
}

/** Documented offline recovery source when the server catalog itself is unreachable. */
export function offlineAndroidCatalog(reason: string, bundledCatalog: unknown): RuntimeCatalogResult {
  const catalog: Source[] = []
  const entries = Array.isArray(bundledCatalog) ? bundledCatalog as Source[] : []
  for (const raw of entries) {
    if (!raw || typeof raw.id !== 'string' || typeof raw.version !== 'string' ||
        typeof raw.digest !== 'string' || !/^[0-9a-f]{64}$/.test(raw.digest)) continue
    catalog.push({ ...raw })
  }
  return { catalog, source: 'offline', revision: null, diagnostics: [reason] }
}

/** Only a transport failure with no HTTP response may use embedded offline recovery. */
export function isOfflineTransportError(error: unknown): boolean {
  if (error && typeof error === 'object' && typeof (error as { status?: unknown }).status === 'number') return false
  if (error instanceof TypeError) return true
  return /failed to fetch|fetch failed|networkerror|load failed|network request failed|offline|err_internet_disconnected|err_network/i.test(errorText(error))
}

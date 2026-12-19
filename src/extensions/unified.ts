import type {
  CatalogEntry,
  CatalogResponse,
  DeviceEnvironment,
  DeviceGrant,
  DeviceInstalledPackage,
  PreviewReport,
  UnifiedComponent,
  UnifiedEntry,
} from './api.ts'
import { CAPABILITIES, HOST_API } from './schema.ts'
import type { AccountState, InstallRecord } from './state.ts'

/**
 * Unified (`localreel.package` / `.lrplug`) experiences, as the phone maps them
 * onto the existing experience surface.
 *
 * The server owns package validation and the selection algorithm (T15
 * `preview_with_trust`); the phone owns its environment, its grants and its
 * choice. This module is the pure middle: it turns local state into a preview
 * environment, turns the server's report into the same catalog entry shape the
 * extension centre already renders, and refuses to install anything that does
 * not select exactly one declarative Android component.
 */

export const UNIFIED_FORMAT = 'localreel.package'
export const DEFAULT_ARCH = 'arm64'
export const HOST_CAPABILITY_VERSION = '1.0.0'

/** Reasons that describe a transient phone/server problem, never a bad package. */
const TRANSIENT_PREVIEW_FAILURES = new Set([
  'preview_failed',
  'timeout',
  'network',
  'http_401',
  'http_403',
  'http_404',
  'http_429',
  'http_500',
  'http_502',
  'http_503',
])

export function isTransientPreviewFailure(code: string | undefined): boolean {
  if (!code) return false
  return TRANSIENT_PREVIEW_FAILURES.has(code) || /^http_5\d\d$/.test(code)
}

// --------------------------------------------------------------- environment --

export interface EnvironmentOptions {
  arch?: string
  platform?: string
  role?: string
  hostApi?: string
  /** Capability names this build provides locally. Defaults to the full host list. */
  hostCapabilities?: string[]
}

function componentId(record: InstallRecord): string {
  return record.component ?? record.document.id
}

function installedPackage(record: InstallRecord): DeviceInstalledPackage {
  const provides = record.provides ?? []
  // Only a unified component declares provided capabilities. A legacy
  // experience's `capabilities` list is what it *asks the host for*, never what
  // it provides to other packages, so it is deliberately not reported here.
  const components =
    record.component !== undefined
      ? [
          {
            id: record.component,
            active: true,
            provides: provides.map(name => ({ name, version: HOST_CAPABILITY_VERSION })),
          },
        ]
      : []
  return {
    id: record.id,
    version: record.version,
    publisher: record.publisher ?? null,
    digest: record.digest,
    components,
    provides: [],
  }
}

function grantsFor(record: InstallRecord): DeviceGrant[] {
  const component = `${record.id}/${componentId(record)}`
  return (record.grants ?? []).map(permission => ({
    component,
    permission,
    scope_digest: '',
  }))
}

/**
 * The environment snapshot the server evaluates a package against.
 *
 * It is built from install records only: no token, no server address, no
 * account id, no device id, no file path can travel in it. `subject`, `source`
 * and `device` are omitted so T15 defaults them to `local`; grants use the same
 * default identity, which is what makes `permissions.existing` effective.
 */
export function buildDeviceEnvironment(
  account: AccountState,
  options: EnvironmentOptions = {},
): DeviceEnvironment {
  const records = Object.values(account.installed).sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  )
  const hostCapabilities = options.hostCapabilities ?? [...CAPABILITIES]
  return {
    role: options.role ?? 'android',
    platform: options.platform ?? 'android',
    arch: options.arch ?? DEFAULT_ARCH,
    host_api: options.hostApi ?? HOST_API,
    supported_runtimes: ['declarative'],
    host_capabilities: hostCapabilities.map(name => ({ name, version: HOST_CAPABILITY_VERSION })),
    paired_services: [],
    installed: records.map(installedPackage),
    grants: records.flatMap(grantsFor),
    preferences: {},
    permission_decisions: { denied: [] },
  }
}

// ------------------------------------------------------------------ selection --

export interface SelectionInspection {
  /** The one selected declarative component, when there is exactly one. */
  component?: string
  /** Stable reason the selection cannot be installed on this host. */
  error?: string
  message?: string
}

/**
 * Applying the Android rule on top of the server's generic report:
 * exactly one `runtime=declarative` component must be selected. Zero means the
 * package is not applicable here; more than one is refused explicitly until
 * multi-component composition is designed (T20).
 */
export function inspectUnifiedSelection(preview: PreviewReport): SelectionInspection {
  const selected = Array.isArray(preview.selected) ? preview.selected : []
  const declarative = selected.filter(item => item.runtime === 'declarative')
  if (declarative.length === 0) {
    return {
      error: 'no_matching_variant',
      message: 'No declarative Android component is selected for this device.',
    }
  }
  if (declarative.length > 1) {
    return {
      error: 'multiple_components_unsupported',
      message: 'The package selects more than one declarative component; this build supports exactly one.',
    }
  }
  const component = declarative[0]!.component
  const other = selected.filter(item => item.runtime !== 'declarative')
  if (other.length > 0) {
    return {
      component,
      error: 'runtime_unsupported',
      message: 'The package selects a component this host cannot run.',
    }
  }
  const blocked = Array.isArray(preview.blocked_reasons) ? preview.blocked_reasons : []
  if (preview.status !== 'applicable' || blocked.length > 0) {
    const reason = blocked[0] ?? (preview.status === 'not_applicable' ? 'not_applicable' : 'preview_blocked')
    return {
      component,
      error: reason,
      message: `The package is not applicable on this device (${reason}).`,
    }
  }
  return { component }
}

function namesOf(
  list: Array<string | { name?: string; capability?: string; version?: string }> | undefined,
  key: 'name' | 'capability',
): string[] {
  if (!Array.isArray(list)) return []
  const names: string[] = []
  for (const item of list) {
    if (typeof item === 'string') names.push(item)
    else if (item && typeof item === 'object') {
      const value = key === 'name' ? item.name : item.capability ?? item.name
      if (typeof value === 'string') names.push(value)
    }
  }
  return names
}

function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
}

function summaryComponents(unified: UnifiedEntry, component?: string): UnifiedComponent[] {
  const components = Array.isArray(unified.components) ? unified.components : []
  if (!component) return components
  return components.filter(item => item.id === component)
}

export function declaredPermissions(unified: UnifiedEntry, component?: string): string[] {
  return sortedUnique(
    summaryComponents(unified, component).flatMap(item => namesOf(item.permissions, 'name')),
  )
}

export function declaredCapabilities(unified: UnifiedEntry, component?: string): string[] {
  return sortedUnique(
    summaryComponents(unified, component).flatMap(item => namesOf(item.capabilities, 'capability')),
  )
}

export function declaredProvides(unified: UnifiedEntry, component?: string): string[] {
  return sortedUnique(
    summaryComponents(unified, component).flatMap(item => namesOf(item.provides, 'capability')),
  )
}

/**
 * Permissions declared by the selected component according to the preview.
 *
 * `removed` lists old grants the new version no longer declares; those are
 * reported only, never treated as declared and never revoked by the phone.
 */
export function permissionsFromPreview(preview: PreviewReport): string[] {
  const permissions = preview.permissions
  if (!permissions) return []
  return sortedUnique([...(permissions.added ?? []), ...(permissions.existing ?? [])])
}

/**
 * Capabilities the selected component needs, taken from the preview's
 * dependency report. A dependency that is missing or optional-missing is not
 * counted, so it can never switch a host feature on.
 */
export function capabilitiesFromPreview(preview: PreviewReport, component: string): string[] {
  const dependencies = Array.isArray(preview.dependencies) ? preview.dependencies : []
  return sortedUnique(
    dependencies
      .filter(
        dependency =>
          dependency.required_by === component &&
          dependency.required !== false &&
          dependency.status !== 'optional_dependency_missing' &&
          dependency.status !== 'missing',
      )
      .map(dependency => dependency.capability),
  )
}

export interface UnifiedInstallPlan {
  component: string
  permissions: string[]
  capabilities: string[]
  permissionsAdded: string[]
  requiresConfirmation: boolean
}

export type UnifiedPlanResult =
  | { ok: true; plan: UnifiedInstallPlan }
  | { ok: false; code: string; message: string }

/**
 * Re-check a preview right before installing. This is what makes a stale
 * catalog entry safe: if the device environment changed (a dependency was
 * removed, another package now conflicts, or a second component became
 * selectable), the install refuses instead of switching the interface to
 * something that does not fit.
 */
export function planUnifiedInstall(
  preview: PreviewReport,
  entry: Pick<CatalogEntry, 'id' | 'version' | 'digest'> & {
    permissions?: string[]
    capabilities?: string[]
  },
): UnifiedPlanResult {
  const packageInfo = preview.package
  if (packageInfo) {
    if (packageInfo.id && packageInfo.id !== entry.id) {
      return {
        ok: false,
        code: 'package_mismatch',
        message: `The preview is for ${packageInfo.id}, not ${entry.id}.`,
      }
    }
    if (packageInfo.version && packageInfo.version !== entry.version) {
      return {
        ok: false,
        code: 'version_mismatch',
        message: `The preview is for version ${packageInfo.version}, not ${entry.version}.`,
      }
    }
    if (entry.digest && packageInfo.digest && packageInfo.digest !== entry.digest) {
      return {
        ok: false,
        code: 'digest_mismatch',
        message: 'The server now publishes different bytes for this version. Refresh the catalogue.',
      }
    }
  }
  const selection = inspectUnifiedSelection(preview)
  if (selection.error || !selection.component) {
    return {
      ok: false,
      code: selection.error ?? 'no_matching_variant',
      message: selection.message ?? 'The package cannot be installed on this device.',
    }
  }
  const component = selection.component
  // An empty report is authoritative, including when every grant was removed.
  const permissions = preview.permissions !== undefined ? permissionsFromPreview(preview) : entry.permissions ?? []
  const previewCapabilities = capabilitiesFromPreview(preview, component)
  const capabilities = previewCapabilities.length > 0 ? previewCapabilities : entry.capabilities ?? []
  const added = sortedUnique(preview.permissions?.added ?? [])
  const requiresConfirmation =
    preview.permissions !== undefined
      ? preview.permissions.requires_confirmation === true || added.length > 0
      : permissions.length > 0
  return {
    ok: true,
    plan: { component, permissions, capabilities, permissionsAdded: added, requiresConfirmation },
  }
}

// ------------------------------------------------------------------- mapping --

export interface MapUnifiedOptions {
  /** Why a preview could not be obtained; only used when `preview` is null. */
  failure?: string
}

/**
 * Map one unified catalog item to the `CatalogEntry` shape the existing
 * extension centre, state machine and navigation already understand.
 *
 * A package that cannot be selected (or whose preview failed) is still listed
 * with `incompatible` set, so the person can see why it is not installable
 * instead of it silently disappearing.
 */
export function toCatalogEntry(
  unified: UnifiedEntry,
  preview: PreviewReport | null,
  options: MapUnifiedOptions = {},
): CatalogEntry {
  const selection = preview ? inspectUnifiedSelection(preview) : { error: options.failure ?? 'preview_failed' }
  const component = selection.component
  const previewCapabilities =
    preview && component ? capabilitiesFromPreview(preview, component) : []
  const permissions = sortedUnique(
    preview?.permissions !== undefined ? permissionsFromPreview(preview) : declaredPermissions(unified, component),
  )
  const capabilities = sortedUnique(
    previewCapabilities.length > 0 ? previewCapabilities : declaredCapabilities(unified, component),
  )
  const provides = declaredProvides(unified, component)
  const status = unified.status === 'withdrawn' ? 'withdrawn' : 'published'
  let incompatible = selection.error
  if (!incompatible && status !== 'published') incompatible = 'withdrawn'
  const documentUrl = component
    ? `/api/v1/extensions/${encodeURIComponent(unified.id)}/${encodeURIComponent(unified.version)}/components/${encodeURIComponent(component)}/document`
    : unified.artifact_url ?? `/api/v1/extensions/${encodeURIComponent(unified.id)}/${encodeURIComponent(unified.version)}/artifact`
  return {
    id: unified.id,
    version: unified.version,
    kind: 'experience',
    digest: unified.digest,
    bytes: unified.bytes ?? 0,
    name: unified.name && typeof unified.name.en === 'string' ? unified.name : { en: unified.id },
    description: unified.description ?? null,
    publisher: unified.publisher ?? null,
    license: unified.license ?? null,
    capabilities,
    permissions,
    requires: [],
    conflicts: [],
    platforms: (unified.roles ?? []).length > 0 ? [...(unified.roles ?? [])] : ['android'],
    host: { min: HOST_API, max: '2.0.0' },
    icon: null,
    has_icon: false,
    published_at: unified.published_at ?? 0,
    published_by: unified.published_by,
    status,
    incompatible,
    artifact_url:
      unified.artifact_url ??
      `/api/v1/extensions/${encodeURIComponent(unified.id)}/${encodeURIComponent(unified.version)}/artifact`,
    document_url: documentUrl,
    format: UNIFIED_FORMAT,
    component,
    provides,
    preview: preview ?? undefined,
    // Any failure to obtain a preview is treated as "could not evaluate right
    // now", never as a server verdict about the package. It still blocks
    // install (incompatible), but safe-boot recovery does not drop an installed
    // main experience because a preview request failed.
    previewUnavailable: preview === null || undefined,
  }
}

export interface UnifiedWithdrawnEntry {
  id: string
  version: string
  at: number | null
}

/** The withdrawn unified versions, flattened into the legacy withdrawal shape. */
export function unifiedWithdrawals(unified: UnifiedEntry[] | undefined, withdrawn: Array<{ id: string; version: string; at?: number | null }> | undefined): UnifiedWithdrawnEntry[] {
  const result: UnifiedWithdrawnEntry[] = []
  for (const item of withdrawn ?? []) {
    result.push({ id: item.id, version: item.version, at: item.at ?? null })
  }
  for (const item of unified ?? []) {
    if (item.status === 'withdrawn') {
      result.push({ id: item.id, version: item.version, at: null })
    }
  }
  return result
}

/**
 * The legacy and unified withdrawals of one catalogue response, in the legacy
 * shape the refresh path removes records with.
 */
export function catalogWithdrawals(
  response: Pick<CatalogResponse, 'withdrawn' | 'unified_withdrawn'>,
): UnifiedWithdrawnEntry[] {
  return [
    ...(response.withdrawn ?? []).map(item => ({ id: item.id, version: item.version, at: item.at ?? null })),
    ...(response.unified_withdrawn ?? []).map(item => ({ id: item.id, version: item.version, at: item.at ?? null })),
  ]
}

/**
 * Combine a catalogue response with the mapped unified entries.
 *
 * Legacy `entries`, `incompatible` and the response envelope are kept
 * untouched; unified entries are appended to `entries` and their withdrawals
 * join `withdrawn`. A response from an older server (no unified fields) comes
 * out byte-for-byte equivalent, so the old experience flow is unaffected.
 */
export function mergeUnifiedCatalog(response: CatalogResponse, mapped: CatalogEntry[]): CatalogResponse {
  return {
    ...response,
    entries: [...(response.entries ?? []), ...mapped],
    incompatible: response.incompatible ?? [],
    withdrawn: catalogWithdrawals(response),
  }
}

/**
 * Entries whose server-side verdict makes them unusable on this device.
 *
 * Transient preview failures are excluded: a refresh over a flaky link must not
 * yank a working main experience out from under the person.
 */
export function incompatibleKeys(
  entries: Array<Pick<CatalogEntry, 'id' | 'version' | 'incompatible' | 'previewUnavailable'>>,
): string[] {
  return entries
    .filter(
      entry =>
        typeof entry.incompatible === 'string' &&
        entry.incompatible.length > 0 &&
        entry.previewUnavailable !== true &&
        !isTransientPreviewFailure(entry.incompatible),
    )
    .map(entry => `${entry.id}@${entry.version}`)
}

/** Whether a mapped unified entry came from a preview that could not be fetched. */
export function previewUnavailable(entry: CatalogEntry): boolean {
  return entry.previewUnavailable === true
}

/** True when the catalog entry came from a unified package. */
export function isUnifiedEntry(entry: Pick<CatalogEntry, 'format'>): boolean {
  return entry.format === UNIFIED_FORMAT
}

import type { CatalogEntry } from './api.ts'
import { HOST_API, parseVersion } from './schema.ts'
import {
  accountOf,
  emptyAccount,
  type AccountState,
  type ExtensionState,
  type InstallRecord,
} from './state.ts'

/**
 * `localreel.workspace/v1`, the portable, strictly public description of a
 * chosen experience set — and nothing else.
 *
 * A workspace carries package references (id, version, digest, selected
 * component), the chosen layout and a small whitelist of preferences. It
 * never carries a path, URL, token, permission/grant, device identity, server
 * address or account identity; those fields are refused by name at any depth.
 * Importing one is a preview, never an install or a grant: applying it only
 * moves this device's main-experience/layout pointers to refs that are already
 * installed with a matching digest.
 *
 * The schema mirrors Core `localreel-package::workspace` (T11a). Canonical
 * export sorts experiences by `(id, version)`, tabs by key and preferences by
 * key, omitting defaults and absent optionals.
 */

export const WORKSPACE_SCHEMA = 'localreel.workspace/v1'
export const MAX_WORKSPACE_BYTES = 256 * 1024
export const MAX_WORKSPACE_EXPERIENCES = 128
export const MAX_WORKSPACE_TABS = 64
export const MAX_WORKSPACE_PREFERENCES = 32
const MAX_SCAN_DEPTH = 16
const MAX_SCAN_ENTRIES = 4096

export type WorkspaceRole = 'server' | 'desktop' | 'web' | 'android' | 'ios'
export type WorkspacePlatform = 'windows' | 'linux' | 'macos' | 'android' | 'ios'
export type WorkspaceArch = 'x64' | 'arm64' | 'x86'
export type WorkspaceStartup = 'discover' | 'library' | 'continue' | 'last' | 'page'
export type WorkspaceEndPolicy = 'nextEpisode' | 'nextWork' | 'loop' | 'pause'

export interface WorkspaceHost {
  role: WorkspaceRole
  host_api: string
  platform?: WorkspacePlatform
  arch?: WorkspaceArch
}

export interface WorkspaceExperience {
  id: string
  version: string
  digest: string
  component?: string
  main: boolean
}

export interface WorkspaceTab {
  key: string
  visible: boolean
}

export interface WorkspaceLayout {
  startup?: WorkspaceStartup
  last_tab?: string
  end_policy?: WorkspaceEndPolicy
  tabs?: WorkspaceTab[]
}

export interface WorkspacePreferences {
  language?: string
  theme?: string
  autoNext?: boolean
  keepAwake?: boolean
  compatible?: boolean
  feedMuted?: boolean
  watchMuted?: boolean
  watchVolume?: number
}

export interface Workspace {
  schema: typeof WORKSPACE_SCHEMA
  host: WorkspaceHost
  experiences: WorkspaceExperience[]
  layout?: WorkspaceLayout
  preferences?: WorkspacePreferences
}

export type WorkspaceErrorCode =
  | 'json_invalid'
  | 'schema_unsupported'
  | 'unknown_field'
  | 'forbidden_field'
  | 'missing_field'
  | 'invalid_field'
  | 'invalid_id'
  | 'invalid_version'
  | 'invalid_digest'
  | 'invalid_host_api'
  | 'multiple_main'
  | 'duplicate_experience'
  | 'limit_exceeded'
  | 'invalid_preference'

export interface WorkspaceError {
  code: WorkspaceErrorCode
  /** Dotted field path, matching Core's `WorkspaceError::field`; absent for document-level errors. */
  field?: string
  message: string
}

export type WorkspaceParseResult =
  | { ok: true; value: Workspace }
  | { ok: false; error: WorkspaceError }

const ROLES: readonly WorkspaceRole[] = ['server', 'desktop', 'web', 'android', 'ios']
const PLATFORMS: readonly WorkspacePlatform[] = ['windows', 'linux', 'macos', 'android', 'ios']
const ARCHS: readonly WorkspaceArch[] = ['x64', 'arm64', 'x86']
const STARTUPS: readonly WorkspaceStartup[] = ['discover', 'library', 'continue', 'last', 'page']
const END_POLICIES: readonly WorkspaceEndPolicy[] = ['nextEpisode', 'nextWork', 'loop', 'pause']
const PREFERENCE_STRINGS = ['language', 'theme'] as const
const PREFERENCE_BOOLS = ['autoNext', 'keepAwake', 'compatible', 'feedMuted', 'watchMuted'] as const
const PREFERENCE_NUMBERS = ['watchVolume'] as const

/**
 * Key names that would smuggle a path, credential, grant or identity into a
 * workspace. They are refused by name wherever they appear, even as an
 * otherwise-unknown field, so the error always says why.
 * Matching is case-insensitive, mirroring Core's pre-scan (`deviceId`,
 * `device_id`, `DeviceID` are all refused).
 */
export const FORBIDDEN_FIELDS: readonly string[] = [
  'access_token', 'account', 'account_id', 'accountid', 'authorization',
  'cookie', 'cookies', 'credential', 'credentials', 'cwd',
  'device', 'device_id', 'deviceid', 'dir', 'directory',
  'file', 'filename', 'files', 'grant', 'grants', 'href',
  'path', 'paths', 'password', 'passwords', 'permission', 'permissions',
  'private_key', 'public_key', 'refresh_token',
  'scope', 'scopes', 'scope_digest', 'secret', 'secrets',
  'server', 'server_id', 'serverid', 'signature', 'source', 'sources',
  'token', 'tokens', 'uri', 'url', 'urls',
  'user_id', 'userid', 'username',
]
const FORBIDDEN_SET = new Set(FORBIDDEN_FIELDS)

const KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/
const PREFERENCE_VALUE_RE = /^[A-Za-z0-9_-]{1,32}$/
const ID_RE = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/
const DIGEST_RE = /^[0-9a-f]{64}$/

class ValidationError extends Error {
  readonly code: WorkspaceErrorCode
  readonly field?: string

  constructor(code: WorkspaceErrorCode, field: string, message: string) {
    super(field ? `${field}: ${message}` : message)
    this.name = 'WorkspaceValidationError'
    this.code = code
    if (field) this.field = field
  }
}

function fail(code: WorkspaceErrorCode, field: string, message: string): never {
  throw new ValidationError(code, field, message)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export function validWorkspaceId(id: string): boolean {
  return id.length > 0 && id.length <= 64 && ID_RE.test(id)
}

export function validWorkspaceVersion(version: string): boolean {
  // Core's Version::parse trims before parsing; mirror that so both readers
  // accept and reject the same documents.
  return version.trim().length > 0 && parseVersion(version.trim()) !== null
}

export function validWorkspaceDigest(digest: string): boolean {
  return DIGEST_RE.test(digest)
}

function checkKeys(
  object: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
): void {
  const allowedSet = new Set(allowed)
  // Core parses JSON into a sorted map (serde_json without `preserve_order`),
  // so it reports unknown fields in key order. Match that iteration so a
  // document with several problems names the same one on both readers.
  for (const key of Object.keys(object).sort()) {
    if (!allowedSet.has(key)) fail('unknown_field', joinPath(path, key), `unknown field "${key}"`)
  }
}

function joinPath(path: string, key: string): string {
  return path ? `${path}.${key}` : key
}

function isAbsent(value: unknown): boolean {
  return value === undefined || value === null
}

/**
 * The same pre-scan Core performs before schema validation: forbidden key names
 * anywhere (case-insensitive), plus depth/entry limits. Running it first means
 * a sensitive field is always reported as `forbidden_field` regardless of the
 * shape around it.
 */
function scanForbidden(value: unknown, path: string, depth: number): void {
  if (depth > MAX_SCAN_DEPTH) {
    fail('limit_exceeded', path, 'workspace nesting is deeper than the limit')
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_SCAN_ENTRIES) {
      fail('limit_exceeded', path, 'workspace array has too many entries')
    }
    value.forEach((child, index) => scanForbidden(child, `${path}[${index}]`, depth + 1))
    return
  }
  if (isRecord(value)) {
    // Same reasoning as `checkKeys`: Core's Value map is ordered by key, so the
    // first forbidden field named for a document with several is deterministic.
    const keys = Object.keys(value).sort()
    if (keys.length > MAX_SCAN_ENTRIES) {
      fail('limit_exceeded', path, 'workspace object has too many entries')
    }
    for (const key of keys) {
      const childPath = joinPath(path, key)
      if (FORBIDDEN_SET.has(key.toLowerCase())) {
        fail(
          'forbidden_field',
          childPath,
          'credentials, grants, permissions, device/server/account identities, paths and URLs are not allowed in a workspace',
        )
      }
      scanForbidden(value[key], childPath, depth + 1)
    }
  }
}

function requireString(
  value: unknown,
  path: string,
  code: WorkspaceErrorCode = 'invalid_field',
): string {
  if (typeof value !== 'string') fail(code, path, 'expected a string')
  return value
}

function validateHost(value: unknown, path: string): WorkspaceHost {
  if (!isRecord(value)) fail('invalid_field', path, 'host must be an object')
  checkKeys(value, ['role', 'host_api', 'platform', 'arch'], path)
  if (!('role' in value)) fail('missing_field', `${path}.role`, 'role is required')
  if (!('host_api' in value)) fail('missing_field', `${path}.host_api`, 'host_api is required')
  const role = requireString(value.role, `${path}.role`)
  if (!(ROLES as readonly string[]).includes(role)) fail('invalid_field', `${path}.role`, `unsupported role "${role}"`)
  const hostApi = requireString(value.host_api, `${path}.host_api`, 'invalid_host_api')
  if (!validWorkspaceVersion(hostApi)) fail('invalid_host_api', `${path}.host_api`, 'host_api must be a version')
  const host: WorkspaceHost = { role: role as WorkspaceRole, host_api: hostApi }
  // Core models these as `Option`: an explicit null is the same as absent.
  if (!isAbsent(value.platform)) {
    const platform = requireString(value.platform, `${path}.platform`)
    if (!(PLATFORMS as readonly string[]).includes(platform)) {
      fail('invalid_field', `${path}.platform`, `unsupported platform "${platform}"`)
    }
    host.platform = platform as WorkspacePlatform
  }
  if (!isAbsent(value.arch)) {
    const arch = requireString(value.arch, `${path}.arch`)
    if (!(ARCHS as readonly string[]).includes(arch)) fail('invalid_field', `${path}.arch`, `unsupported arch "${arch}"`)
    host.arch = arch as WorkspaceArch
  }
  return host
}

function validateExperience(value: unknown, path: string): WorkspaceExperience {
  if (!isRecord(value)) fail('invalid_field', path, 'experience must be an object')
  checkKeys(value, ['id', 'version', 'digest', 'component', 'main'], path)
  for (const key of ['id', 'version', 'digest'] as const) {
    if (!(key in value)) fail('missing_field', `${path}.${key}`, `${key} is required`)
  }
  const id = requireString(value.id, `${path}.id`, 'invalid_id')
  if (!validWorkspaceId(id)) fail('invalid_id', `${path}.id`, `invalid package id ${JSON.stringify(id)}`)
  const version = requireString(value.version, `${path}.version`, 'invalid_version')
  if (!validWorkspaceVersion(version)) fail('invalid_version', `${path}.version`, `invalid version ${JSON.stringify(version)}`)
  const digest = requireString(value.digest, `${path}.digest`, 'invalid_digest')
  if (!validWorkspaceDigest(digest)) fail('invalid_digest', `${path}.digest`, 'digest must be 64 lowercase hex characters')
  const experience: WorkspaceExperience = { id, version, digest, main: false }
  if (!isAbsent(value.component)) {
    const component = requireString(value.component, `${path}.component`, 'invalid_id')
    if (!validWorkspaceId(component)) fail('invalid_id', `${path}.component`, `invalid component id ${JSON.stringify(component)}`)
    experience.component = component
  }
  if (value.main !== undefined) {
    if (typeof value.main !== 'boolean') fail('invalid_field', `${path}.main`, 'main must be a boolean')
    experience.main = value.main
  }
  return experience
}

function validateLayout(value: unknown, path: string): WorkspaceLayout {
  if (!isRecord(value)) fail('invalid_field', path, 'layout must be an object')
  checkKeys(value, ['startup', 'last_tab', 'end_policy', 'tabs'], path)
  const layout: WorkspaceLayout = {}
  if (!isAbsent(value.startup)) {
    const startup = requireString(value.startup, `${path}.startup`)
    if (!(STARTUPS as readonly string[]).includes(startup)) fail('invalid_field', `${path}.startup`, `unsupported startup "${startup}"`)
    layout.startup = startup as WorkspaceStartup
  }
  if (!isAbsent(value.last_tab)) {
    const lastTab = requireString(value.last_tab, `${path}.last_tab`)
    if (!KEY_RE.test(lastTab)) fail('invalid_field', `${path}.last_tab`, 'last_tab must be a tab key')
    layout.last_tab = lastTab
  }
  if (!isAbsent(value.end_policy)) {
    const endPolicy = requireString(value.end_policy, `${path}.end_policy`)
    if (!(END_POLICIES as readonly string[]).includes(endPolicy)) {
      fail('invalid_field', `${path}.end_policy`, `unsupported end_policy "${endPolicy}"`)
    }
    layout.end_policy = endPolicy as WorkspaceEndPolicy
  }
  if (value.tabs !== undefined) {
    if (!Array.isArray(value.tabs)) fail('invalid_field', `${path}.tabs`, 'tabs must be an array')
    if (value.tabs.length > MAX_WORKSPACE_TABS) fail('limit_exceeded', `${path}.tabs`, `more than ${MAX_WORKSPACE_TABS} tabs`)
    const seen = new Set<string>()
    const tabs: WorkspaceTab[] = []
    value.tabs.forEach((item, index) => {
      const itemPath = `${path}.tabs[${index}]`
      if (!isRecord(item)) fail('invalid_field', itemPath, 'tab must be an object')
      checkKeys(item, ['key', 'visible'], itemPath)
      if (!('key' in item)) fail('missing_field', `${itemPath}.key`, 'tab key is required')
      const key = requireString(item.key, `${itemPath}.key`)
      if (!KEY_RE.test(key)) fail('invalid_field', `${itemPath}.key`, 'tab key is invalid')
      if (seen.has(key)) fail('invalid_field', `${itemPath}.key`, `duplicate tab key "${key}"`)
      seen.add(key)
      let visible = true
      if (item.visible !== undefined) {
        if (typeof item.visible !== 'boolean') fail('invalid_field', `${itemPath}.visible`, 'visible must be a boolean')
        visible = item.visible
      }
      tabs.push({ key, visible })
    })
    layout.tabs = tabs.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
  }
  return layout
}

function validatePreferences(value: unknown, path: string): WorkspacePreferences {
  if (!isRecord(value)) fail('invalid_field', path, 'preferences must be an object')
  const keys = Object.keys(value)
  if (keys.length > MAX_WORKSPACE_PREFERENCES) {
    fail('limit_exceeded', path, `more than ${MAX_WORKSPACE_PREFERENCES} preferences`)
  }
  const preferences: WorkspacePreferences = {}
  const allowed = new Set<string>([
    ...PREFERENCE_STRINGS,
    ...PREFERENCE_BOOLS,
    ...PREFERENCE_NUMBERS,
  ])
  for (const key of keys.sort()) {
    const field = `${path}.${key}`
    if (!allowed.has(key)) fail('invalid_preference', field, `preference "${key}" is not allowed`)
    const raw = value[key]
    // Core's PreferenceValue only deserializes JSON booleans, integers and
    // strings; any other JSON type fails at the schema layer.
    if (typeof raw !== 'boolean' && typeof raw !== 'string' && !(typeof raw === 'number' && Number.isInteger(raw))) {
      fail('invalid_field', field, 'preference must be a boolean, integer or string')
    }
    if ((PREFERENCE_STRINGS as readonly string[]).includes(key)) {
      if (typeof raw !== 'string' || !PREFERENCE_VALUE_RE.test(raw)) {
        fail('invalid_preference', field, 'preference must be 1..=32 letters, digits, "_" or "-"')
      }
      ;(preferences as Record<string, unknown>)[key] = raw
    } else if ((PREFERENCE_BOOLS as readonly string[]).includes(key)) {
      if (typeof raw !== 'boolean') fail('invalid_preference', field, 'preference must be a boolean')
      ;(preferences as Record<string, unknown>)[key] = raw
    } else if ((PREFERENCE_NUMBERS as readonly string[]).includes(key)) {
      if (typeof raw !== 'number' || raw < 0 || raw > 100) {
        fail('invalid_preference', field, 'watchVolume must be an integer between 0 and 100')
      }
      preferences.watchVolume = raw
    }
  }
  return preferences
}

function validateValue(input: Record<string, unknown>): Workspace {
  checkKeys(input, ['schema', 'host', 'experiences', 'layout', 'preferences'], '')
  if (!('schema' in input)) fail('missing_field', 'schema', 'schema is required')
  if (typeof input.schema !== 'string') fail('invalid_field', 'schema', 'schema must be a string')
  if (input.schema !== WORKSPACE_SCHEMA) {
    fail('schema_unsupported', 'schema', `expected ${WORKSPACE_SCHEMA}, found ${JSON.stringify(input.schema)}`)
  }
  if (!('host' in input)) fail('missing_field', 'host', 'host is required')
  const host = validateHost(input.host, 'host')
  if (!('experiences' in input)) fail('missing_field', 'experiences', 'experiences is required')
  if (!Array.isArray(input.experiences)) fail('invalid_field', 'experiences', 'experiences must be an array')
  if (input.experiences.length > MAX_WORKSPACE_EXPERIENCES) {
    fail('limit_exceeded', 'experiences', `more than ${MAX_WORKSPACE_EXPERIENCES} experiences`)
  }
  const seen = new Set<string>()
  let mains = 0
  const experiences = (input.experiences as unknown[]).map((item, index) => {
    const experience = validateExperience(item, `experiences[${index}]`)
    const key = `${experience.id}@${experience.version}`
    if (seen.has(key)) fail('duplicate_experience', `experiences[${index}]`, `duplicate experience ${key}`)
    seen.add(key)
    if (experience.main) mains += 1
    return experience
  })
  experiences.sort((left, right) => {
    if (left.id !== right.id) return left.id < right.id ? -1 : 1
    return left.version < right.version ? -1 : left.version > right.version ? 1 : 0
  })
  if (mains > 1) fail('multiple_main', 'experiences', 'at most one experience may be marked main')
  const workspace: Workspace = { schema: WORKSPACE_SCHEMA, host, experiences }
  if (!isAbsent(input.layout)) workspace.layout = validateLayout(input.layout, 'layout')
  if (!isAbsent(input.preferences)) {
    const preferences = validatePreferences(input.preferences, 'preferences')
    if (Object.keys(preferences).length > 0) workspace.preferences = preferences
  }
  return workspace
}

/**
 * Parse and validate a workspace from JSON text or an already parsed value.
 * Pure: no state, no I/O, no side effects. The result is canonical (experiences
 * and tabs sorted, defaults filled in), matching Core's `validate_workspace`.
 */
export function parseWorkspace(input: string | unknown): WorkspaceParseResult {
  try {
    let value: unknown
    if (typeof input === 'string') {
      if (byteLength(input) > MAX_WORKSPACE_BYTES) {
        fail('limit_exceeded', 'workspace', `workspace is ${byteLength(input)} bytes; the limit is ${MAX_WORKSPACE_BYTES}`)
      }
      try {
        value = JSON.parse(input)
      } catch {
        fail('json_invalid', '', 'workspace is not valid JSON')
      }
    } else {
      let serialized: string
      try {
        serialized = JSON.stringify(input)
      } catch {
        fail('json_invalid', '', 'workspace cannot be serialised')
      }
      if (serialized === undefined) fail('json_invalid', '', 'workspace is not a JSON value')
      if (byteLength(serialized) > MAX_WORKSPACE_BYTES) {
        fail('limit_exceeded', 'workspace', `workspace is ${byteLength(serialized)} bytes; the limit is ${MAX_WORKSPACE_BYTES}`)
      }
      // Round-trip so the validator sees exactly what a reader would: no
      // undefined properties, no prototypes, no functions.
      value = JSON.parse(serialized)
    }
    if (!isRecord(value)) fail('json_invalid', '', 'a workspace document must be a JSON object')
    scanForbidden(value, '', 0)
    return { ok: true, value: validateValue(value) }
  } catch (error) {
    if (error instanceof ValidationError) {
      return {
        ok: false,
        error: {
          code: error.code,
          ...(error.field ? { field: error.field } : {}),
          message: error.message,
        },
      }
    }
    throw error
  }
}

/** Alias matching Core's `validate_workspace` name. */
export function validateWorkspace(input: string | unknown): WorkspaceParseResult {
  return parseWorkspace(input)
}

// ------------------------------------------------------------------ export --

function sortedPreferences(preferences: WorkspacePreferences): WorkspacePreferences {
  return Object.fromEntries(
    Object.entries(preferences)
      .filter(([, value]) => value !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  ) as WorkspacePreferences
}

/** The canonical JSON object for a workspace (defaults and absent optionals omitted). */
export function workspaceToObject(workspace: Workspace): Record<string, unknown> {
  const host: Record<string, unknown> = { role: workspace.host.role, host_api: workspace.host.host_api }
  if (workspace.host.platform !== undefined) host.platform = workspace.host.platform
  if (workspace.host.arch !== undefined) host.arch = workspace.host.arch
  const experiences = [...workspace.experiences]
    .sort((left, right) => {
      if (left.id !== right.id) return left.id < right.id ? -1 : 1
      return left.version < right.version ? -1 : left.version > right.version ? 1 : 0
    })
    .map(experience => {
      const entry: Record<string, unknown> = {
        id: experience.id,
        version: experience.version,
        digest: experience.digest,
      }
      if (experience.component !== undefined) entry.component = experience.component
      if (experience.main) entry.main = true
      return entry
    })
  const result: Record<string, unknown> = {
    schema: workspace.schema,
    host,
    experiences,
  }
  const layout: Record<string, unknown> = {}
  if (workspace.layout?.startup !== undefined) layout.startup = workspace.layout.startup
  if (workspace.layout?.last_tab !== undefined) layout.last_tab = workspace.layout.last_tab
  if (workspace.layout?.end_policy !== undefined) layout.end_policy = workspace.layout.end_policy
  if (workspace.layout?.tabs && workspace.layout.tabs.length > 0) {
    layout.tabs = [...workspace.layout.tabs]
      .sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0))
      .map(tab => ({ key: tab.key, visible: tab.visible !== false }))
  }
  // Core keeps an explicitly supplied layout even when it is empty (`layout`
  // present as `{}`); only an omitted layout is absent.
  if (workspace.layout !== undefined) result.layout = layout
  if (workspace.preferences && Object.keys(workspace.preferences).length > 0) {
    result.preferences = sortedPreferences(workspace.preferences)
  }
  return result
}

/** Canonical JSON text for a workspace. */
export function serializeWorkspace(workspace: Workspace, pretty = false): string {
  return JSON.stringify(workspaceToObject(workspace), null, pretty ? 2 : 0)
}

export interface WorkspaceExportOptions {
  /** Tab keys in display order, when the caller knows the composed bar. */
  tabs?: string[]
  /** Already-resolved host preferences (language, theme, player toggles). */
  preferences?: WorkspacePreferences
  arch?: WorkspaceArch
  platform?: WorkspacePlatform
  hostApi?: string
}

function exportableRecord(record: InstallRecord): boolean {
  if (!validWorkspaceId(record.id) || !validWorkspaceVersion(record.version)) return false
  if (!validWorkspaceDigest(record.digest)) return false
  if (record.format === 'localreel.package') {
    // A unified install is only meaningful with the component that was chosen.
    return typeof record.component === 'string' && validWorkspaceId(record.component)
  }
  return true
}

/**
 * Export this account's chosen experiences as a portable workspace.
 *
 * Only public refs, layout and whitelisted preferences leave the device:
 * `serverId`, `userId`, `deviceId`, the connection token, grants, paths and
 * media state are never read into the result.
 */
export function exportWorkspace(
  account: AccountState,
  options: WorkspaceExportOptions = {},
): Workspace {
  const experiences: WorkspaceExperience[] = Object.values(account.installed)
    .filter(exportableRecord)
    .sort((left, right) => {
      if (left.id !== right.id) return left.id < right.id ? -1 : 1
      return left.version < right.version ? -1 : left.version > right.version ? 1 : 0
    })
    .map(record => {
      const experience: WorkspaceExperience = {
        id: record.id,
        version: record.version,
        digest: record.digest,
        main: account.mainExperience === record.id,
      }
      if (record.format === 'localreel.package' && record.component) experience.component = record.component
      return experience
    })

  const layout: WorkspaceLayout = {}
  if (account.startup && (STARTUPS as readonly string[]).includes(account.startup)) {
    layout.startup = account.startup as WorkspaceStartup
  }
  if (account.lastTab && KEY_RE.test(account.lastTab)) layout.last_tab = account.lastTab
  if (account.endPolicy && (END_POLICIES as readonly string[]).includes(account.endPolicy)) {
    layout.end_policy = account.endPolicy as WorkspaceEndPolicy
  }
  const tabs = [...new Set(options.tabs ?? [])].filter(key => KEY_RE.test(key)).sort()
  if (tabs.length > 0) layout.tabs = tabs.map(key => ({ key, visible: true }))

  const host: WorkspaceHost = {
    role: 'android',
    host_api: options.hostApi ?? HOST_API,
    platform: options.platform ?? 'android',
    arch: options.arch ?? 'arm64',
  }
  const workspace: Workspace = { schema: WORKSPACE_SCHEMA, host, experiences }
  if (Object.keys(layout).length > 0) workspace.layout = layout
  if (options.preferences && Object.keys(options.preferences).length > 0) {
    const checked = parseWorkspace({
      ...workspaceToObject(workspace),
      preferences: options.preferences,
    })
    if (checked.ok && checked.value.preferences) workspace.preferences = checked.value.preferences
  }
  return workspace
}

// ------------------------------------------------------------- import preview --

/** One package as the import preview sees it: identity plus host-compatible component ids. */
export interface WorkspacePackageRef {
  id: string
  version: string
  digest: string
  components: string[]
}

/** Core's name for the same snapshot input. */
export type WorkspaceAvailable = WorkspacePackageRef

export interface WorkspaceImportOptions {
  catalog: WorkspacePackageRef[]
  installed: WorkspacePackageRef[]
}

interface ImportedItem {
  id: string
  version: string
  digest: string
  component?: string
  main: boolean
}

export interface WorkspaceResolvedItem extends ImportedItem {
  installed: boolean
}

export interface WorkspaceIncompatibleItem extends ImportedItem {
  reason: 'component_unavailable' | 'no_compatible_component'
}

export interface WorkspaceDigestMismatch {
  id: string
  version: string
  component?: string
  main: boolean
  expected_digest: string
  actual_digest: string
}

export interface WorkspaceImportPreview {
  schema: string
  host: WorkspaceHost
  resolved: WorkspaceResolvedItem[]
  missing: ImportedItem[]
  incompatible: WorkspaceIncompatibleItem[]
  digest_mismatch: WorkspaceDigestMismatch[]
  main_missing: boolean
}

function refBase(ref: WorkspaceExperience): ImportedItem {
  // Same field order as Core's `WorkspaceRefView`, so a serialized preview is
  // byte-identical too when the content matches.
  return {
    id: ref.id,
    version: ref.version,
    digest: ref.digest,
    ...(ref.component !== undefined ? { component: ref.component } : {}),
    main: ref.main,
  }
}

function componentProblem(
  ref: WorkspaceExperience,
  components: string[],
): WorkspaceIncompatibleItem['reason'] | null {
  if (ref.component !== undefined) {
    return components.includes(ref.component) ? null : 'component_unavailable'
  }
  return components.length === 0 ? 'no_compatible_component' : null
}

function matchingDigest(
  refs: WorkspacePackageRef[],
  ref: WorkspaceExperience,
): WorkspacePackageRef | undefined {
  return refs.find(
    item =>
      item.id === ref.id &&
      item.version === ref.version &&
      item.digest.toLowerCase() === ref.digest.toLowerCase(),
  )
}

function sameVersion(
  refs: WorkspacePackageRef[],
  ref: WorkspaceExperience,
): WorkspacePackageRef | undefined {
  return refs.find(item => item.id === ref.id && item.version === ref.version)
}

/**
 * Preview importing a workspace against what the server offers and what this
 * device already installed. Nothing is installed and no permission is granted;
 * the result only says which refs resolve, which are missing, incompatible or
 * have a different digest, and whether the declared main experience would be
 * available. The shape mirrors Core's `workspace_import_preview`.
 */
export function planWorkspaceImport(
  workspace: Workspace,
  options: WorkspaceImportOptions,
): WorkspaceImportPreview {
  const resolved: WorkspaceResolvedItem[] = []
  const missing: ImportedItem[] = []
  const incompatible: WorkspaceIncompatibleItem[] = []
  const digestMismatch: WorkspaceDigestMismatch[] = []
  const catalog = options.catalog ?? []
  const installed = options.installed ?? []

  for (const ref of workspace.experiences) {
    const base = refBase(ref)
    // Core's matching order: an installed copy with the pinned digest wins,
    // then an offered copy with the pinned digest. Only when neither exists
    // does a same-version/other-digest entry become a mismatch.
    const installedMatch = matchingDigest(installed, ref)
    const catalogMatch = matchingDigest(catalog, ref)
    const match = installedMatch ?? catalogMatch
    if (!match) {
      const other = sameVersion(installed, ref) ?? sameVersion(catalog, ref)
      if (other) {
        digestMismatch.push({
          id: ref.id,
          version: ref.version,
          ...(ref.component !== undefined ? { component: ref.component } : {}),
          main: ref.main,
          expected_digest: ref.digest,
          actual_digest: other.digest,
        })
      } else {
        missing.push(base)
      }
      continue
    }
    const problem = componentProblem(ref, match.components ?? [])
    if (problem) {
      incompatible.push({ ...base, reason: problem })
      continue
    }
    resolved.push({ ...base, installed: installedMatch !== undefined })
  }

  const mainMissing =
    workspace.experiences.some(ref => ref.main) && !resolved.some(item => item.main)
  return {
    schema: workspace.schema,
    host: workspace.host,
    resolved,
    missing,
    incompatible,
    digest_mismatch: digestMismatch,
    main_missing: mainMissing,
  }
}

/** Alias matching Core's `workspace_import_preview` name. */
export const workspaceImportPreview = planWorkspaceImport

/** Catalog refs for workspace import: legacy packages expose their id; unified ones the chosen component. */
export function workspaceCatalogRefs(entries: CatalogEntry[]): WorkspacePackageRef[] {
  const refs: WorkspacePackageRef[] = []
  for (const entry of entries) {
    if (entry.status !== 'published') continue
    if (entry.format === 'localreel.package') {
      // The Android rule allows one selected declarative component; a package
      // without one is not compatible with this host.
      refs.push({
        id: entry.id,
        version: entry.version,
        digest: entry.digest,
        components: entry.component ? [entry.component] : [],
      })
    } else {
      refs.push({ id: entry.id, version: entry.version, digest: entry.digest, components: [entry.id] })
    }
  }
  return refs
}

/** Installed refs for workspace import, read from this device's records only. */
export function workspaceInstalledRefs(account: AccountState): WorkspacePackageRef[] {
  return Object.values(account.installed).map(record => ({
    id: record.id,
    version: record.version,
    digest: record.digest,
    components: [record.component ?? record.document.id],
  }))
}

// --------------------------------------------------------------------- apply --

export interface WorkspaceApplyOptions {
  /** Tab keys the host currently has, so layout can avoid pointing at a missing tab. */
  availableTabs?: string[]
}

export interface WorkspaceApplyResult {
  state: ExtensionState
  changed: boolean
  applied: {
    main: string | null
    startup: string | null
    lastTab: string | null
    endPolicy: string | null
    tabs: WorkspaceTab[]
    preferences: WorkspacePreferences
  }
  /** Stable reasons an import could not be applied (for example `main_unavailable`). */
  refused: string[]
  /** Non-fatal notes about parts left for the host (T20): layout tabs and preferences. */
  notes: string[]
}

function matchesInstalled(account: AccountState, ref: WorkspaceExperience): boolean {
  const record = account.installed[ref.id]
  if (
    !record ||
    record.version !== ref.version ||
    record.digest.toLowerCase() !== ref.digest.toLowerCase()
  ) {
    return false
  }
  if (ref.component !== undefined) {
    const installedComponent = record.component ?? record.document.id
    if (installedComponent !== ref.component) return false
  }
  if (record.format === 'localreel.package' && ref.component === undefined) return false
  return true
}

const PORTABLE_STARTUPS = new Set(['discover', 'library', 'continue', 'last'])

/**
 * Apply a workspace to this account, only where the references are already
 * installed with matching digests.
 *
 * - Never installs a package and never writes a grant or permission.
 * - Sets the main experience only when the workspace's main ref is installed
 *   with the exact digest (and component); otherwise the account returns to the
 *   default interface and the refusal is reported.
 * - Applies start page / last tab / end policy; tabs and host preferences are
 *   returned to the caller (`applied`) for the host to consume in T20.
 * - Leaves every install record, grant, other account/device and safe-boot flag
 *   untouched.
 */
export function applyWorkspace(
  current: ExtensionState,
  key: string,
  workspace: Workspace,
  preview: WorkspaceImportPreview,
  options: WorkspaceApplyOptions = {},
): WorkspaceApplyResult {
  const account = accountOf(current, key)
  const refused: string[] = []
  const notes: string[] = []
  const tabs = workspace.layout?.tabs ?? []
  const preferences = workspace.preferences ?? {}
  const unchanged: WorkspaceApplyResult = {
    state: current,
    changed: false,
    applied: {
      main: account.mainExperience,
      startup: account.startup,
      lastTab: account.lastTab ?? null,
      endPolicy: account.endPolicy,
      tabs,
      preferences,
    },
    refused,
    notes,
  }
  if (workspace.host.role !== 'android') {
    refused.push('host_mismatch')
    return unchanged
  }
  if (
    workspace.host.platform !== undefined &&
    workspace.host.platform !== 'android'
  ) {
    refused.push('host_mismatch')
    return unchanged
  }

  const next: AccountState = { ...account, installed: account.installed, ignored: account.ignored }
  let changed = false
  const setField = <K extends 'mainExperience' | 'startup' | 'lastTab' | 'endPolicy'>(
    field: K,
    value: AccountState[K],
  ) => {
    if (account[field] === value) return
    ;(next as unknown as Record<string, unknown>)[field] = value
    changed = true
  }

  const mainRef = workspace.experiences.find(ref => ref.main)
  if (mainRef) {
    if (matchesInstalled(account, mainRef)) {
      setField('mainExperience', mainRef.id)
    } else {
      const previewKey = `${mainRef.id}@${mainRef.version}`
      const mismatch = preview.digest_mismatch.some(item => `${item.id}@${item.version}` === previewKey)
      const incompatible = preview.incompatible.some(item => `${item.id}@${item.version}` === previewKey)
      const missing = preview.missing.some(item => `${item.id}@${item.version}` === previewKey)
      notes.push(
        mismatch
          ? 'main_digest_mismatch'
          : incompatible
            ? 'main_incompatible'
            : missing
              ? 'main_missing'
              : 'main_not_installed',
      )
      if (mainRef.id !== account.mainExperience || account.mainExperience !== null) {
        setField('mainExperience', null)
      }
    }
  }

  const layout = workspace.layout
  if (layout?.startup !== undefined) {
    if (layout.startup === 'page') {
      notes.push('startup_page_unsupported')
    } else if (
      options.availableTabs &&
      !PORTABLE_STARTUPS.has(layout.startup) &&
      !options.availableTabs.includes(layout.startup)
    ) {
      notes.push('startup_unavailable')
      setField('startup', null)
    } else {
      setField('startup', layout.startup)
    }
  }
  if (layout?.last_tab !== undefined) {
    if (options.availableTabs && !options.availableTabs.includes(layout.last_tab)) {
      notes.push('last_tab_unavailable')
      setField('lastTab', null)
    } else {
      setField('lastTab', layout.last_tab)
    }
  }
  if (layout?.end_policy !== undefined) setField('endPolicy', layout.end_policy)
  if (tabs.length > 0) notes.push('tabs_for_host')
  if (Object.keys(preferences).length > 0) notes.push('preferences_for_host')

  const state = changed
    ? { ...current, accounts: { ...current.accounts, [key]: next } }
    : current
  return {
    state,
    changed,
    applied: {
      main: next.mainExperience,
      startup: next.startup,
      lastTab: next.lastTab ?? null,
      endPolicy: next.endPolicy,
      tabs,
      preferences,
    },
    refused,
    notes,
  }
}

/** Empty account helper for callers previewing/exporting before any install. */
export function emptyWorkspaceAccount(): AccountState {
  return emptyAccount()
}

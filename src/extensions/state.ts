import type { ExperienceDocument } from './schema.ts'

/**
 * Device install state: what this phone installed, from which server, for whom.
 *
 * Nothing here is shared between phones. The server publishes what exists; each
 * phone keeps its own answer, keyed by server instance and account, so account A
 * on phone A does not leak an install into account B on phone B. The document a
 * package installs is cached beside the record: that is what lets a phone start
 * with no network and still draw the experience it already installed.
 */

export const STATE_VERSION = 1

export interface InstallRecord {
  id: string
  version: string
  digest: string
  installedAt: number
  capabilities?: string[]
  grants?: string[]
  /** The version this install replaced, so a failed update can go back. */
  previous?: { version: string; digest: string }
  /**
   * Unified `.lrplug` installs only: package format, the selected declarative
   * component (its document carries the component id, not the package id) and
   * the publisher the catalogue named. Legacy records leave these unset.
   */
  format?: string
  component?: string
  publisher?: string | null
  /** Capability names the unified component provides to other packages. */
  provides?: string[]
  /** Legacy package dependencies, kept so a missing dependency can be detected offline. */
  requires?: Array<{ id: string; range: string }>
  /** Legacy package conflicts, kept for the same reason. */
  conflicts?: string[]
  document: ExperienceDocument
}

export interface AccountState {
  installed: Record<string, InstallRecord>
  /** `${id}@${version}` → when the person chose to ignore that version. */
  ignored: Record<string, number>
  /** The package that owns the tab bar, or null for the pure client. */
  mainExperience: string | null
  /** `discover` | `library` | `continue` | `last`, chosen by the person. */
  lastTab?: string | null
  startup: string | null
  /** `nextEpisode` | `nextWork` | `loop` | `pause`. */
  endPolicy: string | null
  /** The revision this device has seen, for catching up after being offline. */
  revision: number
  /**
   * Host-level safe boot: skip optional experiences and draw the default
   * interface, while keeping every install, grant and cached document. It is
   * independent of "restore pure", which removes installs.
   */
  safeBoot: boolean
}

export interface ExtensionState {
  version: number
  deviceId: string
  /** Base URL → the server instance id the last catalog reported. */
  servers: Record<string, string>
  /** `${serverId}|${userId}` → that account's state on this phone. */
  accounts: Record<string, AccountState>
}

export function emptyAccount(): AccountState {
  return {
    installed: {},
    ignored: {},
    mainExperience: null,
    startup: null,
    endPolicy: null,
    revision: 0,
    safeBoot: false,
  }
}

export function emptyState(deviceId: string): ExtensionState {
  return { version: STATE_VERSION, deviceId, servers: {}, accounts: {} }
}

export function accountKey(serverId: string, userId: number | string): string {
  return `${serverId}|${userId}`
}

export function ignoredKey(id: string, version: string): string {
  return `${id}@${version}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeRecord(value: unknown): InstallRecord | null {
  if (!isRecord(value)) return null
  if (typeof value.id !== 'string' || typeof value.version !== 'string') return null
  if (typeof value.digest !== 'string') return null
  const document = value.document
  if (!isRecord(document) || typeof document.id !== 'string') return null
  const previous =
    isRecord(value.previous) &&
    typeof value.previous.version === 'string' &&
    typeof value.previous.digest === 'string'
      ? { version: value.previous.version, digest: value.previous.digest }
      : undefined
  const record: InstallRecord = {
    id: value.id,
    version: value.version,
    digest: value.digest,
    capabilities: Array.isArray(value.capabilities) ? value.capabilities.filter(v => typeof v === 'string') : [],
    grants: Array.isArray(value.grants) ? value.grants.filter(v => typeof v === 'string') : [],
    installedAt: typeof value.installedAt === 'number' ? value.installedAt : 0,
    previous,
    document: document as unknown as ExperienceDocument,
  }
  // New optional fields are only attached when present, so old records keep
  // exactly the shape they had before unified packages existed.
  if (typeof value.format === 'string' && value.format) record.format = value.format
  if (typeof value.component === 'string' && value.component) record.component = value.component
  if (typeof value.publisher === 'string') record.publisher = value.publisher
  else if (value.publisher === null) record.publisher = null
  if (Array.isArray(value.provides)) {
    record.provides = value.provides.filter((item): item is string => typeof item === 'string')
  }
  if (Array.isArray(value.requires)) {
    record.requires = value.requires.flatMap(item => {
      if (!isRecord(item)) return []
      if (typeof item.id !== 'string' || typeof item.range !== 'string') return []
      return [{ id: item.id, range: item.range }]
    })
  }
  if (Array.isArray(value.conflicts)) {
    record.conflicts = value.conflicts.filter((item): item is string => typeof item === 'string')
  }
  return record
}

export function normalizeAccount(value: unknown): AccountState {
  const source = isRecord(value) ? value : {}
  const installed: Record<string, InstallRecord> = {}
  if (isRecord(source.installed)) {
    for (const [id, record] of Object.entries(source.installed)) {
      const normalized = normalizeRecord(record)
      // A record whose document did not survive is dropped rather than kept as a
      // half-installed package the renderer would then fail on.
      if (normalized && normalized.id === id) installed[id] = normalized
    }
  }
  const ignored: Record<string, number> = {}
  if (isRecord(source.ignored)) {
    for (const [key, at] of Object.entries(source.ignored)) {
      if (typeof at === 'number' && Number.isFinite(at)) ignored[key] = at
    }
  }
  return {
    installed,
    ignored,
    mainExperience: typeof source.mainExperience === 'string' ? source.mainExperience : null,
    lastTab: typeof source.lastTab === 'string' ? source.lastTab : null,
    startup: typeof source.startup === 'string' ? source.startup : null,
    endPolicy: typeof source.endPolicy === 'string' ? source.endPolicy : null,
    revision: typeof source.revision === 'number' && source.revision >= 0 ? source.revision : 0,
    safeBoot: source.safeBoot === true,
  }
}

/** Read a stored blob, keeping every account that can still be understood. */
export function normalizeState(value: unknown, fallbackDeviceId: string): ExtensionState {
  const source = isRecord(value) ? value : {}
  const deviceId =
    typeof source.deviceId === 'string' && source.deviceId.length >= 8
      ? source.deviceId
      : fallbackDeviceId
  const accounts: Record<string, AccountState> = {}
  if (isRecord(source.accounts)) {
    for (const [key, account] of Object.entries(source.accounts)) {
      accounts[key] = normalizeAccount(account)
    }
  }
  const servers: Record<string, string> = {}
  if (isRecord(source.servers)) {
    for (const [baseUrl, id] of Object.entries(source.servers)) {
      if (typeof id === 'string' && id.length > 0) servers[baseUrl] = id
    }
  }
  return { version: STATE_VERSION, deviceId, servers, accounts }
}

export function accountOf(state: ExtensionState, key: string): AccountState {
  return state.accounts[key] ?? emptyAccount()
}

type ReleaseIdentity = { id: string; version: string; digest: string }

/** Check the raw catalog, including first installs without a local record.
 * A server restore may reuse a revision number, so check the actual artifacts. */
export function stillOffered(
  requested: readonly ReleaseIdentity[],
  offered: readonly (ReleaseIdentity & { status?: string })[],
  withdrawn: readonly { id: string; version: string }[],
): boolean {
  return requested.every(pkg =>
    !withdrawn.some(item => item.id === pkg.id && item.version === pkg.version) &&
    offered.some(item => item.id === pkg.id && item.version === pkg.version &&
      item.digest === pkg.digest && (item.status === undefined || item.status === 'published')),
  )
}

/** Install records are immutable. Recheck every requested member inside the
 * serialized write so a late download cannot undo a more recent user action. */
export function installationStillCurrent(
  before: AccountState,
  latest: AccountState,
  requested: readonly { id: string }[],
): boolean {
  return requested.every(({ id }) => before.installed[id] === latest.installed[id])
}

/** The account with a new record, without mutating the input. */
export function withInstall(
  state: ExtensionState,
  key: string,
  record: InstallRecord,
): ExtensionState {
  const account = accountOf(state, key)
  return {
    ...state,
    accounts: {
      ...state.accounts,
      [key]: {
        ...account,
        installed: { ...account.installed, [record.id]: record },
      },
    },
  }
}

/**
 * Apply a whole set of records in one step.
 *
 * A bundle installs its members as one transaction: the caller collects every
 * verified record first and commits them together. If the third download fails,
 * this function is never called, so the account keeps exactly the packages it
 * had before instead of half a navigation bar.
 */
export function withInstalls(
  state: ExtensionState,
  key: string,
  records: InstallRecord[],
): ExtensionState {
  if (records.length === 0) return state
  const account = accountOf(state, key)
  const installed = { ...account.installed }
  for (const record of records) installed[record.id] = record
  return {
    ...state,
    accounts: {
      ...state.accounts,
      [key]: { ...account, installed },
    },
  }
}

export function withRemoved(state: ExtensionState, key: string, id: string): ExtensionState {
  const account = accountOf(state, key)
  const installed = { ...account.installed }
  delete installed[id]
  return {
    ...state,
    accounts: {
      ...state.accounts,
      [key]: {
        ...account,
        installed,
        // Removing the owning experience must not leave the bar pointing at it.
        mainExperience: account.mainExperience === id ? null : account.mainExperience,
      },
    },
  }
}

/** Revoke this device's permission grants while keeping the installed package data. */
export function withRevokedGrants(state: ExtensionState, key: string, id: string): ExtensionState {
  const account = accountOf(state, key)
  const record = account.installed[id]
  if (!record?.grants?.length) return state
  return {
    ...state,
    accounts: {
      ...state.accounts,
      [key]: {
        ...account,
        installed: {
          ...account.installed,
          [id]: { ...record, grants: [] },
        },
      },
    },
  }
}

export function withIgnored(
  state: ExtensionState,
  key: string,
  id: string,
  version: string,
  at: number,
): ExtensionState {
  const account = accountOf(state, key)
  return {
    ...state,
    accounts: {
      ...state.accounts,
      [key]: {
        ...account,
        ignored: { ...account.ignored, [ignoredKey(id, version)]: at },
      },
    },
  }
}

/**
 * Apply server withdrawals to one account.
 *
 * A version the server retracted stops being offered: the matching install
 * record is removed (and the bar falls back if it was the main experience).
 * Nothing else is touched — other versions, other packages, other accounts or
 * devices, media and history are all outside this state. This is the exact
 * operation the refresh path performs for `withdrawn` and `unified_withdrawn`.
 */
export function withWithdrawals(
  state: ExtensionState,
  key: string,
  withdrawn: Array<{ id: string; version: string }>,
): ExtensionState {
  let updated = state
  for (const item of withdrawn) {
    if (updated.accounts[key]?.installed[item.id]?.version === item.version) {
      updated = withRemoved(updated, key, item.id)
    }
  }
  return updated
}

export function isIgnored(account: AccountState, id: string, version: string): boolean {
  return account.ignored[ignoredKey(id, version)] !== undefined
}

export function withMainExperience(
  state: ExtensionState,
  key: string,
  id: string | null,
): ExtensionState {
  const account = accountOf(state, key)
  return {
    ...state,
    accounts: { ...state.accounts, [key]: { ...account, mainExperience: id } },
  }
}

/**
 * Enter or leave host-level safe boot.
 *
 * Nothing else changes: installs, grants, cached documents and layout
 * preferences stay exactly as they were. Exiting does not revive a broken main
 * experience; if the selected package is still unavailable the resolver keeps
 * the default interface until it is repaired.
 */
export function withSafeBoot(
  state: ExtensionState,
  key: string,
  active: boolean,
): ExtensionState {
  const account = accountOf(state, key)
  if (account.safeBoot === active) return state
  return {
    ...state,
    accounts: { ...state.accounts, [key]: { ...account, safeBoot: active } },
  }
}

export function withPreference(
  state: ExtensionState,
  key: string,
  patch: { lastTab?: string | null; startup?: string | null; endPolicy?: string | null },
): ExtensionState {
  const account = accountOf(state, key)
  return {
    ...state,
    accounts: {
      ...state.accounts,
      [key]: {
        ...account,
        lastTab: patch.lastTab === undefined ? account.lastTab : patch.lastTab,
        startup: patch.startup === undefined ? account.startup : patch.startup,
        endPolicy: patch.endPolicy === undefined ? account.endPolicy : patch.endPolicy,
      },
    },
  }
}

export function withRevision(state: ExtensionState, key: string, revision: number): ExtensionState {
  const account = accountOf(state, key)
  if (account.revision >= revision) return state
  return {
    ...state,
    accounts: { ...state.accounts, [key]: { ...account, revision } },
  }
}

/** Remember which server instance a base URL turned out to be. */
export function withServer(state: ExtensionState, baseUrl: string, serverId: string): ExtensionState {
  if (state.servers[baseUrl] === serverId) return state
  return { ...state, servers: { ...state.servers, [baseUrl]: serverId } }
}

/**
 * What the install flow should do with one catalog entry.
 *
 * The answer is a decision, not an action: the caller downloads and installs.
 * Keeping it pure is what makes the "A installs, B ignores" behaviour testable
 * without a server.
 */
export type InstallVerdict =
  | { action: 'install'; reason: 'new' }
  | { action: 'update'; from: string; reason: 'newer' }
  | { action: 'rollback'; from: string; to: string; reason: 'server-rolled-back' }
  | { action: 'none'; reason: 'installed' | 'ignored' | 'incompatible' | 'withdrawn' }

export function compareVersions(a: string, b: string): number {
  const parse = (raw: string): number[] => {
    const core = raw.split('-')[0] ?? ''
    return core.split('.').map(part => Number(part) || 0)
  }
  const left = parse(a)
  const right = parse(b)
  for (let index = 0; index < 3; index += 1) {
    const delta = (left[index] ?? 0) - (right[index] ?? 0)
    if (delta !== 0) return delta
  }
  // A release outranks its pre-release.
  const aPre = a.includes('-')
  const bPre = b.includes('-')
  if (aPre !== bPre) return aPre ? -1 : 1
  return 0
}

type CatalogVersion = { id: string; version: string; status: string; incompatible?: string }

/** Select one eligible release per package before comparing to the installed
 * version. An archived version alongside the current release is not a rollback. */
export function catalogChoices<T extends CatalogVersion>(entries: readonly T[], account?: AccountState): T[] {
  const best = new Map<string, T>()
  const stillPublished = new Set<string>()
  for (const entry of entries) {
    if (entry.status !== 'published') continue
    if (account?.installed[entry.id]?.version === entry.version) stillPublished.add(entry.id)
    if (entry.incompatible) continue
    const previous = best.get(entry.id)
    if (!previous || compareVersions(entry.version, previous.version) > 0) best.set(entry.id, entry)
  }
  return [...best.values()].filter(entry => {
    // A transient preview error does not withdraw the installed version.
    const installed = account?.installed[entry.id]
    return !installed || !stillPublished.has(entry.id) || compareVersions(entry.version, installed.version) >= 0
  })
}

/** Device actions and grants belong to the installed artifact only. */
export function installedForEntry(
  account: AccountState,
  entry: { id: string; version: string; digest: string },
): InstallRecord | undefined {
  const record = account.installed[entry.id]
  return record?.version === entry.version && record.digest === entry.digest ? record : undefined
}

export function verdictFor(
  account: AccountState,
  entry: {
    id: string
    version: string
    status: string
    incompatible?: string
  },
): InstallVerdict {
  if (entry.status !== 'published') return { action: 'none', reason: 'withdrawn' }
  if (entry.incompatible) return { action: 'none', reason: 'incompatible' }
  if (isIgnored(account, entry.id, entry.version)) {
    return { action: 'none', reason: 'ignored' }
  }
  const installed = account.installed[entry.id]
  if (!installed) return { action: 'install', reason: 'new' }
  const delta = compareVersions(entry.version, installed.version)
  if (delta > 0) return { action: 'update', from: installed.version, reason: 'newer' }
  if (delta < 0) {
    // The server moved back to an older version on purpose; the phone follows
    // rather than keeping a build the operator withdrew.
    return { action: 'rollback', from: installed.version, to: entry.version, reason: 'server-rolled-back' }
  }
  return { action: 'none', reason: 'installed' }
}

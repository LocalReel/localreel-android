import { rangeMatches } from './schema.ts'
import type { InstalledDoc } from './navigation.ts'
import type { CatalogEntry } from './api.ts'
import type { AccountState, InstallRecord } from './state.ts'

/**
 * Host-level safe boot and the "does this package still work here?" question.
 *
 * Safe boot never uninstalls, re-grants or deletes anything. It makes the
 * optional experiences inactive for composition and hands the host its default
 * tabs back, so the extension centre and the recovery entry stay reachable and
 * the person can repair or remove the broken package. The default host tabs,
 * the extension centre and the "restore pure" action are host properties; none
 * of them are supplied by a package.
 *
 * Two ways in:
 *  - explicit: the person turns safe boot on (`account.safeBoot`);
 *  - automatic: the chosen main experience is missing, unreadable, refused by
 *    the server, or has lost a required dependency. The default interface is
 *    then used instead of guessing which half of the bar still works.
 *
 * Leaving safe boot clears only the explicit flag. A still-broken main
 * experience keeps the default interface until it is actually repaired.
 */

export type SafeBootReason =
  | 'explicit'
  | 'main_missing'
  | 'main_corrupt'
  | 'main_unavailable'
  | 'main_dependency_missing'

export interface DroppedRecord {
  id: string
  version: string
  reason: 'document_invalid' | 'unavailable' | 'dependency_missing'
  detail?: string
}

export interface HostView {
  /** Optional experiences are skipped for composition. */
  safeBoot: boolean
  reason: SafeBootReason | null
  /** Installed packages excluded from composition, with a stable reason. */
  dropped: DroppedRecord[]
  /** The documents the host composes from; empty while safe boot is active. */
  docs: InstalledDoc[]
  /** The main experience that will actually own the bar, or null for default tabs. */
  mainId: string | null
}

export interface HostViewOptions {
  /**
   * `${id}@${version}` keys the server currently refuses on this device. The
   * caller builds this with `incompatibleKeys`, which excludes transient
   * preview failures.
   */
  incompatibleKeys?: Iterable<string>
  /**
   * `${id}@${version}` → package dependencies declared by the catalogue. This
   * fills in records installed before dependencies were stored alongside them,
   * so a package whose dependency was removed is still recognised as broken.
   */
  requirementsByPackage?: Record<string, Array<{ id: string; range: string }>>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * A cheap structural check for a cached document. The full schema is enforced
 * at install time; this only catches a record that was truncated or corrupted
 * in storage, so a half-written document cannot reach the renderer.
 */
export function documentHealthy(record: InstallRecord): boolean {
  const document = record.document as unknown
  if (!isObject(document)) return false
  if (document.schema !== 'localreel.experience/v1') return false
  if (typeof document.id !== 'string' || document.id.length === 0) return false
  if (document.pages !== undefined && !isObject(document.pages)) return false
  if (document.tabs !== undefined && !Array.isArray(document.tabs)) return false
  return true
}

function sortedRecords(account: AccountState): InstallRecord[] {
  return Object.values(account.installed).sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  )
}

function recordToDoc(record: InstallRecord): InstalledDoc {
  return {
    id: record.id,
    version: record.version,
    document: record.document,
    capabilities: record.capabilities ?? [],
    grants: record.grants ?? [],
  }
}

/**
 * Resolve what the host should compose, and whether safe boot applies.
 *
 * Pure: it reads the account and returns a view, leaving install records,
 * grants, cached documents and the stored `safeBoot` flag untouched.
 */
export function resolveHostView(
  account: AccountState,
  options: HostViewOptions = {},
): HostView {
  const incompatible = new Set(options.incompatibleKeys ?? [])
  const requirementsByPackage = options.requirementsByPackage ?? {}
  const records = sortedRecords(account)
  const active = new Set(records.map(record => record.id))
  const dropped: DroppedRecord[] = []

  const drop = (record: InstallRecord, reason: DroppedRecord['reason'], detail?: string) => {
    if (!active.delete(record.id)) return
    dropped.push({ id: record.id, version: record.version, reason, ...(detail ? { detail } : {}) })
  }

  for (const record of records) {
    if (!documentHealthy(record)) drop(record, 'document_invalid')
    else if (incompatible.has(`${record.id}@${record.version}`)) drop(record, 'unavailable')
  }

  // A package whose dependency is gone (removed, broken or itself dropped) is
  // inactive. Iterate to a fixpoint so a chain of dependants cannot stay
  // half-active after one broken leaf.
  let changed = true
  while (changed) {
    changed = false
    for (const record of records) {
      if (!active.has(record.id)) continue
      const requirements =
        record.requires ?? requirementsByPackage[`${record.id}@${record.version}`] ?? []
      for (const dependency of requirements) {
        const target = account.installed[dependency.id]
        if (!target || !active.has(dependency.id) || !rangeMatches(dependency.range, target.version)) {
          drop(record, 'dependency_missing', `${dependency.id} ${dependency.range}`)
          changed = true
          break
        }
      }
    }
  }

  const mainId = account.mainExperience
  let reason: SafeBootReason | null = null
  if (account.safeBoot) {
    reason = 'explicit'
  } else if (mainId) {
    const main = account.installed[mainId]
    if (!main) reason = 'main_missing'
    else if (!documentHealthy(main)) reason = 'main_corrupt'
    else if (incompatible.has(`${main.id}@${main.version}`)) reason = 'main_unavailable'
    else if (!active.has(mainId)) reason = 'main_dependency_missing'
  }

  const safeBoot = reason !== null
  const visible = safeBoot ? [] : records.filter(record => active.has(record.id))
  return {
    safeBoot,
    reason,
    dropped,
    docs: visible.map(recordToDoc),
    mainId: safeBoot ? null : mainId,
  }
}

/**
 * The install record allowed to record watch history, or null.
 *
 * Both halves are required: a host capability (`history.write`) and the
 * person's grant (`history.record`). Safe boot, a broken main experience or a
 * missing dependency switches the owner off, which stops both local recording
 * and queued delivery.
 */
export function historyRecordOwner(
  account: AccountState,
  options: HostViewOptions = {},
): InstallRecord | null {
  const view = resolveHostView(account, options)
  if (view.safeBoot) return null
  const visible = new Set(view.docs.map(doc => doc.id))
  return (
    sortedRecords(account).find(
      record =>
        visible.has(record.id) &&
        record.capabilities?.includes('history.write') === true &&
        record.grants?.includes('history.record') === true,
    ) ?? null
  )
}

/** Stable key used to tell whether a history owner changed. */
export function historyOwnerKey(record: InstallRecord | null): string | null {
  return record ? `${record.id}:${record.installedAt}:${record.digest}` : null
}

/** Whether the history page may read for this account. */
export function historyReadAllowed(account: AccountState, options: HostViewOptions = {}): boolean {
  const view = resolveHostView(account, options)
  if (view.safeBoot) return false
  return view.docs.some(
    doc =>
      doc.capabilities?.includes('history.read') === true &&
      doc.grants?.includes('history.record') === true,
  )
}

/**
 * Package dependencies from the current catalogue, keyed by `${id}@${version}`.
 *
 * Used alongside record-stored dependencies so a package installed before T11
 * (whose record has no `requires` field) is still recognised as broken when its
 * dependency is removed. Unified packages resolve dependencies through preview
 * on the server and are skipped here.
 */
export function requirementsByPackage(
  entries: Array<Pick<CatalogEntry, 'id' | 'version' | 'requires' | 'format'>>,
): Record<string, Array<{ id: string; range: string }>> {
  const map: Record<string, Array<{ id: string; range: string }>> = {}
  for (const entry of entries) {
    if (entry.format === 'localreel.package') continue
    if (!Array.isArray(entry.requires) || entry.requires.length === 0) continue
    map[`${entry.id}@${entry.version}`] = entry.requires.map(dep => ({ id: dep.id, range: dep.range }))
  }
  return map
}

/** One-line explanation shared by the Profile and Extension centre safe-boot notices. */
export function safeBootExplanation(reason: SafeBootReason | null, zh: boolean): string {
  switch (reason) {
    case 'explicit':
      return zh ? '由你手动开启。' : 'You turned safe boot on.'
    case 'main_missing':
      return zh ? '选中的主体验记录缺失，已回到默认界面。' : 'The selected main experience is missing, so the default interface is active.'
    case 'main_corrupt':
      return zh ? '选中的主体验记录损坏，已回到默认界面。' : 'The selected main experience is unreadable, so the default interface is active.'
    case 'main_unavailable':
      return zh ? '选中的主体验当前不可用，已回到默认界面。' : 'The selected main experience is unavailable, so the default interface is active.'
    case 'main_dependency_missing':
      return zh ? '主体验缺少必需的依赖，已回到默认界面。' : 'The main experience is missing a required dependency, so the default interface is active.'
    default:
      return ''
  }
}

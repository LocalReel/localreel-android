import type { ExperienceDocument, LocalizedText, Node, Page, ProfileEntry, SettingEntry } from './schema.ts'

/**
 * Composing installed packages into one navigation model.
 *
 * Packages contribute tabs, pages, overlays, gestures, policies and profile
 * entries. The host sorts them by a stable key — order, then package id, then
 * tab key — so two packages that both want "library" produce the same answer on
 * every launch and every phone, and a conflict is reported rather than resolved
 * by whichever finished loading last.
 */

export interface InstalledDoc {
  id: string
  version: string
  document: ExperienceDocument
  /** Capabilities the host granted this package. */
  capabilities?: string[]
  grants?: string[]
}

export interface NavTab {
  key: string
  label: LocalizedText
  icon: string
  page: string
  owner: string
  order: number
}

export interface NavModel {
  mainId: string | null
  tabs: NavTab[]
  /** Page key → the document that owns it. Host pages are not listed. */
  pages: Record<string, { owner: string; page: Page }>
  profile: Array<ProfileEntry & { owner: string }>
  settings: Array<SettingEntry & { owner: string }>
  playerOverlay: Array<{ owner: string; node: Node }>
  playerInline: Array<{ owner: string; node: Node }>
  gestures: ExperienceDocument['gestures']
  endPolicy: ExperienceDocument['endPolicy']
  discovery: { strategy?: string; scope?: string; page_size?: number }
  sorts: Array<{ owner: string; field: string; direction: string; key: string; label: LocalizedText }>
  conflicts: string[]
}

/** Pages the host draws itself; a package may point a tab at one. */
export const HOST_PAGES = new Set(['library', 'extensions', 'settings', 'profile'])

export interface CompositionContext {
  installedIds: Set<string>
  capabilities: Set<string>
}

function whenSatisfied(
  when: { installed?: string; capability?: string } | undefined,
  context: CompositionContext,
): boolean {
  if (!when) return true
  if (when.installed && !context.installedIds.has(when.installed)) return false
  if (when.capability && !context.capabilities.has(when.capability)) return false
  return true
}

function byStableOrder<T extends { owner: string; key: string; order?: number }>(left: T, right: T): number {
  const order = (left.order ?? 100) - (right.order ?? 100)
  if (order !== 0) return order
  if (left.owner !== right.owner) return left.owner < right.owner ? -1 : 1
  return left.key < right.key ? -1 : left.key === right.key ? 0 : 1
}

export function buildNavigation(
  docs: InstalledDoc[],
  mainId: string | null = null,
  context?: Partial<CompositionContext>,
): NavModel {
  const installedIds = context?.installedIds ?? new Set(docs.map(doc => doc.id))
  const capabilities =
    context?.capabilities ??
    new Set(docs.flatMap(doc => doc.capabilities ?? []))
  const composition: CompositionContext = { installedIds, capabilities }

  const sorted = [...docs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const conflicts: string[] = []
  const pages: NavModel['pages'] = {}
  const tabByKey = new Map<string, NavTab>()

  for (const doc of sorted) {
    for (const [key, page] of Object.entries(doc.document.pages ?? {})) {
      if (HOST_PAGES.has(key)) {
        // A package cannot replace a host page by sharing its key.
        conflicts.push(`page:${key}`)
        continue
      }
      if (pages[key]) {
        conflicts.push(`page:${key}`)
        continue
      }
      pages[key] = { owner: doc.id, page }
    }
    for (const tab of doc.document.tabs ?? []) {
      if (!whenSatisfied(tab.when, composition)) continue
      const existing = tabByKey.get(tab.key)
      if (existing) {
        // Independent layouts can both link to a built-in destination. Only
        // the selected layout may supply its label. Custom routes stay unique.
        if (existing.owner === doc.id || existing.page !== tab.page || !HOST_PAGES.has(tab.page)) {
          conflicts.push(`tab:${tab.key}`)
          continue
        }
        if (doc.id !== mainId) continue
      }
      if (!HOST_PAGES.has(tab.page) && !(tab.page in (doc.document.pages ?? {}))) continue
      tabByKey.set(tab.key, {
        key: tab.key,
        label: tab.label,
        icon: tab.icon,
        page: tab.page,
        owner: doc.id,
        order: tab.order ?? 100,
      })
    }
  }

  let tabs = [...tabByKey.values()].sort(byStableOrder)
  const main = mainId ? sorted.find(doc => doc.id === mainId) ?? null : null
  const declared = main?.document.navigation?.tabs
  if (main && declared && declared.length > 0) {
    const ordered: NavTab[] = []
    for (const key of declared) {
      const tab = tabByKey.get(key)
      if (tab) ordered.push(tab)
      else conflicts.push(`navigation:${key}`)
    }
    tabs = ordered
  }

  const profile: NavModel['profile'] = []
  const profileKeys = new Set<string>()
  const settings: NavModel['settings'] = []
  const settingsKeys = new Set<string>()
  for (const doc of sorted) {
    for (const entry of doc.document.profile ?? []) {
      if (!whenSatisfied(entry.when, composition)) continue
      if (profileKeys.has(entry.key)) {
        conflicts.push(`profile:${entry.key}`)
        continue
      }
      profileKeys.add(entry.key)
      profile.push({ ...entry, owner: doc.id })
    }
    for (const entry of doc.document.settings ?? []) {
      if (settingsKeys.has(entry.key)) {
        conflicts.push(`setting:${entry.key}`)
        continue
      }
      settingsKeys.add(entry.key)
      settings.push({ ...entry, owner: doc.id })
    }
  }
  profile.sort(byStableOrder)

  const playerOverlay: NavModel['playerOverlay'] = []
  const playerInline: NavModel['playerInline'] = []
  for (const doc of sorted) {
    for (const node of doc.document.player?.overlay ?? []) {
      if (whenSatisfied(node.when, composition)) playerOverlay.push({ owner: doc.id, node })
    }
    for (const node of doc.document.player?.inline ?? []) {
      if (whenSatisfied(node.when, composition)) playerInline.push({ owner: doc.id, node })
    }
  }

  // A policy belongs to whichever installed package declares it, in the same
  // stable order as everything else. "First package alphabetically" would lose
  // the end policy whenever a package without one sorted first.
  const gestures =
    (main?.document.gestures ? main : sorted.find(doc => doc.document.gestures))?.document
      .gestures ?? undefined
  const endPolicy =
    (main?.document.endPolicy ? main : sorted.find(doc => doc.document.endPolicy))?.document
      .endPolicy ?? undefined

  const sorts: NavModel['sorts'] = []
  const sortKeys = new Set<string>()
  for (const doc of sorted) {
    for (const rule of doc.document.data?.sort ?? []) {
      if (sortKeys.has(rule.key)) continue
      sortKeys.add(rule.key)
      sorts.push({ ...rule, owner: doc.id })
    }
  }
  const discoveryOwner = sorted.find(doc => doc.document.data?.discovery)?.document.data?.discovery

  return {
    mainId: main ? main.id : null,
    tabs,
    pages,
    profile,
    settings,
    playerOverlay,
    playerInline,
    gestures,
    endPolicy,
    discovery: discoveryOwner ?? {},
    sorts,
    conflicts,
  }
}

/** The pure client's tab bar, used when no experience owns navigation. */
export const PURE_TABS = ['library', 'extensions', 'profile'] as const

/**
 * The host's own tab bar, in order.
 *
 * Used when no package owns the bar and always while safe boot is active: the
 * library, the extension centre (recovery) and "Me" (settings/account) are host
 * property and cannot be taken away by a package.
 */
export const HOST_TABS: NavTab[] = [
  { key: 'library', label: { en: 'Library', zh: '媒体库' }, icon: 'library', page: 'library', owner: 'host', order: 10 },
  { key: 'extensions', label: { en: 'Extensions', zh: '扩展' }, icon: 'puzzle', page: 'extensions', owner: 'host', order: 20 },
  { key: 'profile', label: { en: 'Me', zh: '我的' }, icon: 'user', page: 'profile', owner: 'host', order: 30 },
]

export function hasMainExperience(docs: InstalledDoc[], mainId: string | null): boolean {
  if (!mainId) return false
  return docs.some(doc => doc.id === mainId && (doc.document.navigation?.tabs?.length ?? 0) > 0)
}

/** The host's own entries, appended when a package's bar leaves a core page out. */
export const HOST_LIBRARY_TAB: NavTab = {
  key: 'library',
  label: { en: 'Library', zh: '媒体库' },
  icon: 'library',
  page: 'library',
  owner: 'host',
  order: 900,
}

export const HOST_PROFILE_TAB: NavTab = {
  key: 'profile',
  label: { en: 'Me', zh: '我的' },
  icon: 'user',
  page: 'profile',
  owner: 'host',
  order: 910,
}

/**
 * The extension centre stays reachable even when a server-installed experience
 * owns the tab bar. It is an additional host tab, never a package page; its key
 * is chosen so it cannot collide with a package tab key.
 */
export const HOST_EXTENSIONS_TAB: NavTab = {
  key: 'host-extensions',
  label: { en: 'Extensions', zh: '扩展' },
  icon: 'puzzle',
  page: 'extensions',
  owner: 'host',
  order: 920,
}

export function ensureCenterTab(tabs: NavTab[], hasCenter: boolean): NavTab[] {
  if (!hasCenter || tabs.some(tab => tab.page === 'extensions')) return tabs
  let key = HOST_EXTENSIONS_TAB.key
  let suffix = 2
  while (tabs.some(tab => tab.key === key)) key = `${HOST_EXTENSIONS_TAB.key}-${suffix++}`
  return [...tabs, { ...HOST_EXTENSIONS_TAB, key }]
}

/**
 * Guarantee the core is reachable.
 *
 * A package may contribute a bar; it may not take the library or the recovery
 * entry away. Whatever the contributions say, the host appends the missing
 * entries at the end, so installing one extension can never leave a phone with
 * no way back to its own files or to the place packages are removed.
 */
export function ensureCoreTabs(tabs: NavTab[]): NavTab[] {
  const next = [...tabs]
  if (!next.some(tab => tab.page === 'library' || tab.key === 'library')) {
    next.push(HOST_LIBRARY_TAB)
  }
  if (!next.some(tab => tab.page === 'profile' || tab.page === 'settings' || tab.key === 'profile')) {
    next.push(HOST_PROFILE_TAB)
  }
  return next
}
/** Resolve each protected operation against a single installed owner. */
export function playbackFeatures(docs: InstalledDoc[]) {
  const has = (capability: string, permission?: string) => docs.some(entry =>
    entry.capabilities?.includes(capability) && (!permission || entry.grants?.includes(permission)))
  const episodes = docs.some(entry => entry.capabilities?.includes('series.read') && !!entry.document.endPolicy)
  const gestureOwner = docs.find(entry => entry.capabilities?.includes('discovery.read') && entry.document.gestures)
  const likes = has('state.write', 'likes.write')
  return {
    episodes,
    shuffle: docs.some(entry => entry.capabilities?.includes('discovery.read') && entry.document.data?.discovery?.strategy === 'random'),
    history: has('history.write', 'history.record'),
    historyPage: has('history.read', 'history.record'),
    likes,
    favorites: has('state.write', 'favorites.write'),
    horizontal: episodes && gestureOwner?.document.gestures?.horizontal === 'episode',
    doubleTap: likes && gestureOwner?.document.gestures?.doubleTap === 'like',
  }
}

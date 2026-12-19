/**
 * `localreel.experience/v1`, as the phone reads it.
 *
 * A package is a manifest plus a declarative document. This module is the only
 * place that decides whether a downloaded package is acceptable, and it refuses
 * with the same stable codes as the server and the CLI. Nothing here executes
 * package content: the document is a tree of closed-set primitives.
 */

export const SCHEMA = 'localreel.experience/v1'
/** The host API this app implements; packages declare a range around it. */
export const HOST_API = '1.0.0'

export type Code =
  | 'manifest_too_large'
  | 'manifest_json'
  | 'schema_unsupported'
  | 'id_invalid'
  | 'version_invalid'
  | 'kind_invalid'
  | 'name_invalid'
  | 'description_invalid'
  | 'platform_unsupported'
  | 'host_range_invalid'
  | 'host_incompatible'
  | 'capability_unknown'
  | 'permission_unknown'
  | 'dependency_invalid'
  | 'dependency_cycle'
  | 'conflict_self'
  | 'entry_invalid'
  | 'entry_missing'
  | 'resource_missing'
  | 'resource_unsafe'
  | 'resource_digest_mismatch'
  | 'document_json'
  | 'page_unknown'
  | 'node_unknown'
  | 'action_invalid'
  | 'binding_unknown'
  | 'tree_too_deep'
  | 'tree_too_big'
  | 'duplicate_key'
  | 'package_too_large'
  | 'unsafe_entry'
  | 'archive_invalid'
  | 'too_many_entries'
  | 'extracted_too_large'
  | 'bytes_mismatch'

export class ExperienceError extends Error {
  readonly code: Code

  constructor(code: Code, message: string) {
    super(`${code}: ${message}`)
    this.name = 'ExperienceError'
    this.code = code
  }
}

export const CAPABILITIES = [
  'media.read',
  'library.browse',
  'playback.prepare',
  'state.read',
  'state.write',
  'series.read',
  'discovery.read',
  'history.read',
  'history.write',
  'account.read',
  'preferences.read',
  'preferences.write',
] as const

export const PERMISSIONS = [
  'history.record',
  'likes.write',
  'favorites.write',
  'progress.write',
  'notifications',
] as const

export const NODE_TYPES = [
  'stack', 'row', 'column', 'scroll', 'list', 'grid', 'safeArea', 'drawer', 'overlay', 'section',
  'text', 'image', 'icon', 'spacer', 'divider', 'search', 'chips', 'button', 'progress', 'cover',
  'folderCard', 'mediaCard', 'episodeGrid', 'historyList', 'profileList', 'settingsList',
  'backButton', 'badge', 'empty', 'immersiveStage', 'playerSurface', 'playerControls',
  'episodeDrawer',
] as const

export const CONTAINERS = new Set([
  'stack', 'row', 'column', 'scroll', 'list', 'grid', 'safeArea', 'drawer', 'overlay', 'section',
])

/**
 * Pages the host draws itself. A package may point a tab or its startup page at
 * one of these without declaring it; it may not replace one.
 */
export const HOST_PAGES = new Set(['library', 'extensions', 'settings', 'profile'])

export const BINDINGS = [
  'library.media',
  'library.folders',
  'works.items',
  'series.episodes',
  'discovery.items',
  'history.items',
  'account.profile',
  'state.flags',
] as const

export const ACTIONS = ['navigate', 'open', 'play', 'toggle', 'command', 'back', 'close', 'settings'] as const

export const COMMANDS = [
  'seek', 'rate', 'fullscreen', 'episodes', 'historyMode', 'deleteHistory', 'playQueue',
  'install', 'ignore', 'uninstall', 'refresh', 'switchExperience', 'restorePure',
] as const

export const ICONS = [
  'clapperboard', 'library', 'settings', 'user', 'search', 'heart', 'bookmark', 'history',
  'play', 'pause', 'next', 'previous', 'volume', 'volume-off', 'maximize', 'minimize',
  'menu', 'more', 'check', 'x', 'monitor', 'sparkles', 'episodes', 'folder', 'arrow-left',
  'arrow-right', 'clock', 'trash', 'download', 'refresh',
] as const

export const SPACING = ['none', 'xs', 'sm', 'md', 'lg', 'xl', 'xxl', 'hero'] as const
export const TONES = ['fg', 'muted', 'faint', 'accent', 'accentInk', 'white', 'liked', 'danger', 'success'] as const
export const TEXT_SIZES = ['micro', 'tiny', 'caption', 'small', 'body', 'reading', 'title', 'heading', 'display'] as const
export const RADII = ['none', 'sm', 'md', 'lg', 'sheet', 'pill'] as const
export const ALIGNS = ['start', 'center', 'end', 'stretch', 'space-between'] as const
export const END_POLICIES = ['nextEpisode', 'nextWork', 'loop', 'pause'] as const
export const STARTUP_MODES = ['discover', 'library', 'continue', 'last', 'page'] as const
export const PREFERENCES = ['autoNext', 'keepAwake', 'compatible', 'feedMuted', 'watchMuted', 'watchVolume'] as const
export const SORTS = ['recent', 'title', 'duration', 'episode'] as const
export const DIRECTIONS = ['asc', 'desc'] as const

export const MAX_NODES = 2000
export const MAX_DEPTH = 24
export const MAX_PAGES = 64
export const MAX_TABS = 8
export const MAX_MANIFEST_BYTES = 96 * 1024
export const MAX_PACKAGE_BYTES = 32 * 1024 * 1024

export interface LocalizedText {
  en: string
  zh?: string
}

export function localized(text: LocalizedText | undefined, locale: string): string | undefined {
  if (!text) return undefined
  return locale.startsWith('zh') ? text.zh ?? text.en : text.en
}

export interface Resource {
  path: string
  bytes: number
  sha256: string
}

export interface Dependency {
  id: string
  range: string
}

export interface Manifest {
  schema: string
  id: string
  version: string
  kind: 'experience' | 'bundle'
  platforms: string[]
  host: { min: string; max: string }
  name: LocalizedText
  description?: LocalizedText
  publisher?: string
  license?: string
  capabilities: string[]
  permissions: string[]
  requires: Dependency[]
  conflicts: string[]
  entry: string
  icon?: string
  resources: Resource[]
  bundle?: { members: Array<{ id: string; version: string }> }
}

export interface When {
  installed?: string
  capability?: string
}

export interface Action {
  type: string
  page?: string
  target?: string
  name?: string
  value?: unknown
}

export interface Style {
  gap?: string
  padding?: string
  padding_x?: string
  padding_y?: string
  margin?: string
  tone?: string
  size?: string
  radius?: string
  align?: string
  columns?: number
  grow?: boolean
  aspect?: number
}

export interface Node {
  type: string
  bind?: string
  text?: LocalizedText
  label?: string
  icon?: string
  style?: Style
  action?: Action
  when?: When
  props?: Record<string, unknown>
  children?: Node[]
}

export interface Page {
  title?: LocalizedText
  node: Node
}

export interface Tab {
  key: string
  label: LocalizedText
  icon: string
  page: string
  order?: number
  when?: When
}

export interface ProfileEntry {
  key: string
  label: LocalizedText
  icon?: string
  detail?: LocalizedText
  action?: Action
  order?: number
  when?: When
}

export interface SettingEntry {
  key: string
  label: LocalizedText
  kind: 'toggle' | 'choice' | 'page'
  pref?: string
  options?: unknown[]
  action?: Action
}

export interface ExperienceDocument {
  schema: string
  id: string
  api: number
  capabilities?: string[]
  startup?: { page: string; fallback?: string; mode?: string }
  navigation?: { tabs: string[] }
  tabs: Tab[]
  pages: Record<string, Page>
  gestures?: { vertical?: string; horizontal?: string; doubleTap?: string; longPress?: string }
  endPolicy?: { default?: string; options?: string[] }
  player?: { overlay?: Node[]; inline?: Node[] }
  profile: ProfileEntry[]
  settings: SettingEntry[]
  data?: {
    discovery?: { strategy?: string; scope?: string; page_size?: number }
    sort?: Array<{ key: string; label: LocalizedText; field: string; direction: string }>
  }
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: ExperienceError }

function fail<T>(code: Code, message: string): Parsed<T> {
  return { ok: false, error: new ExperienceError(code, message) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** `major.minor.patch[-tag]`, comparable. Returns null when unparseable. */
export function parseVersion(raw: string): [number, number, number, string[]] | null {
  if (!raw || raw.length > 64) return null
  const [core = '', pre = ''] = raw.split('-', 2)
  const parts = core.split('.')
  if (parts.length !== 3) return null
  const numbers: number[] = []
  for (const part of parts) {
    if (!/^\d{1,9}$/.test(part)) return null
    numbers.push(Number(part))
  }
  if (pre && !pre.split('.').every(piece => /^[0-9A-Za-z]+$/.test(piece))) return null
  return [numbers[0] as number, numbers[1] as number, numbers[2] as number, pre ? pre.split('.') : []]
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (!left || !right) return 0
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return (left[index] as number) - (right[index] as number)
  }
  const leftPre = left[3]
  const rightPre = right[3]
  if (leftPre.length === 0 && rightPre.length === 0) return 0
  if (leftPre.length === 0) return 1
  if (rightPre.length === 0) return -1
  for (let index = 0; index < Math.min(leftPre.length, rightPre.length); index += 1) {
    const a = leftPre[index] as string
    const b = rightPre[index] as string
    const aNumber = /^\d+$/.test(a)
    const bNumber = /^\d+$/.test(b)
    if (aNumber && bNumber) {
      const delta = Number(a) - Number(b)
      if (delta !== 0) return delta
    } else if (a !== b) {
      return a < b ? -1 : 1
    }
  }
  return leftPre.length - rightPre.length
}

export function rangeParses(range: string): boolean {
  const trimmed = range.trim()
  if (trimmed === '*') return true
  if (!trimmed) return false
  return trimmed.split(/\s+/).every(token => {
    if (token.length > 80) return false
    const rest = token.replace(/^(>=|<=|>|<|=|\^|~)/, '')
    return parseVersion(rest) !== null
  })
}

/** Does `candidate` satisfy `range`? Mirrors the server's comparator rules. */
export function rangeMatches(range: string, candidate: string): boolean {
  if (range.trim() === '*') return parseVersion(candidate) !== null
  if (!parseVersion(candidate)) return false
  return range
    .trim()
    .split(/\s+/)
    .every(token => {
      const compare = (bound: string) => compareVersions(candidate, bound)
      if (token.startsWith('>=')) return compare(token.slice(2)) >= 0
      if (token.startsWith('<=')) return compare(token.slice(2)) <= 0
      if (token.startsWith('>')) return compare(token.slice(1)) > 0
      if (token.startsWith('<')) return compare(token.slice(1)) < 0
      if (token.startsWith('=')) return compare(token.slice(1)) === 0
      if (token.startsWith('^')) {
        const base = parseVersion(token.slice(1))
        if (!base) return false
        const upper =
          base[0] > 0
            ? `${base[0] + 1}.0.0`
            : base[1] > 0
              ? `0.${base[1] + 1}.0`
              : `0.0.${base[2] + 1}`
        return compare(token.slice(1)) >= 0 && compareVersions(candidate, upper) < 0
      }
      if (token.startsWith('~')) {
        const base = parseVersion(token.slice(1))
        if (!base) return false
        return compare(token.slice(1)) >= 0 && compareVersions(candidate, `${base[0]}.${base[1] + 1}.0`) < 0
      }
      return compare(token) === 0
    })
}

export function validRelativePath(path: string): boolean {
  if (!path || path.length > 255 || path.includes('\\') || path.includes('\0')) return false
  if (path.startsWith('/')) return false
  if (/^[A-Za-z]:/.test(path)) return false
  return path
    .split('/')
    .every(segment => segment !== '' && segment !== '.' && segment !== '..' && !segment.includes(':'))
}

export function validId(id: string): boolean {
  if (id.length < 3 || id.length > 64) return false
  if (!id.includes('.')) return false
  return id.split('.').every(segment => /^[a-z0-9][a-z0-9-]*$/.test(segment))
}

function idOk(id: string): void {
  if (!validId(id)) {
    throw new ExperienceError(
      'id_invalid',
      'id must be namespaced lowercase letters, digits and \'-\'',
    )
  }
}

function localizedOk(value: unknown, key: string): void {
  if (value === undefined) return
  if (!isRecord(value)) throw new ExperienceError('name_invalid', `${key} must be an object`)
  const en = text(value.en)
  if (!en || !en.trim() || [...en].length > 80) {
    throw new ExperienceError('name_invalid', `${key}.en must be 1..=80 characters`)
  }
  const zh = text(value.zh)
  if (zh !== undefined && (!zh.trim() || [...zh].length > 80)) {
    throw new ExperienceError('name_invalid', `${key}.zh must be 1..=80 characters when present`)
  }
}

/** Validate a parsed `manifest.json` value. */
export function validateManifest(input: unknown): Manifest {
  if (!isRecord(input)) {
    throw new ExperienceError('manifest_json', 'manifest must be a JSON object')
  }
  if (input.schema !== SCHEMA) {
    throw new ExperienceError(
      'schema_unsupported',
      `expected ${SCHEMA}, found ${JSON.stringify(input.schema)}`,
    )
  }
  const id = text(input.id)
  if (!id) throw new ExperienceError('id_invalid', 'id is required')
  idOk(id)
  const version = text(input.version) ?? ''
  if (!parseVersion(version)) {
    throw new ExperienceError('version_invalid', `version ${JSON.stringify(version)} is not major.minor.patch`)
  }
  if (input.name === undefined) {
    throw new ExperienceError('name_invalid', 'name.en must be 1..=80 characters')
  }
  localizedOk(input.name, 'name')
  if (input.description !== undefined) {
    // A description is prose, not a label: 600 characters per language, and the
    // 80-character rule that applies to names does not apply here.
    if (!isRecord(input.description)) {
      throw new ExperienceError('description_invalid', 'description must be an object')
    }
    for (const language of ['en', 'zh']) {
      const text = input.description[language]
      if (text !== undefined && typeof text !== 'string') {
        throw new ExperienceError('description_invalid', `description.${language} must be a string`)
      }
      if (typeof text === 'string' && [...text].length > 600) {
        throw new ExperienceError('description_invalid', 'description must be at most 600 characters')
      }
    }
  }
  const host = input.host
  if (!isRecord(host)) throw new ExperienceError('host_range_invalid', 'host is required')
  const min = text(host.min) ?? ''
  const max = text(host.max) ?? ''
  if (!parseVersion(min)) {
    throw new ExperienceError('host_range_invalid', `host.min ${JSON.stringify(min)} is not a version`)
  }
  if (!parseVersion(max)) {
    throw new ExperienceError('host_range_invalid', `host.max ${JSON.stringify(max)} is not a version`)
  }
  if (compareVersions(min, max) > 0) {
    throw new ExperienceError('host_range_invalid', 'host.min must not be greater than host.max')
  }
  const platforms = list(input.platforms)
  if (platforms.length === 0) {
    throw new ExperienceError('platform_unsupported', 'platforms must name at least one platform')
  }
  const seenPlatforms: string[] = []
  for (const platform of platforms) {
    if (!['android', 'ios'].includes(String(platform))) {
      throw new ExperienceError('platform_unsupported', `unknown platform ${JSON.stringify(platform)}`)
    }
    if (seenPlatforms.includes(String(platform))) {
      throw new ExperienceError('duplicate_key', `duplicate platform ${JSON.stringify(platform)}`)
    }
    seenPlatforms.push(String(platform))
  }
  const capabilities: string[] = []
  for (const capability of list(input.capabilities)) {
    if (!(CAPABILITIES as readonly string[]).includes(String(capability))) {
      throw new ExperienceError('capability_unknown', `unknown capability ${JSON.stringify(capability)}`)
    }
    if (capabilities.includes(String(capability))) {
      throw new ExperienceError('duplicate_key', `duplicate capability ${JSON.stringify(capability)}`)
    }
    capabilities.push(String(capability))
  }
  const permissions: string[] = []
  for (const permission of list(input.permissions)) {
    if (!(PERMISSIONS as readonly string[]).includes(String(permission))) {
      throw new ExperienceError('permission_unknown', `unknown permission ${JSON.stringify(permission)}`)
    }
    if (permissions.includes(String(permission))) {
      throw new ExperienceError('duplicate_key', `duplicate permission ${JSON.stringify(permission)}`)
    }
    permissions.push(String(permission))
  }
  const requires: Dependency[] = []
  for (const entry of list(input.requires)) {
    if (!isRecord(entry)) throw new ExperienceError('dependency_invalid', 'dependency must be an object')
    const target = text(entry.id) ?? ''
    idOk(target)
    if (target === id) {
      throw new ExperienceError('dependency_invalid', 'a package cannot require itself')
    }
    const range = text(entry.range) ?? ''
    if (!rangeParses(range)) {
      throw new ExperienceError('dependency_invalid', `range ${JSON.stringify(range)} is not a version range`)
    }
    if (requires.some(dependency => dependency.id === target)) {
      throw new ExperienceError('duplicate_key', `duplicate dependency ${JSON.stringify(target)}`)
    }
    requires.push({ id: target, range })
  }
  const conflicts: string[] = []
  for (const conflict of list(input.conflicts)) {
    const target = String(conflict)
    idOk(target)
    if (target === id) {
      throw new ExperienceError('conflict_self', 'a package cannot conflict with itself')
    }
    if (conflicts.includes(target)) {
      throw new ExperienceError('duplicate_key', `duplicate conflict ${JSON.stringify(target)}`)
    }
    conflicts.push(target)
  }
  const entry = text(input.entry) ?? ''
  if (!entry.endsWith('.json') || !validRelativePath(entry)) {
    throw new ExperienceError('entry_invalid', `entry ${JSON.stringify(entry)} must be a relative .json path`)
  }
  const icon = text(input.icon)
  if (icon !== undefined && !validRelativePath(icon)) {
    throw new ExperienceError('entry_invalid', `icon ${JSON.stringify(icon)} must be a relative path`)
  }
  const resources: Resource[] = []
  const resourcePaths: string[] = []
  for (const raw of list(input.resources)) {
    if (!isRecord(raw)) throw new ExperienceError('resource_missing', 'resource must be an object')
    const path = text(raw.path) ?? ''
    if (!validRelativePath(path)) {
      throw new ExperienceError('resource_unsafe', `resource path ${JSON.stringify(path)} is not clean`)
    }
    if (resourcePaths.includes(path)) {
      throw new ExperienceError('duplicate_key', `duplicate resource ${JSON.stringify(path)}`)
    }
    const digest = text(raw.sha256) ?? ''
    if (!/^[0-9a-f]{64}$/.test(digest)) {
      throw new ExperienceError('resource_digest_mismatch', `resource ${JSON.stringify(path)} has no valid sha256`)
    }
    const bytes = typeof raw.bytes === 'number' ? raw.bytes : 0
    if (bytes > 16 * 1024 * 1024) {
      throw new ExperienceError('resource_missing', `resource ${JSON.stringify(path)} is larger than the limit`)
    }
    resourcePaths.push(path)
    resources.push({ path, bytes, sha256: digest })
  }
  if (icon !== undefined && !resourcePaths.includes(icon)) {
    throw new ExperienceError('resource_missing', `icon ${JSON.stringify(icon)} is not in the resource list`)
  }
  if (resources.length > 0 && !resourcePaths.includes(entry)) {
    throw new ExperienceError('resource_missing', `entry ${JSON.stringify(entry)} is not in the resource list`)
  }
  const kind = text(input.kind)
  const bundleRaw = input.bundle
  if (kind === 'experience' && bundleRaw !== undefined) {
    throw new ExperienceError('kind_invalid', 'an experience must not declare a bundle')
  }
  if (kind === 'bundle' && bundleRaw === undefined) {
    throw new ExperienceError('kind_invalid', 'a bundle must declare its members')
  }
  if (kind !== 'experience' && kind !== 'bundle') {
    throw new ExperienceError('kind_invalid', 'kind must be experience or bundle')
  }
  let bundle: Manifest['bundle']
  if (kind === 'bundle' && isRecord(bundleRaw)) {
    const members = list(bundleRaw.members)
    if (members.length === 0) {
      throw new ExperienceError('dependency_invalid', 'a bundle must contain at least one member')
    }
    const seen: string[] = []
    bundle = { members: [] }
    for (const member of members) {
      if (!isRecord(member)) throw new ExperienceError('dependency_invalid', 'member must be an object')
      const target = text(member.id) ?? ''
      idOk(target)
      if (target === id) {
        throw new ExperienceError('dependency_invalid', 'a bundle cannot contain itself')
      }
      const memberVersion = text(member.version) ?? ''
      if (!parseVersion(memberVersion)) {
        throw new ExperienceError('version_invalid', `member ${JSON.stringify(target)} has version ${JSON.stringify(memberVersion)}`)
      }
      if (seen.includes(target)) {
        throw new ExperienceError('duplicate_key', `duplicate bundle member ${JSON.stringify(target)}`)
      }
      seen.push(target)
      bundle.members.push({ id: target, version: memberVersion })
    }
  }
  return {
    schema: SCHEMA,
    id,
    version,
    kind,
    platforms: seenPlatforms,
    host: { min, max },
    name: input.name as LocalizedText,
    description: input.description as LocalizedText | undefined,
    publisher: text(input.publisher),
    license: text(input.license),
    capabilities,
    permissions,
    requires,
    conflicts,
    entry,
    icon,
    resources,
    bundle,
  }
}

function checkWhen(when: unknown): void {
  if (!isRecord(when)) throw new ExperienceError('document_json', 'when must be an object')
  const installed = text(when.installed)
  const capability = text(when.capability)
  if (!installed && !capability) {
    throw new ExperienceError('document_json', 'a when clause needs `installed` or `capability`')
  }
  if (installed) idOk(installed)
  if (capability && !(CAPABILITIES as readonly string[]).includes(capability)) {
    throw new ExperienceError('capability_unknown', `unknown capability ${JSON.stringify(capability)}`)
  }
}

function checkAction(action: unknown, pages: Record<string, unknown>): void {
  if (!isRecord(action)) throw new ExperienceError('action_invalid', 'action must be an object')
  const kind = text(action.type) ?? ''
  if (!(ACTIONS as readonly string[]).includes(kind)) {
    throw new ExperienceError('action_invalid', `unknown action ${JSON.stringify(kind)}`)
  }
  if (kind === 'navigate') {
    const page = text(action.page)
    if (!page) throw new ExperienceError('action_invalid', 'navigate needs `page`')
    if (!(page in pages)) {
      throw new ExperienceError('page_unknown', `navigate targets unknown page ${JSON.stringify(page)}`)
    }
  }
  if (kind === 'open') {
    const target = text(action.target) ?? 'item'
    if (!['item', 'media', 'series', 'folder', 'history'].includes(target)) {
      throw new ExperienceError('action_invalid', `open target ${JSON.stringify(target)} is not known`)
    }
  }
  if (kind === 'play') {
    const target = text(action.target) ?? 'item'
    if (!['item', 'next', 'previous', 'queue', 'random'].includes(target)) {
      throw new ExperienceError('action_invalid', `play target ${JSON.stringify(target)} is not known`)
    }
  }
  if (kind === 'toggle') {
    const name = text(action.name) ?? ''
    if (!['liked', 'favorite'].includes(name)) {
      throw new ExperienceError('action_invalid', `toggle ${JSON.stringify(name)} is not known`)
    }
  }
  if (kind === 'command') {
    const name = text(action.name) ?? ''
    if (!(COMMANDS as readonly string[]).includes(name)) {
      throw new ExperienceError('action_invalid', `unknown command ${JSON.stringify(name)}`)
    }
  }
}

function checkStyle(style: unknown): void {
  if (!isRecord(style)) throw new ExperienceError('document_json', 'style must be an object')
  for (const key of ['gap', 'padding', 'padding_x', 'padding_y', 'margin']) {
    const value = text(style[key])
    if (value !== undefined && !(SPACING as readonly string[]).includes(value)) {
      throw new ExperienceError('document_json', `${key} token ${JSON.stringify(value)} is not a spacing token`)
    }
  }
  const tone = text(style.tone)
  if (tone !== undefined && !(TONES as readonly string[]).includes(tone)) {
    throw new ExperienceError('document_json', `tone token ${JSON.stringify(tone)} is not a colour token`)
  }
  const size = text(style.size)
  if (size !== undefined && !(TEXT_SIZES as readonly string[]).includes(size)) {
    throw new ExperienceError('document_json', `size token ${JSON.stringify(size)} is not a type token`)
  }
  const radius = text(style.radius)
  if (radius !== undefined && !(RADII as readonly string[]).includes(radius)) {
    throw new ExperienceError('document_json', `radius token ${JSON.stringify(radius)} is not a radius token`)
  }
  const align = text(style.align)
  if (align !== undefined && !(ALIGNS as readonly string[]).includes(align)) {
    throw new ExperienceError('document_json', `align ${JSON.stringify(align)} is not known`)
  }
  if (typeof style.columns === 'number' && !(style.columns >= 1 && style.columns <= 6)) {
    throw new ExperienceError('document_json', 'columns must be 1..=6')
  }
  if (typeof style.aspect === 'number' && !(style.aspect >= 0.2 && style.aspect <= 4)) {
    throw new ExperienceError('document_json', 'aspect must be between 0.2 and 4.0')
  }
}

const budget = { nodes: 0 }

function checkNode(node: unknown, pages: Record<string, unknown>, depth: number): void {
  if (depth > MAX_DEPTH) {
    throw new ExperienceError('tree_too_deep', `node tree is deeper than ${MAX_DEPTH}`)
  }
  budget.nodes += 1
  if (budget.nodes > MAX_NODES) {
    throw new ExperienceError('tree_too_big', `node tree has more than ${MAX_NODES} nodes`)
  }
  if (!isRecord(node)) throw new ExperienceError('document_json', 'node must be an object')
  const kind = text(node.type) ?? ''
  if (!(NODE_TYPES as readonly string[]).includes(kind)) {
    throw new ExperienceError('node_unknown', `unknown node type ${JSON.stringify(kind)}`)
  }
  const bind = text(node.bind)
  if (bind !== undefined && !(BINDINGS as readonly string[]).includes(bind)) {
    throw new ExperienceError('binding_unknown', `unknown binding ${JSON.stringify(bind)}`)
  }
  const icon = text(node.icon)
  if (icon !== undefined && !(ICONS as readonly string[]).includes(icon)) {
    throw new ExperienceError('node_unknown', `unknown icon ${JSON.stringify(icon)}`)
  }
  if (node.style !== undefined) checkStyle(node.style)
  if (node.action !== undefined) checkAction(node.action, pages)
  if (node.when !== undefined) checkWhen(node.when)
  const children = list(node.children)
  const isContainer = CONTAINERS.has(kind)
  if (!isContainer && children.length > 0) {
    throw new ExperienceError('document_json', `${kind} cannot have children`)
  }
  if (isContainer && children.length === 0 && bind === undefined) {
    throw new ExperienceError('document_json', `${kind} needs children or a binding`)
  }
  for (const child of children) checkNode(child, pages, depth + 1)
}

/** Validate a parsed `experience.json` against the id its manifest declared. */
export function validateDocument(input: unknown, manifestId: string): ExperienceDocument {
  if (!isRecord(input)) throw new ExperienceError('document_json', 'document must be a JSON object')
  if (input.schema !== SCHEMA) {
    throw new ExperienceError('schema_unsupported', `expected ${SCHEMA}, found ${JSON.stringify(input.schema)}`)
  }
  const id = text(input.id) ?? ''
  idOk(id)
  if (input.api !== 1) throw new ExperienceError('schema_unsupported', 'api must be 1 for this contract')
  if (id !== manifestId) {
    throw new ExperienceError('document_json', `document id ${JSON.stringify(id)} does not match manifest id ${JSON.stringify(manifestId)}`)
  }
  const capabilities: string[] = []
  for (const capability of list(input.capabilities)) {
    if (!(CAPABILITIES as readonly string[]).includes(String(capability))) {
      throw new ExperienceError('capability_unknown', `unknown capability ${JSON.stringify(capability)}`)
    }
    if (capabilities.includes(String(capability))) {
      throw new ExperienceError('duplicate_key', `duplicate capability ${JSON.stringify(capability)}`)
    }
    capabilities.push(String(capability))
  }
  const pagesRaw = isRecord(input.pages) ? input.pages : {}
  const pages = pagesRaw as Record<string, unknown>
  if (Object.keys(pages).length > MAX_PAGES) {
    throw new ExperienceError('tree_too_big', `more than ${MAX_PAGES} pages`)
  }
  budget.nodes = 0
  for (const [key, page] of Object.entries(pages)) {
    if (!key || key.length > 40) {
      throw new ExperienceError('document_json', `page key ${JSON.stringify(key)} is not usable`)
    }
    if (!isRecord(page) || page.node === undefined) {
      throw new ExperienceError('document_json', `page ${JSON.stringify(key)} has no node`)
    }
    checkNode(page.node, pages, 1)
  }
  const player = isRecord(input.player) ? input.player : undefined
  if (player) {
    for (const key of ['overlay', 'inline']) {
      for (const node of list(player[key])) checkNode(node, pages, 1)
    }
  }
  const tabs = list(input.tabs)
  if (tabs.length > MAX_TABS) {
    throw new ExperienceError('tree_too_big', `more than ${MAX_TABS} tabs`)
  }
  const tabKeys: string[] = []
  for (const tab of tabs) {
    if (!isRecord(tab)) throw new ExperienceError('document_json', 'tab must be an object')
    const key = text(tab.key) ?? ''
    if (!key || key.length > 32) {
      throw new ExperienceError('document_json', 'tab keys are 1..=32 characters')
    }
    const page = text(tab.page) ?? ''
    if (!HOST_PAGES.has(page) && Object.keys(pages).length > 0 && !(page in pages)) {
      throw new ExperienceError('page_unknown', `tab ${JSON.stringify(key)} targets unknown page ${JSON.stringify(page)}`)
    }
    const icon = text(tab.icon) ?? ''
    if (!(ICONS as readonly string[]).includes(icon)) {
      throw new ExperienceError('node_unknown', `unknown icon ${JSON.stringify(icon)}`)
    }
    if (tabKeys.includes(key)) {
      throw new ExperienceError('duplicate_key', `duplicate tab ${JSON.stringify(key)}`)
    }
    tabKeys.push(key)
    if (tab.when !== undefined) checkWhen(tab.when)
  }
  if (isRecord(input.navigation)) {
    for (const entry of list(input.navigation.tabs)) {
      if (!tabKeys.includes(String(entry))) {
        throw new ExperienceError('page_unknown', `navigation names unknown tab ${JSON.stringify(entry)}`)
      }
    }
  }
  if (isRecord(input.startup)) {
    const page = text(input.startup.page) ?? ''
    if (!HOST_PAGES.has(page) && Object.keys(pages).length > 0 && !(page in pages)) {
      throw new ExperienceError('page_unknown', `startup page ${JSON.stringify(page)} does not exist`)
    }
    const fallback = text(input.startup.fallback)
    if (fallback && !HOST_PAGES.has(fallback) && Object.keys(pages).length > 0 && !(fallback in pages)) {
      throw new ExperienceError('page_unknown', `startup fallback ${JSON.stringify(fallback)} does not exist`)
    }
    const mode = text(input.startup.mode)
    if (mode && !(STARTUP_MODES as readonly string[]).includes(mode)) {
      throw new ExperienceError('document_json', `startup mode ${JSON.stringify(mode)} is not known`)
    }
  }
  if (isRecord(input.gestures)) {
    const allowed: Record<string, readonly string[]> = {
      vertical: ['work', 'none'],
      horizontal: ['episode', 'none'],
      doubleTap: ['like', 'none'],
      longPress: ['rate2', 'none'],
    }
    for (const [key, values] of Object.entries(allowed)) {
      const value = text(input.gestures[key])
      if (value !== undefined && !values.includes(value)) {
        throw new ExperienceError('document_json', `gesture ${key} ${JSON.stringify(value)} is not known`)
      }
    }
  }
  if (isRecord(input.endPolicy)) {
    const policy = input.endPolicy
    const fallback = text(policy.default)
    if (fallback && !(END_POLICIES as readonly string[]).includes(fallback)) {
      throw new ExperienceError('document_json', `end policy ${JSON.stringify(fallback)} is not known`)
    }
    for (const option of list(policy.options)) {
      if (!(END_POLICIES as readonly string[]).includes(String(option))) {
        throw new ExperienceError('document_json', `end policy ${JSON.stringify(option)} is not known`)
      }
    }
  }
  const profileKeys: string[] = []
  for (const entry of list(input.profile)) {
    if (!isRecord(entry)) throw new ExperienceError('document_json', 'profile entry must be an object')
    const key = text(entry.key) ?? ''
    if (!key || key.length > 32) {
      throw new ExperienceError('document_json', 'profile keys are 1..=32 characters')
    }
    if (profileKeys.includes(key)) {
      throw new ExperienceError('duplicate_key', `duplicate profile entry ${JSON.stringify(key)}`)
    }
    profileKeys.push(key)
    const icon = text(entry.icon)
    if (icon !== undefined && !(ICONS as readonly string[]).includes(icon)) {
      throw new ExperienceError('node_unknown', `unknown icon ${JSON.stringify(icon)}`)
    }
    if (entry.action !== undefined) checkAction(entry.action, pages)
    if (entry.when !== undefined) checkWhen(entry.when)
  }
  const settingKeys: string[] = []
  for (const setting of list(input.settings)) {
    if (!isRecord(setting)) throw new ExperienceError('document_json', 'setting must be an object')
    const key = text(setting.key) ?? ''
    const kind = text(setting.kind) ?? ''
    if (!['toggle', 'choice', 'page'].includes(kind)) {
      throw new ExperienceError('document_json', `setting kind ${JSON.stringify(kind)} is not known`)
    }
    if (settingKeys.includes(key)) {
      throw new ExperienceError('duplicate_key', `duplicate setting ${JSON.stringify(key)}`)
    }
    settingKeys.push(key)
    if (kind === 'toggle') {
      const pref = text(setting.pref) ?? ''
      if (!(PREFERENCES as readonly string[]).includes(pref)) {
        throw new ExperienceError('document_json', `setting preference ${JSON.stringify(pref)} is not known`)
      }
    }
    if (kind === 'choice' && list(setting.options).length === 0) {
      throw new ExperienceError('document_json', `choice setting ${JSON.stringify(key)} needs options`)
    }
    if (kind === 'page' && setting.action !== undefined) checkAction(setting.action, pages)
  }
  if (isRecord(input.data)) {
    const discovery = isRecord(input.data.discovery) ? input.data.discovery : undefined
    if (discovery) {
      const strategy = text(discovery.strategy)
      if (strategy && !['random', 'sequential', 'continue'].includes(strategy)) {
        throw new ExperienceError('document_json', `discovery strategy ${JSON.stringify(strategy)} is not known`)
      }
      const scope = text(discovery.scope)
      if (scope && !['library', 'folder', 'series'].includes(scope)) {
        throw new ExperienceError('document_json', `discovery scope ${JSON.stringify(scope)} is not known`)
      }
      const size = discovery.page_size
      if (typeof size === 'number' && !(size >= 1 && size <= 60)) {
        throw new ExperienceError('document_json', 'discovery page_size must be 1..=60')
      }
    }
    const sortKeys: string[] = []
    for (const rule of list(input.data.sort)) {
      if (!isRecord(rule)) throw new ExperienceError('document_json', 'sort rule must be an object')
      const key = text(rule.key) ?? ''
      const field = text(rule.field) ?? ''
      if (!(SORTS as readonly string[]).includes(field)) {
        throw new ExperienceError('document_json', `sort field ${JSON.stringify(field)} is not known`)
      }
      const direction = text(rule.direction) ?? ''
      if (!(DIRECTIONS as readonly string[]).includes(direction)) {
        throw new ExperienceError('document_json', `sort direction ${JSON.stringify(direction)} is not known`)
      }
      if (sortKeys.includes(key)) {
        throw new ExperienceError('duplicate_key', `duplicate sort ${JSON.stringify(key)}`)
      }
      sortKeys.push(key)
    }
  }
  return {
    schema: SCHEMA,
    id,
    api: 1,
    ...(capabilities.length > 0 ? { capabilities } : {}),
    startup: input.startup as ExperienceDocument['startup'],
    navigation: input.navigation as ExperienceDocument['navigation'],
    tabs: tabs as Tab[],
    pages: pages as Record<string, Page>,
    gestures: input.gestures as ExperienceDocument['gestures'],
    endPolicy: input.endPolicy as ExperienceDocument['endPolicy'],
    player: input.player as ExperienceDocument['player'],
    profile: (input.profile as ProfileEntry[] | undefined) ?? [],
    settings: (input.settings as SettingEntry[] | undefined) ?? [],
    data: input.data as ExperienceDocument['data'],
  }
}

export function parseManifest(input: unknown): Parsed<Manifest> {
  try {
    return { ok: true, value: validateManifest(withoutNulls(input)) }
  } catch (error) {
    if (error instanceof ExperienceError) return { ok: false, error }
    throw error
  }
}

export function parseDocument(input: unknown, manifestId: string): Parsed<ExperienceDocument> {
  try {
    return { ok: true, value: validateDocument(withoutNulls(input), manifestId) }
  } catch (error) {
    if (error instanceof ExperienceError) return { ok: false, error }
    throw error
  }
}

/**
 * Drop `null` object properties before validating.
 *
 * The server serialises Rust `Option` fields as `null`, which is the same thing
 * as absent to the contract but not to a `!== undefined` check. Normalising once
 * here keeps every other rule written in one idiom and makes the wire form and
 * the fixture form interchangeable.
 */
export function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === null) continue
      out[key] = withoutNulls(entry)
    }
    return out
  }
  return value
}

/** Is this host able to run the package? Call after `parseManifest`. */
export function checkHost(manifest: Manifest, hostVersion = HOST_API): Parsed<true> {
  if (!manifest.platforms.includes('android')) {
    return fail('platform_unsupported', `this build is android, the package lists ${manifest.platforms.join(', ')}`)
  }
  const host = parseVersion(hostVersion)
  if (!host) return fail('host_range_invalid', `host version ${hostVersion} is not a version`)
  if (compareVersions(hostVersion, manifest.host.min) < 0 || compareVersions(hostVersion, manifest.host.max) > 0) {
    return fail(
      'host_incompatible',
      `host ${hostVersion} is outside ${manifest.host.min}..=${manifest.host.max}`,
    )
  }
  return { ok: true, value: true }
}

import assert from 'node:assert/strict'
import test from 'node:test'

import type { CatalogEntry, PreviewReport, UnifiedEntry } from './api.ts'
import { SCHEMA, type ExperienceDocument } from './schema.ts'
import {
  emptyAccount,
  emptyState,
  withInstalls,
  withMainExperience,
  withRevision,
  withSafeBoot,
  type AccountState,
  type ExtensionState,
  type InstallRecord,
} from './state.ts'
import {
  applyWorkspace,
  exportWorkspace,
  FORBIDDEN_FIELDS,
  parseWorkspace,
  planWorkspaceImport,
  serializeWorkspace,
  validateWorkspace,
  workspaceCatalogRefs,
  workspaceImportPreview,
  workspaceInstalledRefs,
  workspaceToObject,
  WORKSPACE_SCHEMA,
  type Workspace,
  type WorkspacePackageRef,
} from './workspace.ts'
import { toCatalogEntry } from './unified.ts'

/**
 * `localreel.workspace/v1`, aligned with Core's `localreel-package::workspace`
 * (T11a): strict schema, forbidden field names at any depth, public-only refs,
 * import preview without side effects, and apply that only moves pointers to
 * already-installed matching refs.
 */

const KEY = 'server-1|1'
const DIGEST = 'a'.repeat(64)
const DIGEST_TWO = 'b'.repeat(64)

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function sampleWorkspace(): Record<string, unknown> {
  return {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: 'android', arch: 'arm64' },
    experiences: [
      { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, component: 'lr.test.unified.exp', main: true },
      { id: 'lr.legacy.one', version: '0.9.0', digest: DIGEST_TWO },
    ],
    layout: {
      startup: 'last',
      last_tab: 'home',
      end_policy: 'nextEpisode',
      tabs: [{ key: 'library', visible: false }, { key: 'home', visible: true }],
    },
    preferences: { language: 'zh', theme: 'cinema', watchVolume: 80, autoNext: true },
  }
}

function parseError(input: unknown): { code: string; field?: string; message: string } {
  const result = parseWorkspace(input)
  assert.equal(result.ok, false, `expected ${JSON.stringify(input)} to be rejected`)
  if (result.ok) throw new Error('unreachable')
  return result.error
}

function record(id: string, overrides: Partial<InstallRecord> = {}): InstallRecord {
  const document: ExperienceDocument = {
    schema: SCHEMA,
    id,
    api: 1,
    pages: { home: { node: { type: 'stack', children: [{ type: 'text', text: { en: id } }] } } },
    tabs: [{ key: 'home', label: { en: 'Home' }, icon: 'clapperboard', page: 'home' }],
    profile: [],
    settings: [],
  }
  return {
    id,
    version: '1.0.0',
    digest: DIGEST,
    installedAt: 1,
    capabilities: [],
    grants: [],
    document,
    ...overrides,
  }
}

function accountWith(records: InstallRecord[], main: string | null = null): AccountState {
  const base = emptyAccount()
  const installed: Record<string, InstallRecord> = {}
  for (const item of records) installed[item.id] = item
  return { ...base, installed, mainExperience: main }
}

function stateWith(deviceId: string, records: InstallRecord[], main: string | null = null): ExtensionState {
  let state = withInstalls(emptyState(deviceId), KEY, records)
  state = withMainExperience(state, KEY, main)
  return state
}

// ----------------------------------------------------------------- parsing ---

test('a valid workspace parses, normalises defaults and serialises canonically like Core', () => {
  const parsed = parseWorkspace(JSON.stringify(sampleWorkspace()))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const workspace = parsed.value
  assert.equal(workspace.schema, WORKSPACE_SCHEMA)
  assert.deepEqual(workspace.host, {
    role: 'android',
    host_api: '1.0.0',
    platform: 'android',
    arch: 'arm64',
  })
  // Experiences are sorted by (id, version); absent main defaults to false.
  assert.deepEqual(
    workspace.experiences.map(item => [item.id, item.version, item.main, item.component]),
    [
      ['lr.legacy.one', '0.9.0', false, undefined],
      ['lr.test.unified', '1.0.0', true, 'lr.test.unified.exp'],
    ],
  )
  // Tabs are sorted by key; visible defaults to true when omitted.
  assert.deepEqual(workspace.layout?.tabs, [
    { key: 'home', visible: true },
    { key: 'library', visible: false },
  ])
  assert.equal(workspace.layout?.startup, 'last')
  assert.equal(workspace.layout?.last_tab, 'home')
  assert.equal(workspace.layout?.end_policy, 'nextEpisode')
  assert.deepEqual(workspace.preferences, { language: 'zh', theme: 'cinema', watchVolume: 80, autoNext: true })

  // Canonical output: defaults/absent optionals omitted, sorted, visible kept.
  const canonical = workspaceToObject(workspace)
  assert.deepEqual(canonical, {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: 'android', arch: 'arm64' },
    experiences: [
      { id: 'lr.legacy.one', version: '0.9.0', digest: DIGEST_TWO },
      { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, component: 'lr.test.unified.exp', main: true },
    ],
    layout: {
      startup: 'last',
      last_tab: 'home',
      end_policy: 'nextEpisode',
      tabs: [
        { key: 'home', visible: true },
        { key: 'library', visible: false },
      ],
    },
    preferences: { autoNext: true, language: 'zh', theme: 'cinema', watchVolume: 80 },
  })
  assert.deepEqual(Object.keys(canonical.preferences as object), ['autoNext', 'language', 'theme', 'watchVolume'])
  const text = serializeWorkspace(workspace)
  assert.equal(text, JSON.stringify(canonical))
  const reparsed = parseWorkspace(text)
  assert.equal(reparsed.ok, true)
  if (reparsed.ok) assert.deepEqual(workspaceToObject(reparsed.value), canonical)
  assert.deepEqual(validateWorkspace(JSON.stringify(sampleWorkspace())), parsed)
})

test('a pure-client workspace and explicit nulls are accepted', () => {
  const empty = parseWorkspace({
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: null, arch: null },
    experiences: [],
    layout: null,
    preferences: null,
  })
  assert.equal(empty.ok, true)
  if (!empty.ok) return
  assert.deepEqual(empty.value.experiences, [])
  assert.equal(empty.value.host.platform, undefined)
  assert.equal(empty.value.host.arch, undefined)
  assert.equal(empty.value.layout, undefined)
  assert.equal(empty.value.preferences, undefined)
  assert.deepEqual(workspaceToObject(empty.value), {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0' },
    experiences: [],
  })

  const withNulls = parseWorkspace({
    ...sampleWorkspace(),
    experiences: [
      { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, component: null, main: false },
    ],
    layout: { startup: null, last_tab: null, end_policy: null, tabs: [] },
  })
  assert.equal(withNulls.ok, true)
  if (withNulls.ok) {
    assert.equal(withNulls.value.experiences[0]!.component, undefined)
    assert.deepEqual(withNulls.value.layout, { tabs: [] })
    // An explicitly supplied empty layout stays serialised as `{}` (Core keeps
    // `Some(layout)`), while empty tabs are omitted.
    assert.deepEqual(workspaceToObject(withNulls.value).layout, {})
  }
})

test('forbidden field names are refused at any depth before schema validation', () => {
  const forbiddenKeys = [
    'path',
    'paths',
    'url',
    'token',
    'access_token',
    'refresh_token',
    'secret',
    'password',
    'credential',
    'authorization',
    'cookie',
    'grant',
    'grants',
    'permission',
    'permissions',
    'scope',
    'scope_digest',
    'device',
    'deviceId',
    'DeviceID',
    'device_id',
    'server',
    'serverId',
    'server_id',
    'account',
    'accountId',
    'userId',
    'user_id',
    'username',
    'source',
    'file',
    'files',
    'filename',
    'dir',
    'directory',
    'cwd',
    'private_key',
    'public_key',
    'signature',
  ]
  for (const key of forbiddenKeys) {
    const root = { ...sampleWorkspace(), [key]: 'x' }
    const result = parseError(root)
    assert.equal(result.code, 'forbidden_field', `root ${key}`)
    assert.equal(result.field, key)
  }
  // Nested in the typed sections and in untyped objects.
  for (const [mutate, field] of [
    [(value: any) => { value.host.device = 'phone' }, 'host.device'],
    [(value: any) => { value.experiences[0].path = '/sdcard/x' }, 'experiences[0].path'],
    [(value: any) => { value.experiences[1].grant = 'history.record' }, 'experiences[1].grant'],
    [(value: any) => { value.layout.path = '/tmp' }, 'layout.path'],
    [(value: any) => { value.layout.tabs[0].file = 'x.png' }, 'layout.tabs[0].file'],
    [(value: any) => { value.preferences.token = 'abc' }, 'preferences.token'],
    [(value: any) => { value.preferences.permissions = ['x'] }, 'preferences.permissions'],
    [(value: any) => { value.extra = { nested: { deviceId: 'x' } } }, 'extra.nested.deviceId'],
  ] as Array<[(value: any) => void, string]>) {
    const value: any = sampleWorkspace()
    mutate(value)
    const result = parseError(value)
    assert.equal(result.code, 'forbidden_field', field)
    assert.equal(result.field, field)
  }
  // The forbidden pre-scan wins over an unknown-field error elsewhere.
  const both: any = { ...sampleWorkspace(), extra: true }
  both.token = 'abc'
  assert.equal(parseError(both).code, 'forbidden_field')
})

test('unknown fields are refused at every level', () => {
  const cases: Array<[any, string]> = [
    [{ ...sampleWorkspace(), extra: 1 }, 'extra'],
    [(() => { const v: any = sampleWorkspace(); v.host.extra = 1; return v })(), 'host.extra'],
    [(() => { const v: any = sampleWorkspace(); v.experiences[0].entry = 'x'; return v })(), 'experiences[0].entry'],
    [(() => { const v: any = sampleWorkspace(); v.experiences[0].key = 'home'; return v })(), 'experiences[0].key'],
    [(() => { const v: any = sampleWorkspace(); v.experiences[0].host = { role: 'android' }; return v })(), 'experiences[0].host'],
    [(() => { const v: any = sampleWorkspace(); v.layout.extra = 1; return v })(), 'layout.extra'],
    [(() => { const v: any = sampleWorkspace(); v.layout.tabs[0].order = 1; return v })(), 'layout.tabs[0].order'],
  ]
  for (const [value, field] of cases) {
    const result = parseError(value)
    assert.equal(result.code, 'unknown_field', field)
    assert.equal(result.field, field)
  }
})

test('schema, type and limit errors carry Core codes and field paths', () => {
  assert.equal(parseError('not json').code, 'json_invalid')
  assert.equal(parseError('[]').code, 'json_invalid')
  assert.equal(parseError('"text"').code, 'json_invalid')
  assert.equal(parseError('null').code, 'json_invalid')
  assert.equal(parseError(42).code, 'json_invalid')
  assert.equal(parseError('x'.repeat(256 * 1024 + 1)).code, 'limit_exceeded')

  assert.equal(parseError({ ...sampleWorkspace(), schema: 'localreel.workspace/v2' }).code, 'schema_unsupported')
  assert.equal(parseError({ ...sampleWorkspace(), schema: 1 }).code, 'invalid_field')
  assert.equal(parseError({ host: sampleWorkspace().host, experiences: [] }).code, 'missing_field')
  assert.equal(parseWorkspace({ host: sampleWorkspace().host, experiences: [], schema: WORKSPACE_SCHEMA }).ok, true)
  assert.equal(parseError({ schema: WORKSPACE_SCHEMA, experiences: [] }).code, 'missing_field')
  assert.equal(parseError({ schema: WORKSPACE_SCHEMA, host: sampleWorkspace().host }).code, 'missing_field')
  assert.equal(parseError({ schema: WORKSPACE_SCHEMA, host: { host_api: '1.0.0' }, experiences: [] }).code, 'missing_field')
  assert.equal(parseError({ schema: WORKSPACE_SCHEMA, host: { role: 'android' }, experiences: [] }).code, 'missing_field')
  assert.equal(parseError({ schema: WORKSPACE_SCHEMA, host: { role: 'car', host_api: '1.0.0' }, experiences: [] }).code, 'invalid_field')
  assert.equal(
    parseError({ schema: WORKSPACE_SCHEMA, host: { role: 'android', host_api: 'one' }, experiences: [] }).code,
    'invalid_host_api',
  )
  assert.equal(
    parseError({ schema: WORKSPACE_SCHEMA, host: { role: 'android', host_api: '1.0.0', platform: 'amiga' }, experiences: [] }).code,
    'invalid_field',
  )
  assert.equal(
    parseError({ schema: WORKSPACE_SCHEMA, host: { role: 'android', host_api: '1.0.0', arch: 'mips' }, experiences: [] }).code,
    'invalid_field',
  )
  assert.equal(parseError({ schema: WORKSPACE_SCHEMA, host: { role: 'android', host_api: '1.0.0' }, experiences: 'none' }).code, 'invalid_field')

  const tooMany = { ...sampleWorkspace(), experiences: Array.from({ length: 129 }, (_, index) => ({ id: `lr.pkg.${index}`, version: '1.0.0', digest: DIGEST })) }
  assert.equal(parseError(tooMany).code, 'limit_exceeded')
  const duplicate = { ...sampleWorkspace(), experiences: [
    { id: 'lr.pkg.one', version: '1.0.0', digest: DIGEST },
    { id: 'lr.pkg.one', version: '1.0.0', digest: DIGEST_TWO },
  ] }
  assert.equal(parseError(duplicate).code, 'duplicate_experience')
  const twoMains = { ...sampleWorkspace(), experiences: [
    { id: 'lr.pkg.one', version: '1.0.0', digest: DIGEST, main: true },
    { id: 'lr.pkg.two', version: '1.0.0', digest: DIGEST, main: true },
  ] }
  assert.equal(parseError(twoMains).code, 'multiple_main')
  assert.equal(parseError({ ...sampleWorkspace(), experiences: [{ id: 'lr.pkg.one', version: '1.0.0', digest: DIGEST, main: 'yes' }] }).code, 'invalid_field')
  assert.equal(parseError({ ...sampleWorkspace(), experiences: [{ version: '1.0.0', digest: DIGEST }] }).code, 'missing_field')
  assert.equal(parseError({ ...sampleWorkspace(), experiences: [{ id: 'lr.pkg.one', digest: DIGEST }] }).code, 'missing_field')
  assert.equal(parseError({ ...sampleWorkspace(), experiences: [{ id: 'lr.pkg.one', version: '1.0.0' }] }).code, 'missing_field')
})

test('bad ids, versions, digests, layout keys and preferences are refused', () => {
  const withExperience = (patch: Record<string, unknown>) => ({ ...sampleWorkspace(), experiences: [{ id: 'lr.pkg.one', version: '1.0.0', digest: DIGEST, ...patch }] })
  for (const id of ['../evil', 'LR.Pkg', 'lr_pkg', 'lr..pkg', '.lr.pkg', 'lr.pkg.', '', '-lr', 'a'.repeat(65)]) {
    assert.equal(parseError(withExperience({ id })).code, 'invalid_id', JSON.stringify(id))
  }
  assert.equal(parseWorkspace(withExperience({ id: 'lr.pkg-one.2' })).ok, true)
  for (const version of ['1.0', 'v1.0.0', '1.0.0.0', '1.0.0/../../x', 'C:/x', '01.0.0?']) {
    assert.equal(parseError(withExperience({ version })).code, 'invalid_version', JSON.stringify(version))
  }
  assert.equal(parseWorkspace(withExperience({ version: '1.0.0-rc.1' })).ok, true)
  // Core's Version::parse trims, so surrounding whitespace is not a version error.
  assert.equal(parseWorkspace(withExperience({ version: ' 1.0.0 ' })).ok, true)
  for (const digest of ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), '', 'a'.repeat(65), 'x'.repeat(64)]) {
    assert.equal(parseError(withExperience({ digest })).code, 'invalid_digest', digest)
  }
  for (const component of ['../x', 'Bad.Component', 'cmp_bad', '']) {
    assert.equal(parseError(withExperience({ component })).code, 'invalid_id', component)
  }

  const layout = (patch: Record<string, unknown>) => ({ ...sampleWorkspace(), layout: { ...(sampleWorkspace().layout as object), ...patch } })
  assert.equal(parseError(layout({ startup: 'nowhere' })).code, 'invalid_field')
  assert.equal(parseError(layout({ last_tab: '../x' })).code, 'invalid_field')
  assert.equal(parseError(layout({ last_tab: 'http://host' })).code, 'invalid_field')
  assert.equal(parseError(layout({ last_tab: 'Home' })).code, 'invalid_field')
  assert.equal(parseError(layout({ last_tab: 'a'.repeat(33) })).code, 'invalid_field')
  assert.equal(parseError(layout({ end_policy: 'forever' })).code, 'invalid_field')
  assert.equal(parseError(layout({ tabs: 'home' })).code, 'invalid_field')
  assert.equal(parseError(layout({ tabs: null })).code, 'invalid_field')
  assert.equal(parseError(layout({ tabs: [{ key: 'home' }, { key: 'home' }] })).code, 'invalid_field')
  assert.equal(parseError(layout({ tabs: [{ key: '../x' }] })).code, 'invalid_field')
  assert.equal(parseError(layout({ tabs: [{ key: 'home', visible: 'yes' }] })).code, 'invalid_field')
  assert.equal(parseError(layout({ tabs: [{ visible: true }] })).code, 'missing_field')
  assert.equal(parseError(layout({ tabs: Array.from({ length: 65 }, (_, index) => ({ key: `t${index}` })) })).code, 'limit_exceeded')

  const prefs = (patch: Record<string, unknown>) => ({ ...sampleWorkspace(), preferences: { ...(sampleWorkspace().preferences as object), ...patch } })
  assert.equal(parseError(prefs({ unknownKey: 1 })).code, 'invalid_preference')
  assert.equal(parseError(prefs({ language: 'file://x' })).code, 'invalid_preference')
  assert.equal(parseError(prefs({ language: 'zh CN' })).code, 'invalid_preference')
  assert.equal(parseError(prefs({ language: 5 })).code, 'invalid_preference')
  assert.equal(parseError(prefs({ theme: [] })).code, 'invalid_field')
  assert.equal(parseError(prefs({ autoNext: 'yes' })).code, 'invalid_preference')
  assert.equal(parseError(prefs({ watchVolume: 101 })).code, 'invalid_preference')
  assert.equal(parseError(prefs({ watchVolume: -1 })).code, 'invalid_preference')
  assert.equal(parseError(prefs({ watchVolume: 1.5 })).code, 'invalid_field')
  assert.equal(parseError(prefs({ watchVolume: 'loud' })).code, 'invalid_preference')
  assert.equal(parseError({ ...sampleWorkspace(), preferences: Object.fromEntries(Array.from({ length: 33 }, (_, index) => [`key${index}`, 'x'])) }).code, 'limit_exceeded')
  assert.equal(parseWorkspace({ ...sampleWorkspace(), preferences: { language: 'zh_CN', theme: 'cinema-dark', watchVolume: 0 } }).ok, true)

  // Deep nesting hits the pre-scan limit before the unknown-field check.
  let deep: unknown = 'leaf'
  for (let index = 0; index < 20; index += 1) deep = [deep]
  assert.equal(parseError({ ...sampleWorkspace(), extra: deep }).code, 'limit_exceeded')
})

// ------------------------------------------------------------------ export ---

test('export carries only public refs, layout and whitelisted preferences', () => {
  const unified = record('lr.test.unified', {
    format: 'localreel.package',
    component: 'lr.test.unified.exp',
    publisher: 'lr.test',
    capabilities: ['history.write', 'media.read'],
    grants: ['history.record'],
    digest: DIGEST,
  })
  const legacy = record('lr.legacy.one', {
    version: '0.9.0',
    digest: DIGEST_TWO,
    capabilities: ['media.read'],
    grants: ['likes.write'],
  })
  const broken = record('lr.bad', { digest: 'not-a-digest' })
  const componentless = record('lr.test.componentless', {
    format: 'localreel.package',
    digest: DIGEST_TWO,
  })
  const base = accountWith([unified, legacy, broken, componentless], 'lr.test.unified')
  const account: AccountState = {
    ...base,
    startup: 'last',
    lastTab: 'home',
    endPolicy: 'nextEpisode',
    revision: 4,
  }
  const workspace = exportWorkspace(account, {
    tabs: ['library', 'home', 'home'],
    preferences: { language: 'zh', theme: 'cinema', watchVolume: 60, autoNext: false },
  })
  assert.equal(workspace.schema, WORKSPACE_SCHEMA)
  assert.deepEqual(workspace.host, {
    role: 'android',
    host_api: '1.0.0',
    platform: 'android',
    arch: 'arm64',
  })
  assert.deepEqual(
    workspace.experiences.map(item => ({ ...item })),
    [
      { id: 'lr.legacy.one', version: '0.9.0', digest: DIGEST_TWO, main: false },
      { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, component: 'lr.test.unified.exp', main: true },
    ],
  )
  assert.deepEqual(workspace.layout, {
    startup: 'last',
    last_tab: 'home',
    end_policy: 'nextEpisode',
    tabs: [
      { key: 'home', visible: true },
      { key: 'library', visible: true },
    ],
  })
  assert.deepEqual(workspace.preferences, { language: 'zh', theme: 'cinema', watchVolume: 60, autoNext: false })

  const text = serializeWorkspace(workspace)
  // Nothing private or sensitive reaches the exported document.
  for (const leak of [
    'server-1',
    'serverId',
    'userId',
    'deviceId',
    'history.record',
    'likes.write',
    'token',
    'grants',
    'permissions',
    '/data/',
    'http://',
    'C:\\\\',
  ]) {
    assert.equal(text.includes(leak), false, `export must not contain ${leak}`)
  }
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk)
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        assert.equal(FORBIDDEN_FIELDS.includes(key.toLowerCase()), false, `forbidden key ${key} in export`)
        walk(child)
      }
    }
  }
  walk(workspaceToObject(workspace))
  assert.equal(parseWorkspace(text).ok, true)

  // Without known tabs or preferences, those sections are omitted.
  const minimal = exportWorkspace(accountWith([legacy], null))
  assert.deepEqual(workspaceToObject(minimal), {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: 'android', arch: 'arm64' },
    experiences: [{ id: 'lr.legacy.one', version: '0.9.0', digest: DIGEST_TWO }],
  })
  // Invalid layout values are dropped rather than exported as an invalid file.
  const odd = exportWorkspace(
    { ...accountWith([legacy], 'lr.legacy.one'), startup: 'not-a-mode', lastTab: '../evil', endPolicy: 'forever' },
    { tabs: ['../bad', 'Home', 'home'] },
  )
  assert.deepEqual(odd.layout, { tabs: [{ key: 'home', visible: true }] })
})

// ---------------------------------------------------------- import preview ---

function unifiedCatalogEntry(
  overrides: Partial<UnifiedEntry> = {},
  previewOverrides: Partial<PreviewReport> = {},
): CatalogEntry {
  const unified: UnifiedEntry = {
    id: 'lr.test.unified',
    version: '1.0.0',
    format: 'localreel.package',
    kind: 'experience',
    digest: DIGEST,
    name: { en: 'Unified' },
    publisher: 'lr.test',
    roles: ['android'],
    components: [{ id: 'lr.test.unified.exp', runtime: 'declarative', required: true }],
    status: 'published',
    ...overrides,
  }
  return toCatalogEntry(unified, {
    status: 'applicable',
    blocked_reasons: [],
    package: { id: unified.id, version: unified.version, digest: unified.digest },
    selected: [{ component: 'lr.test.unified.exp', runtime: 'declarative' }],
    permissions: { added: [], existing: [], removed: [], requires_confirmation: false },
    dependencies: [],
    ...previewOverrides,
  })
}

function pathEntry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
  return {
    id: 'lr.legacy.one',
    version: '0.9.0',
    kind: 'experience',
    digest: DIGEST_TWO,
    bytes: 10,
    name: { en: 'Legacy' },
    capabilities: [],
    permissions: [],
    requires: [],
    conflicts: [],
    platforms: ['android'],
    host: { min: '1.0.0', max: '2.0.0' },
    published_at: 0,
    status: 'published',
    artifact_url: '/api/v1/extensions/lr.legacy.one/0.9.0/artifact',
    document_url: '/api/v1/extensions/lr.legacy.one/0.9.0/document',
    ...overrides,
  }
}

test('catalog and installed refs expose host-compatible component ids only', () => {
  const catalog = workspaceCatalogRefs([
    unifiedCatalogEntry(),
    unifiedCatalogEntry(
      { id: 'lr.test.blocked', components: [] },
      { status: 'not_applicable', blocked_reasons: ['no_matching_variant'], selected: [] },
    ),
    pathEntry(),
    pathEntry({ id: 'lr.withdrawn', status: 'withdrawn' }),
  ])
  assert.deepEqual(catalog, [
    { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, components: ['lr.test.unified.exp'] },
    { id: 'lr.test.blocked', version: '1.0.0', digest: DIGEST, components: [] },
    { id: 'lr.legacy.one', version: '0.9.0', digest: DIGEST_TWO, components: ['lr.legacy.one'] },
  ])
  const installed = workspaceInstalledRefs(accountWith([
    record('lr.test.unified', { format: 'localreel.package', component: 'lr.test.unified.exp' }),
    record('lr.legacy.one', { version: '0.9.0', digest: DIGEST_TWO }),
  ]))
  assert.deepEqual(installed, [
    { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, components: ['lr.test.unified.exp'] },
    { id: 'lr.legacy.one', version: '0.9.0', digest: DIGEST_TWO, components: ['lr.legacy.one'] },
  ])
})

test('import preview resolves, reports and never installs or grants', () => {
  const workspace: Workspace = {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: 'android', arch: 'arm64' },
    experiences: [
      { id: 'lr.test.installed', version: '1.0.0', digest: DIGEST, component: 'cmp.a', main: false },
      { id: 'lr.test.offer', version: '1.0.0', digest: DIGEST, component: 'cmp.b', main: true },
      { id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST, component: 'cmp.c', main: false },
      { id: 'lr.test.missing', version: '1.0.0', digest: DIGEST, main: false },
      { id: 'lr.test.badcomp', version: '1.0.0', digest: DIGEST, component: 'cmp.missing', main: false },
      { id: 'lr.test.nocomp', version: '1.0.0', digest: DIGEST, main: false },
    ],
    layout: { startup: 'last', last_tab: 'home' },
  }
  const installed: WorkspacePackageRef[] = [
    { id: 'lr.test.installed', version: '1.0.0', digest: DIGEST, components: ['cmp.a'] },
    { id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST_TWO, components: ['cmp.c'] },
  ]
  const catalog: WorkspacePackageRef[] = [
    { id: 'lr.test.offer', version: '1.0.0', digest: DIGEST, components: ['cmp.b'] },
    { id: 'lr.test.badcomp', version: '1.0.0', digest: DIGEST, components: ['cmp.e'] },
    { id: 'lr.test.nocomp', version: '1.0.0', digest: DIGEST, components: [] },
  ]
  const snapshot = JSON.stringify({ installed, catalog })
  const preview = planWorkspaceImport(workspace, { catalog, installed })
  assert.equal(JSON.stringify({ installed, catalog }), snapshot, 'preview must not mutate its inputs')

  assert.equal(preview.schema, WORKSPACE_SCHEMA)
  assert.deepEqual(preview.host, workspace.host)
  assert.deepEqual(preview.resolved, [
    { id: 'lr.test.installed', version: '1.0.0', digest: DIGEST, component: 'cmp.a', main: false, installed: true },
    { id: 'lr.test.offer', version: '1.0.0', digest: DIGEST, component: 'cmp.b', main: true, installed: false },
  ])
  assert.deepEqual(preview.missing, [
    { id: 'lr.test.missing', version: '1.0.0', digest: DIGEST, main: false },
  ])
  assert.deepEqual(preview.incompatible, [
    { id: 'lr.test.badcomp', version: '1.0.0', digest: DIGEST, component: 'cmp.missing', main: false, reason: 'component_unavailable' },
    { id: 'lr.test.nocomp', version: '1.0.0', digest: DIGEST, main: false, reason: 'no_compatible_component' },
  ])
  assert.deepEqual(preview.digest_mismatch, [
    { id: 'lr.test.mismatch', version: '1.0.0', component: 'cmp.c', main: false, expected_digest: DIGEST, actual_digest: DIGEST_TWO },
  ])
  assert.equal(preview.main_missing, false, 'the main ref resolved from the catalogue (not installed yet)')
  assert.equal(workspaceImportPreview, planWorkspaceImport)

  // Nothing was installed, granted, or written into any account.
  assert.deepEqual(installed.map(item => item.id), ['lr.test.installed', 'lr.test.mismatch'])
  const serialized = JSON.stringify(preview)
  for (const forbidden of ['grant', 'permission', 'token', 'deviceId', 'serverId', 'path', 'url']) {
    assert.equal(serialized.toLowerCase().includes(`"${forbidden.toLowerCase()}"`), false)
  }

  // A main ref that did not resolve sets main_missing; a workspace with no
  // main flag reports false and changes nothing on apply.
  const missingMain: Workspace = {
    ...workspace,
    experiences: [
      { id: 'lr.test.installed', version: '1.0.0', digest: DIGEST, component: 'cmp.a', main: false },
      { id: 'lr.test.absent', version: '1.0.0', digest: DIGEST, main: true },
    ],
  }
  const missingPreview = planWorkspaceImport(missingMain, { catalog, installed })
  assert.equal(missingPreview.main_missing, true)

  // Matching order: an installed copy with another digest does not shadow a
  // catalogue copy that matches the pinned digest.
  const catalogWins = planWorkspaceImport(
    { ...workspace, experiences: [{ id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST, component: 'cmp.c', main: false }] },
    {
      catalog: [{ id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST, components: ['cmp.c'] }],
      installed: [{ id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST_TWO, components: ['cmp.c'] }],
    },
  )
  assert.deepEqual(catalogWins.resolved, [
    { id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST, component: 'cmp.c', main: false, installed: false },
  ])
  assert.deepEqual(catalogWins.digest_mismatch, [])
  // ...symmetrically, an installed matching copy wins over the catalogue.
  const installedWins = planWorkspaceImport(
    { ...workspace, experiences: [{ id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST, component: 'cmp.c', main: false }] },
    {
      catalog: [{ id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST_TWO, components: ['cmp.c'] }],
      installed: [{ id: 'lr.test.mismatch', version: '1.0.0', digest: DIGEST, components: ['cmp.c'] }],
    },
  )
  assert.equal(installedWins.resolved[0]?.installed, true)
})

// ------------------------------------------------------------------- apply ---

test('apply only moves pointers to installed matching refs and never installs or grants', () => {
  const installedRecord = record('lr.installed', {
    capabilities: ['media.read', 'history.write'],
    grants: ['history.record'],
  })
  const otherRecord = record('lr.other')
  let state = stateWith('device-aaaa', [installedRecord, otherRecord], 'lr.other')
  state = withRevision(state, KEY, 5)
  state = withSafeBoot(state, KEY, true)
  state = withInstalls(state, 'server-1|2', [record('lr.second.account')])
  const installedBefore = JSON.stringify(state.accounts[KEY]!.installed)
  const otherAccountBefore = JSON.stringify(state.accounts['server-1|2'])

  const workspace: Workspace = {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: 'android', arch: 'arm64' },
    experiences: [
      { id: 'lr.installed', version: '1.0.0', digest: DIGEST, main: true },
      { id: 'lr.offer.only', version: '1.0.0', digest: DIGEST_TWO, main: false },
    ],
    layout: {
      startup: 'last',
      last_tab: 'home',
      end_policy: 'loop',
      tabs: [{ key: 'home', visible: true }],
    },
    preferences: { language: 'zh', watchVolume: 30 },
  }
  const preview = planWorkspaceImport(workspace, {
    catalog: [{ id: 'lr.offer.only', version: '1.0.0', digest: DIGEST_TWO, components: ['lr.offer.only'] }],
    installed: workspaceInstalledRefs(state.accounts[KEY]!),
  })
  assert.equal(preview.resolved.find(item => item.id === 'lr.installed')?.installed, true)
  assert.equal(preview.resolved.find(item => item.id === 'lr.offer.only')?.installed, false)

  const result = applyWorkspace(state, KEY, workspace, preview, { availableTabs: ['home', 'library'] })
  assert.equal(result.changed, true)
  assert.deepEqual(result.refused, [])
  assert.deepEqual(result.notes.sort(), ['preferences_for_host', 'tabs_for_host'])
  const account = result.state.accounts[KEY]!
  assert.equal(account.mainExperience, 'lr.installed')
  assert.equal(account.startup, 'last')
  assert.equal(account.lastTab, 'home')
  assert.equal(account.endPolicy, 'loop')
  assert.equal(account.safeBoot, true, 'safe boot flag is preserved')
  assert.equal(account.revision, 5)
  assert.equal(JSON.stringify(account.installed), installedBefore, 'no install, update or grant changed')
  assert.equal(JSON.stringify(result.state.accounts['server-1|2']), otherAccountBefore)
  assert.equal(result.state.deviceId, 'device-aaaa')
  // Tabs and host preferences are returned for the host (T20); they are not
  // smuggled into extension account state.
  assert.deepEqual(result.applied.tabs, [{ key: 'home', visible: true }])
  assert.deepEqual(result.applied.preferences, { language: 'zh', watchVolume: 30 })
  assert.equal((account as unknown as Record<string, unknown>).preferences, undefined)
  assert.equal((account as unknown as Record<string, unknown>).tabs, undefined)
  assert.equal('lr.offer.only' in account.installed, false, 'apply never installs a catalogue-only ref')
})

test('apply falls back to the default interface when the workspace main is missing, mismatched or not installed', () => {
  const installedRecord = record('lr.installed', { digest: DIGEST })
  let state = stateWith('device-aaaa', [installedRecord], 'lr.installed')

  const workspace = (mainDigest: string, mainVersion = '1.0.0'): Workspace => ({
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: 'android', arch: 'arm64' },
    experiences: [
      { id: 'lr.installed', version: mainVersion, digest: mainDigest, main: true },
    ],
  })

  // Same version with another digest and nothing in the catalogue to satisfy
  // it: the import is a digest mismatch, not an install opportunity.
  const mismatched = workspace(DIGEST_TWO)
  const mismatchPreview = planWorkspaceImport(mismatched, {
    catalog: [],
    installed: workspaceInstalledRefs(state.accounts[KEY]!),
  })
  assert.equal(mismatchPreview.digest_mismatch.length, 1)
  assert.equal(mismatchPreview.main_missing, true)
  const mismatchResult = applyWorkspace(state, KEY, mismatched, mismatchPreview)
  assert.equal(mismatchResult.state.accounts[KEY]!.mainExperience, null)
  assert.ok(mismatchResult.notes.includes('main_digest_mismatch'))
  assert.equal(
    JSON.stringify(mismatchResult.state.accounts[KEY]!.installed),
    JSON.stringify(state.accounts[KEY]!.installed),
  )

  // Offered by the server but not installed here: the preview resolves it with
  // installed=false, and applying refuses to install and clears the main pointer.
  const offered = workspace(DIGEST_TWO)
  const offerPreview = planWorkspaceImport(offered, {
    catalog: [{ id: 'lr.installed', version: '1.0.0', digest: DIGEST_TWO, components: ['lr.installed'] }],
    installed: workspaceInstalledRefs(state.accounts[KEY]!),
  })
  assert.equal(offerPreview.resolved[0]?.installed, false)
  const notInstalled = applyWorkspace(state, KEY, offered, offerPreview)
  assert.equal(notInstalled.state.accounts[KEY]!.mainExperience, null)
  assert.ok(notInstalled.notes.includes('main_not_installed'))
  assert.equal(
    JSON.stringify(notInstalled.state.accounts[KEY]!.installed),
    JSON.stringify(state.accounts[KEY]!.installed),
  )

  // Installed at a matching digest: main is applied.
  const exact = workspace(DIGEST)
  const exactPreview = planWorkspaceImport(exact, { catalog: [], installed: workspaceInstalledRefs(state.accounts[KEY]!) })
  const applied = applyWorkspace(state, KEY, exact, exactPreview)
  assert.equal(applied.state.accounts[KEY]!.mainExperience, 'lr.installed')

  // Missing from both installed and catalogue: default interface and a note.
  const missing: Workspace = {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0' },
    experiences: [{ id: 'lr.ghost', version: '1.0.0', digest: DIGEST, main: true }],
  }
  const missingPreview = planWorkspaceImport(missing, { catalog: [], installed: [] })
  assert.equal(missingPreview.main_missing, true)
  const missingResult = applyWorkspace(state, KEY, missing, missingPreview)
  assert.equal(missingResult.state.accounts[KEY]!.mainExperience, null)
  assert.ok(missingResult.notes.includes('main_missing'))
  assert.equal(JSON.stringify(missingResult.state.accounts[KEY]!.installed), JSON.stringify(state.accounts[KEY]!.installed))

  // A workspace with no main flag must not change the current main.
  state = withMainExperience(state, KEY, 'lr.installed')
  const noMain: Workspace = {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0' },
    experiences: [{ id: 'lr.installed', version: '1.0.0', digest: DIGEST, main: false }],
  }
  const noMainResult = applyWorkspace(state, KEY, noMain, planWorkspaceImport(noMain, { catalog: [], installed: [] }))
  assert.equal(noMainResult.state.accounts[KEY]!.mainExperience, 'lr.installed')
  assert.equal(noMainResult.changed, false)
})

test('apply checks the selected component, host and layout targets, and reports what the host must do', () => {
  const unifiedRecord = record('lr.test.unified', {
    format: 'localreel.package',
    component: 'cmp.a',
    digest: DIGEST,
  })
  let state = stateWith('device-aaaa', [unifiedRecord], 'lr.test.unified')

  // Installed with another component: the workspace ref does not match.
  const wrongComponent: Workspace = {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0' },
    experiences: [{ id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, component: 'cmp.b', main: true }],
  }
  const wrongPreview = planWorkspaceImport(wrongComponent, {
    catalog: [],
    installed: workspaceInstalledRefs(state.accounts[KEY]!),
  })
  assert.equal(wrongPreview.incompatible[0]?.reason, 'component_unavailable')
  const wrongResult = applyWorkspace(state, KEY, wrongComponent, wrongPreview)
  assert.equal(wrongResult.state.accounts[KEY]!.mainExperience, null)
  assert.ok(wrongResult.notes.includes('main_incompatible'))

  // A non-Android host is refused wholesale; state stays the same object.
  const desktop: Workspace = {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'desktop', host_api: '1.0.0', platform: 'windows' },
    experiences: [{ id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, component: 'cmp.a', main: true }],
  }
  const desktopPreview = planWorkspaceImport(desktop, { catalog: [], installed: [] })
  const desktopResult = applyWorkspace(state, KEY, desktop, desktopPreview)
  assert.equal(desktopResult.state, state)
  assert.deepEqual(desktopResult.refused, ['host_mismatch'])

  // Layout: an unavailable last tab clears to null; `page` startup is not a
  // host tab choice and is left alone with a note.
  const layout: Workspace = {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: '1.0.0', platform: 'android' },
    experiences: [{ id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, component: 'cmp.a', main: true }],
    layout: { startup: 'page', last_tab: 'gone', end_policy: 'pause' },
  }
  state = {
    ...state,
    accounts: { ...state.accounts, [KEY]: { ...state.accounts[KEY]!, startup: 'library', lastTab: 'home' } },
  }
  const preview = planWorkspaceImport(layout, { catalog: [], installed: workspaceInstalledRefs(state.accounts[KEY]!) })
  const result = applyWorkspace(state, KEY, layout, preview, { availableTabs: ['home'] })
  assert.equal(result.state.accounts[KEY]!.startup, 'library')
  assert.equal(result.state.accounts[KEY]!.lastTab, null)
  assert.equal(result.state.accounts[KEY]!.endPolicy, 'pause')
  assert.ok(result.notes.includes('startup_page_unsupported'))
  assert.ok(result.notes.includes('last_tab_unavailable'))
  assert.equal(result.state.accounts[KEY]!.mainExperience, 'lr.test.unified')
})

test('a workspace exported on one device restores only after the refs are installed elsewhere', () => {
  const unifiedRecord = record('lr.test.unified', {
    format: 'localreel.package',
    component: 'lr.test.unified.exp',
    digest: DIGEST,
  })
  const legacyRecord = record('lr.legacy.one', { version: '0.9.0', digest: DIGEST_TWO })
  let source = stateWith('device-aaaa', [unifiedRecord, legacyRecord], 'lr.test.unified')
  source = {
    ...source,
    accounts: {
      ...source.accounts,
      [KEY]: { ...source.accounts[KEY]!, startup: 'last', lastTab: 'home', endPolicy: 'nextEpisode' },
    },
  }
  const exported = exportWorkspace(source.accounts[KEY]!)
  const text = serializeWorkspace(exported)

  // Device B starts empty; the server offers both packages.
  const catalog: WorkspacePackageRef[] = [
    { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST, components: ['lr.test.unified.exp'] },
    { id: 'lr.legacy.one', version: '0.9.0', digest: DIGEST_TWO, components: ['lr.legacy.one'] },
  ]
  let phoneB = emptyState('device-bbbb')
  const parsed = parseWorkspace(text)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const previewB = planWorkspaceImport(parsed.value, {
    catalog,
    installed: workspaceInstalledRefs(emptyAccount()),
  })
  assert.equal(previewB.main_missing, false)
  assert.deepEqual(previewB.resolved.map(item => [item.id, item.installed]), [
    ['lr.legacy.one', false],
    ['lr.test.unified', false],
  ])
  // Applying before installing changes nothing except clearing a main pointer
  // that did not exist; no package appears.
  const beforeInstall = applyWorkspace(phoneB, KEY, parsed.value, previewB)
  assert.deepEqual(Object.keys(beforeInstall.state.accounts[KEY]?.installed ?? {}), [])
  assert.equal(beforeInstall.state.accounts[KEY]?.mainExperience ?? null, null)
  assert.ok(beforeInstall.notes.includes('main_not_installed'))

  // The person explicitly installs both packages; only now does the workspace
  // apply the main experience and layout.
  phoneB = withInstalls(phoneB, KEY, [unifiedRecord, legacyRecord])
  phoneB = { ...phoneB, accounts: { ...phoneB.accounts, [KEY]: { ...phoneB.accounts[KEY]!, startup: 'library' } } }
  const previewAfter = planWorkspaceImport(parsed.value, {
    catalog,
    installed: workspaceInstalledRefs(phoneB.accounts[KEY]!),
  })
  assert.ok(previewAfter.resolved.every(item => item.installed))
  const applied = applyWorkspace(phoneB, KEY, parsed.value, previewAfter)
  assert.equal(applied.state.accounts[KEY]!.mainExperience, 'lr.test.unified')
  assert.equal(applied.state.accounts[KEY]!.startup, 'last')
  assert.equal(JSON.stringify(applied.state.accounts[KEY]!.installed), JSON.stringify(phoneB.accounts[KEY]!.installed))
})

import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  CatalogEntry,
  CatalogResponse,
  PreviewReport,
  UnifiedEntry,
} from './api.ts'
import { SCHEMA, type ExperienceDocument } from './schema.ts'
import { emptyAccount, type AccountState, type InstallRecord } from './state.ts'
import {
  buildDeviceEnvironment,
  catalogWithdrawals,
  declaredCapabilities,
  declaredPermissions,
  incompatibleKeys,
  inspectUnifiedSelection,
  isUnifiedEntry,
  mergeUnifiedCatalog,
  planUnifiedInstall,
  previewUnavailable,
  toCatalogEntry,
  unifiedWithdrawals,
} from './unified.ts'

/**
 * Unified (`.lrplug`) mapping rules, without a server.
 *
 * The server owns validation and selection; these tests pin the device-side
 * contract: what environment is sent (and what is never sent), how a report maps
 * onto the existing catalogue entry shape, and the exactly-one-declarative rule.
 */

const DIGEST = 'a'.repeat(64)
const DIGEST_TWO = 'b'.repeat(64)
const COMPONENT = 'lr.test.unified.exp'
const PACKAGE_ID = 'lr.test.unified'

function document(id: string): ExperienceDocument {
  return {
    schema: SCHEMA,
    id,
    api: 1,
    pages: { home: { node: { type: 'stack', children: [{ type: 'text', text: { en: 'Hi' } }] } } },
    tabs: [{ key: 'home', label: { en: 'Home' }, icon: 'clapperboard', page: 'home' }],
    profile: [],
    settings: [],
  }
}

function record(id: string, overrides: Partial<InstallRecord> = {}): InstallRecord {
  return {
    id,
    version: '1.0.0',
    digest: DIGEST,
    installedAt: 1,
    capabilities: ['media.read'],
    grants: ['history.record'],
    document: document(id),
    ...overrides,
  }
}

function account(overrides: Partial<AccountState> = {}): AccountState {
  return { ...emptyAccount(), ...overrides }
}

function unifiedEntry(overrides: Partial<UnifiedEntry> = {}): UnifiedEntry {
  return {
    id: PACKAGE_ID,
    version: '1.0.0',
    format: 'localreel.package',
    kind: 'experience',
    digest: DIGEST,
    bytes: 1001,
    name: { en: 'Unified sample', zh: '统一示例' },
    description: { en: 'Sample' },
    publisher: 'lr.test',
    license: null,
    roles: ['android'],
    components: [
      {
        id: COMPONENT,
        group: 'experience',
        required: true,
        roles: ['android'],
        runtime: 'declarative',
        permissions: ['history.record'],
        capabilities: ['media.read', 'library.browse', 'history.write'],
        provides: [{ capability: 'history.events', version: '1.0.0' }],
      },
    ],
    status: 'published',
    published_at: 10,
    published_by: 'admin',
    artifact_url: `/api/v1/extensions/${PACKAGE_ID}/1.0.0/artifact`,
    preview_url: '/api/v1/extensions/preview',
    ...overrides,
  }
}

function previewOf(overrides: Partial<PreviewReport> = {}): PreviewReport {
  return {
    status: 'applicable',
    blocked_reasons: [],
    package: {
      format: 'localreel.package',
      format_version: 1,
      origin: 'localreel.package/v1',
      id: PACKAGE_ID,
      version: '1.0.0',
      publisher: 'lr.test',
      digest: DIGEST,
      signature: 'unverified',
    },
    selected: [
      { component: COMPONENT, group: 'experience', runtime: 'declarative', match: 'exact', required: true },
    ],
    dependencies: [
      { capability: 'media.read', range: '^1.0.0', required_by: COMPONENT, required: true, status: 'satisfied', provider: 'host', provider_source: 'host' },
      { capability: 'library.browse', range: '^1.0.0', required_by: COMPONENT, required: true, status: 'satisfied', provider: 'host', provider_source: 'host' },
      { capability: 'history.write', range: '^1.0.0', required_by: COMPONENT, required: true, status: 'satisfied', provider: 'host', provider_source: 'host' },
    ],
    permissions: {
      added: ['history.record'],
      existing: [],
      removed: [],
      requires_confirmation: true,
    },
    conflicts: [],
    would_activate: [COMPONENT],
    ...overrides,
  }
}

test('the device environment reports installed packages and grants, never credentials or paths', () => {
  const installed = account({
    installed: {
      'lr.test.unified': record('lr.test.unified', {
        format: 'localreel.package',
        component: COMPONENT,
        publisher: 'lr.test',
        provides: ['history.events'],
        grants: ['history.record', 'likes.write'],
      }),
      'lr.legacy.one': record('lr.legacy.one', {
        capabilities: ['media.read', 'series.read'],
        grants: ['history.record'],
      }),
    },
  })
  const environment = buildDeviceEnvironment(installed)

  assert.equal(environment.role, 'android')
  assert.equal(environment.platform, 'android')
  assert.equal(environment.arch, 'arm64')
  assert.equal(environment.host_api, '1.0.0')
  assert.deepEqual(environment.supported_runtimes, ['declarative'])
  assert.ok(environment.host_capabilities.some(cap => cap.name === 'media.read'))
  assert.ok(environment.host_capabilities.some(cap => cap.name === 'history.write'))
  assert.equal(environment.subject, undefined)
  assert.equal(environment.source, undefined)
  assert.equal(environment.device, undefined)

  const unified = environment.installed.find(item => item.id === 'lr.test.unified')
  assert.ok(unified)
  assert.equal(unified.publisher, 'lr.test')
  assert.equal(unified.digest, DIGEST)
  assert.deepEqual(unified.components, [
    {
      id: COMPONENT,
      active: true,
      provides: [{ name: 'history.events', version: '1.0.0' }],
    },
  ])

  // A legacy experience's capabilities are what it asks the host for, not
  // capabilities it provides to other packages.
  const legacy = environment.installed.find(item => item.id === 'lr.legacy.one')
  assert.ok(legacy)
  assert.deepEqual(legacy.components, [])
  assert.deepEqual(legacy.provides, [])

  assert.deepEqual(environment.grants, [
    { component: 'lr.legacy.one/lr.legacy.one', permission: 'history.record', scope_digest: '' },
    { component: 'lr.test.unified/lr.test.unified.exp', permission: 'history.record', scope_digest: '' },
    { component: 'lr.test.unified/lr.test.unified.exp', permission: 'likes.write', scope_digest: '' },
  ])

  const serialized = JSON.stringify(environment)
  for (const leak of ['secret-token', 'http://', 'https://', 'server-id', 'user-42', 'device-abc', '/data/', 'C:\\\\']) {
    assert.equal(serialized.includes(leak), false, `environment must not carry ${leak}`)
  }
  // The cloud arch override is a plain label, not an identity.
  assert.equal(buildDeviceEnvironment(installed, { arch: 'x64' }).arch, 'x64')
})

test('exactly one declarative component is required, and permissions map onto the old shape', () => {
  const preview = previewOf()
  const entry = toCatalogEntry(unifiedEntry(), preview)

  assert.equal(entry.id, PACKAGE_ID)
  assert.equal(entry.version, '1.0.0')
  assert.equal(entry.format, 'localreel.package')
  assert.equal(entry.component, COMPONENT)
  assert.equal(entry.publisher, 'lr.test')
  assert.equal(entry.incompatible, undefined)
  assert.equal(entry.document_url, `/api/v1/extensions/${PACKAGE_ID}/1.0.0/components/${COMPONENT}/document`)
  assert.equal(entry.artifact_url, `/api/v1/extensions/${PACKAGE_ID}/1.0.0/artifact`)
  // Permissions are the declared ones; capabilities are the required ones the
  // host features consult (history.write + history.record gate history).
  assert.deepEqual(entry.permissions, ['history.record'])
  assert.deepEqual(entry.capabilities, ['history.write', 'library.browse', 'media.read'])
  assert.deepEqual(entry.provides, ['history.events'])
  assert.deepEqual(entry.requires, [])
  assert.deepEqual(entry.conflicts, [])
  assert.equal(entry.kind, 'experience')
  assert.equal(entry.preview, preview)
  assert.equal(isUnifiedEntry(entry), true)
  assert.equal(previewUnavailable(entry), false)

  const plan = planUnifiedInstall(preview, entry)
  assert.equal(plan.ok, true)
  if (plan.ok) {
    assert.equal(plan.plan.component, COMPONENT)
    assert.deepEqual(plan.plan.permissions, ['history.record'])
    assert.deepEqual(plan.plan.capabilities, ['history.write', 'library.browse', 'media.read'])
    assert.deepEqual(plan.plan.permissionsAdded, ['history.record'])
    assert.equal(plan.plan.requiresConfirmation, true)
  }
})

test('zero or several selected components are explicitly incompatible, never installable', () => {
  const noMatch = previewOf({
    status: 'not_applicable',
    selected: [],
    blocked_reasons: ['no_matching_variant'],
    permissions: { added: [], existing: [], removed: [], requires_confirmation: false },
  })
  assert.equal(inspectUnifiedSelection(noMatch).error, 'no_matching_variant')
  const noMatchEntry = toCatalogEntry(unifiedEntry({ components: [] }), noMatch)
  assert.equal(noMatchEntry.incompatible, 'no_matching_variant')
  assert.equal(noMatchEntry.component, undefined)
  assert.equal(planUnifiedInstall(noMatch, noMatchEntry).ok, false)

  // A selected component this host cannot run is also not applicable.
  const processOnly = previewOf({
    selected: [{ component: 'lr.test.plugin.process', group: 'plugin', runtime: 'process', required: true }],
  })
  assert.equal(inspectUnifiedSelection(processOnly).error, 'no_matching_variant')

  const multiple = previewOf({
    selected: [
      { component: COMPONENT, group: 'experience', runtime: 'declarative', required: true },
      { component: 'lr.test.unified.second', group: 'experience-2', runtime: 'declarative', required: true },
    ],
  })
  assert.equal(inspectUnifiedSelection(multiple).error, 'multiple_components_unsupported')
  const multipleEntry = toCatalogEntry(unifiedEntry(), multiple)
  assert.equal(multipleEntry.incompatible, 'multiple_components_unsupported')
  assert.equal(multipleEntry.component, undefined)
  const multiplePlan = planUnifiedInstall(multiple, multipleEntry)
  assert.equal(multiplePlan.ok, false)
  if (!multiplePlan.ok) assert.equal(multiplePlan.code, 'multiple_components_unsupported')

  // One declarative plus a non-declarative selection is refused too.
  const mixed = previewOf({
    selected: [
      { component: COMPONENT, group: 'experience', runtime: 'declarative', required: true },
      { component: 'lr.test.unified.web', group: 'web', runtime: 'web', required: true },
    ],
  })
  assert.equal(inspectUnifiedSelection(mixed).error, 'runtime_unsupported')
  assert.equal(toCatalogEntry(unifiedEntry(), mixed).incompatible, 'runtime_unsupported')
})

test('a blocked preview is not installable and shows its stable reason', () => {
  const blocked = previewOf({
    status: 'blocked',
    blocked_reasons: ['missing_required_capability'],
    dependencies: [
      { capability: 'media.read', required_by: COMPONENT, required: true, status: 'satisfied' },
      { capability: 'history.write', required_by: COMPONENT, required: true, status: 'missing' },
    ],
    permissions: { added: ['history.record'], existing: [], removed: [], requires_confirmation: true },
  })
  const entry = toCatalogEntry(unifiedEntry(), blocked)
  assert.equal(entry.incompatible, 'missing_required_capability')
  // The selected component is still shown so the person can see what the
  // package wanted, but there is no install.
  assert.equal(entry.component, COMPONENT)
  assert.deepEqual(entry.permissions, ['history.record'])
  assert.deepEqual(entry.capabilities, ['media.read'])
  const plan = planUnifiedInstall(blocked, entry)
  assert.equal(plan.ok, false)
  if (!plan.ok) assert.equal(plan.code, 'missing_required_capability')

  const conflict = previewOf({ status: 'blocked', blocked_reasons: ['conflict'] })
  assert.equal(toCatalogEntry(unifiedEntry(), conflict).incompatible, 'conflict')
  assert.equal(planUnifiedInstall(conflict, entry).ok, false)
})

test('a failed preview keeps the entry visible but not installable, and is marked transient', () => {
  const entry = toCatalogEntry(unifiedEntry(), null, { failure: 'network' })
  assert.equal(entry.incompatible, 'network')
  assert.equal(entry.previewUnavailable, true)
  assert.equal(previewUnavailable(entry), true)
  assert.equal(entry.id, PACKAGE_ID)
  assert.equal(entry.status, 'published')
  assert.deepEqual(entry.permissions, ['history.record'])
  assert.deepEqual(entry.capabilities, ['history.write', 'library.browse', 'media.read'])
  const plan = planUnifiedInstall(previewOf(), entry)
  // A plan only exists against a live preview; callers always fetch one.
  assert.equal(plan.ok, true)
})

test('an explicit empty permission report clears cached and declared permissions', () => {
  const cached = toCatalogEntry(unifiedEntry(), previewOf())
  assert.deepEqual(cached.permissions, ['history.record'])
  const cleared = previewOf({
    permissions: { added: [], existing: [], removed: ['history.record'], requires_confirmation: false },
  })
  const plan = planUnifiedInstall(cleared, cached)
  assert.ok(plan.ok)
  assert.deepEqual(plan.plan.permissions, [])
  assert.deepEqual(toCatalogEntry(unifiedEntry(), cleared).permissions, [])
  const absent = previewOf()
  delete absent.permissions
  const fallback = planUnifiedInstall(absent, cached)
  assert.ok(fallback.ok)
  assert.deepEqual(fallback.plan.permissions, cached.permissions)
  assert.equal(fallback.plan.requiresConfirmation, true)
})

test('the preview controls permissions, confirmation, removed grants and stale components', () => {
  const samePermissions = previewOf({
    permissions: {
      added: [],
      existing: ['history.record'],
      removed: ['likes.write'],
      requires_confirmation: false,
    },
  })
  const entry = toCatalogEntry(unifiedEntry(), samePermissions)
  assert.deepEqual(entry.permissions, ['history.record'])
  const plan = planUnifiedInstall(samePermissions, entry)
  assert.equal(plan.ok, true)
  if (plan.ok) {
    assert.deepEqual(plan.plan.permissions, ['history.record'])
    assert.deepEqual(plan.plan.permissionsAdded, [])
    assert.equal(plan.plan.requiresConfirmation, false)
  }

  // A fresh preview that selects a different component wins over the cached
  // entry's component; the plan reports what will actually be installed.
  const changed = previewOf({
    selected: [{ component: 'lr.test.unified.exp2', group: 'experience', runtime: 'declarative', required: true }],
    dependencies: [{ capability: 'media.read', required_by: 'lr.test.unified.exp2', required: true, status: 'satisfied' }],
    permissions: { added: [], existing: ['history.record'], removed: [], requires_confirmation: false },
  })
  const moved = planUnifiedInstall(changed, entry)
  assert.equal(moved.ok, true)
  if (moved.ok) {
    assert.equal(moved.plan.component, 'lr.test.unified.exp2')
    assert.deepEqual(moved.plan.capabilities, ['media.read'])
  }

  // Identity pins: a report for other bytes/version/id is refused.
  assert.equal(planUnifiedInstall(previewOf({ package: { ...previewOf().package!, digest: DIGEST_TWO } }), entry).ok, false)
  const version = planUnifiedInstall(previewOf({ package: { ...previewOf().package!, version: '2.0.0' } }), entry)
  assert.equal(version.ok, false)
  if (!version.ok) assert.equal(version.code, 'version_mismatch')
  const other = planUnifiedInstall(previewOf({ package: { ...previewOf().package!, id: 'lr.other' } }), entry)
  assert.equal(other.ok, false)
  if (!other.ok) assert.equal(other.code, 'package_mismatch')
  const digest = planUnifiedInstall(previewOf({ package: { ...previewOf().package!, digest: DIGEST_TWO } }), entry)
  assert.equal(digest.ok, false)
  if (!digest.ok) assert.equal(digest.code, 'digest_mismatch')
})

test('transient preview failures never make an installed main experience fall back', () => {
  const failed = toCatalogEntry(unifiedEntry(), null, { failure: 'timeout' })
  // A server error code (for example a 404/not_found during a race) is also a
  // failed preview, not a verdict that the installed copy is unusable.
  const raced = toCatalogEntry(unifiedEntry({ id: 'lr.test.raced' }), null, { failure: 'not_found' })
  const blocked = toCatalogEntry(unifiedEntry({ id: 'lr.test.blocked' }), previewOf({
    status: 'blocked',
    blocked_reasons: ['missing_required_capability'],
    package: { ...previewOf().package!, id: 'lr.test.blocked' },
  }))
  const legacyIncompatible: CatalogEntry = {
    ...blocked,
    id: 'lr.legacy.bad',
    format: undefined,
    incompatible: 'host_incompatible',
  }
  const keys = incompatibleKeys([failed, raced, blocked, legacyIncompatible])
  assert.deepEqual(keys, ['lr.test.blocked@1.0.0', 'lr.legacy.bad@1.0.0'])
  assert.equal(previewUnavailable(failed), true)
  assert.equal(previewUnavailable(raced), true)
  assert.equal(previewUnavailable(blocked), false)
})

test('withdrawn unified versions flatten into the legacy withdrawal list', () => {
  assert.deepEqual(
    unifiedWithdrawals(
      [unifiedEntry({ status: 'published' }), unifiedEntry({ id: 'lr.test.gone', status: 'withdrawn' })],
      [{ id: 'lr.test.old', version: '0.9.0', at: 5 }],
    ),
    [
      { id: 'lr.test.old', version: '0.9.0', at: 5 },
      { id: 'lr.test.gone', version: '1.0.0', at: null },
    ],
  )
})

test('legacy catalogue fields stay untouched when unified entries and withdrawals are merged', () => {
  const legacyEntry: CatalogEntry = {
    id: 'lr.legacy.one',
    version: '1.0.0',
    kind: 'experience',
    digest: DIGEST_TWO,
    bytes: 42,
    name: { en: 'Legacy one' },
    capabilities: ['media.read'],
    permissions: [],
    requires: [],
    conflicts: [],
    platforms: ['android'],
    host: { min: '1.0.0', max: '2.0.0' },
    published_at: 1,
    status: 'published',
    artifact_url: '/api/v1/extensions/lr.legacy.one/1.0.0/artifact',
    document_url: '/api/v1/extensions/lr.legacy.one/1.0.0/document',
  }
  const legacyResponse: CatalogResponse = {
    server_id: 'server-1',
    revision: 3,
    platform: 'android',
    host_api: '1.0.0',
    entries: [legacyEntry],
    incompatible: [{ ...legacyEntry, id: 'lr.legacy.bad', incompatible: 'host_incompatible' }],
    withdrawn: [{ id: 'lr.legacy.old', version: '0.1.0', at: 4 }],
  }

  // An old server's response passes through unchanged: no unified keys, same
  // legacy entries, same incompatible list and same withdrawals.
  const untouched = mergeUnifiedCatalog(legacyResponse, [])
  assert.deepEqual(untouched, legacyResponse)
  assert.equal(untouched.unified, undefined)
  assert.equal(untouched.unified_withdrawn, undefined)
  assert.equal(untouched.entries[0], legacyEntry)
  assert.equal(untouched.incompatible, legacyResponse.incompatible)

  // A new server's response: legacy fields stay, unified entries are appended
  // and unified withdrawals join the removal list.
  const mapped = toCatalogEntry(unifiedEntry(), previewOf())
  const unifiedResponse: CatalogResponse = {
    ...legacyResponse,
    unified: [unifiedEntry()],
    unified_withdrawn: [{ id: 'lr.test.gone', version: '0.9.0', at: 9 }],
  }
  const merged = mergeUnifiedCatalog(unifiedResponse, [mapped])
  assert.deepEqual(merged.entries, [legacyEntry, mapped])
  assert.equal(merged.incompatible, legacyResponse.incompatible)
  assert.deepEqual(merged.withdrawn, [
    { id: 'lr.legacy.old', version: '0.1.0', at: 4 },
    { id: 'lr.test.gone', version: '0.9.0', at: 9 },
  ])
  assert.equal(merged.server_id, 'server-1')
  assert.equal(merged.revision, 3)
  assert.equal(merged.platform, 'android')
  assert.equal(merged.host_api, '1.0.0')
  assert.deepEqual(merged.unified, unifiedResponse.unified)
  assert.deepEqual(catalogWithdrawals(legacyResponse), [{ id: 'lr.legacy.old', version: '0.1.0', at: 4 }])
})

test('summary helpers narrow to the selected component', () => {
  const entry = unifiedEntry({
    components: [
      {
        id: COMPONENT,
        runtime: 'declarative',
        permissions: ['history.record'],
        capabilities: ['media.read'],
      },
      {
        id: 'lr.test.unified.other',
        runtime: 'declarative',
        permissions: ['likes.write'],
        capabilities: ['state.write'],
      },
    ],
  })
  assert.deepEqual(declaredPermissions(entry, COMPONENT), ['history.record'])
  assert.deepEqual(declaredCapabilities(entry, COMPONENT), ['media.read'])
  assert.deepEqual(declaredPermissions(entry), ['history.record', 'likes.write'])
  assert.deepEqual(declaredCapabilities(entry), ['media.read', 'state.write'])
})

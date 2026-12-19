import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { resolveLaunch } from '../launch.ts'
import type { CatalogEntry, UnifiedEntry } from './api.ts'
import {
  buildNavigation,
  ensureCoreTabs,
  HOST_TABS,
  playbackFeatures,
  PURE_TABS,
} from './navigation.ts'
import { SCHEMA, type ExperienceDocument } from './schema.ts'
import {
  documentHealthy,
  historyOwnerKey,
  historyReadAllowed,
  historyRecordOwner,
  requirementsByPackage,
  resolveHostView,
  safeBootExplanation,
} from './safeBoot.ts'
import {
  accountOf,
  emptyAccount,
  emptyState,
  normalizeAccount,
  normalizeState,
  withInstalls,
  withMainExperience,
  withRemoved,
  withRevision,
  withSafeBoot,
  withWithdrawals,
  type AccountState,
  type ExtensionState,
  type InstallRecord,
} from './state.ts'
import { incompatibleKeys, toCatalogEntry } from './unified.ts'

/**
 * J05 device-side behaviour: per-device choice isolation, safe boot, fallback
 * when a package is missing/corrupt/withdrawn, missing dependencies, and the
 * history gate. All pure state/selection; no device, no React.
 */

const KEY = 'server-1|1'
const DIGEST = 'a'.repeat(64)
const DIGEST_TWO = 'b'.repeat(64)

function document(id: string, withTabs = true): ExperienceDocument {
  return {
    schema: SCHEMA,
    id,
    api: 1,
    pages: withTabs
      ? { home: { node: { type: 'stack', children: [{ type: 'text', text: { en: id } }] } } }
      : {},
    tabs: withTabs
      ? [{ key: 'home', label: { en: id }, icon: 'clapperboard', page: 'home' }]
      : [],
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
    capabilities: [],
    grants: [],
    document: document(id),
    ...overrides,
  }
}

function stateWith(
  deviceId: string,
  records: InstallRecord[],
  main: string | null = null,
  key = KEY,
): ExtensionState {
  let state = withInstalls(emptyState(deviceId), key, records)
  state = withMainExperience(state, key, main)
  return state
}

function docsOf(state: ExtensionState, key = KEY): AccountState {
  return accountOf(state, key)
}

function historyPackage(id: string, overrides: Partial<InstallRecord> = {}): InstallRecord {
  return record(id, {
    capabilities: ['history.read', 'history.write', 'media.read'],
    grants: ['history.record'],
    ...overrides,
  })
}

// ------------------------------------------------------------------ devices --

test('two devices under one server and account choose and change experiences independently', () => {
  // Two phones, same server/account key. Phone A chooses "cinema"; phone B
  // chooses "shelf". Server publishes; it stores neither choice.
  let phoneA = stateWith('device-aaaa', [record('lr.exp.cinema')], 'lr.exp.cinema')
  let phoneB = stateWith('device-bbbb', [record('lr.exp.shelf')], 'lr.exp.shelf')
  phoneB = withRevision(phoneB, KEY, 4)
  const phoneBBefore = JSON.stringify(phoneB)

  // A updates its selection and installs something else; B must be untouched.
  phoneA = withInstalls(phoneA, KEY, [record('lr.exp.cinema', { version: '1.1.0', digest: DIGEST_TWO })])
  phoneA = withInstalls(phoneA, KEY, [record('lr.exp.extra')])
  phoneA = withMainExperience(phoneA, KEY, 'lr.exp.extra')
  assert.equal(JSON.stringify(phoneB), phoneBBefore)
  assert.equal(phoneB.deviceId, 'device-bbbb')
  assert.deepEqual(Object.keys(docsOf(phoneA).installed).sort(), ['lr.exp.cinema', 'lr.exp.extra'])
  assert.deepEqual(Object.keys(docsOf(phoneB).installed), ['lr.exp.shelf'])
  assert.equal(docsOf(phoneA).mainExperience, 'lr.exp.extra')
  assert.equal(docsOf(phoneB).mainExperience, 'lr.exp.shelf')

  // A removes what it added; B keeps its own package and choice.
  phoneA = withRemoved(phoneA, KEY, 'lr.exp.extra')
  phoneA = withMainExperience(phoneA, KEY, 'lr.exp.cinema')
  assert.equal(JSON.stringify(phoneB), phoneBBefore)
  assert.equal(docsOf(phoneB).mainExperience, 'lr.exp.shelf')

  // Persisting and reloading each phone preserves its own device id and state.
  const reloadedA = normalizeState(JSON.parse(JSON.stringify(phoneA)), 'fallback-a')
  const reloadedB = normalizeState(JSON.parse(JSON.stringify(phoneB)), 'fallback-b')
  assert.equal(reloadedA.deviceId, 'device-aaaa')
  assert.equal(reloadedB.deviceId, 'device-bbbb')
  assert.equal(docsOf(reloadedA).mainExperience, 'lr.exp.cinema')
  assert.equal(docsOf(reloadedB).mainExperience, 'lr.exp.shelf')
  assert.equal(docsOf(reloadedB).revision, 4)
})

test('two accounts on one device keep separate selections', () => {
  let state = emptyState('device-cccc')
  state = withInstalls(state, 'server-1|1', [record('lr.exp.one')])
  state = withMainExperience(state, 'server-1|1', 'lr.exp.one')
  state = withInstalls(state, 'server-1|2', [record('lr.exp.two')])
  state = withMainExperience(state, 'server-1|2', 'lr.exp.two')
  const before = JSON.stringify(state.accounts['server-1|2'])
  state = withMainExperience(state, 'server-1|1', null)
  state = withRemoved(state, 'server-1|1', 'lr.exp.one')
  assert.equal(JSON.stringify(state.accounts['server-1|2']), before)
  assert.equal(accountOf(state, 'server-1|1').mainExperience, null)
  assert.deepEqual(Object.keys(accountOf(state, 'server-1|2').installed), ['lr.exp.two'])
})

// ---------------------------------------------------------------- safe boot --

test('safe boot skips optional experiences while keeping installs, grants and data', () => {
  const main = historyPackage('lr.main', {
    capabilities: ['history.read', 'history.write', 'media.read', 'series.read'],
    grants: ['history.record'],
  })
  const optional = record('lr.opt', {
    capabilities: ['discovery.read'],
    grants: ['likes.write'],
  })
  let state = stateWith('device-aaaa', [main, optional], 'lr.main')
  state = withRevision(state, KEY, 9)
  state = {
    ...state,
    accounts: {
      ...state.accounts,
      [KEY]: { ...accountOf(state, KEY), startup: 'discover', lastTab: 'discover', endPolicy: 'nextEpisode' },
    },
  }
  const accountBefore = JSON.parse(JSON.stringify(accountOf(state, KEY)))

  state = withSafeBoot(state, KEY, true)
  const account = docsOf(state)
  assert.equal(account.safeBoot, true)
  // Nothing was uninstalled, un-granted, or reset.
  assert.deepEqual(account.installed, accountBefore.installed)
  assert.deepEqual(account.installed['lr.main']!.grants, ['history.record'])
  assert.deepEqual(account.installed['lr.main']!.capabilities, ['history.read', 'history.write', 'media.read', 'series.read'])
  assert.equal(account.mainExperience, 'lr.main')
  assert.equal(account.revision, 9)
  assert.equal(account.startup, 'discover')
  assert.equal(account.endPolicy, 'nextEpisode')

  // Composition is empty: the host uses its own tabs, so the extension centre
  // and the recovery entry stay reachable and every optional experience is off.
  const view = resolveHostView(account)
  assert.equal(view.safeBoot, true)
  assert.equal(view.reason, 'explicit')
  assert.deepEqual(view.docs, [])
  assert.equal(view.mainId, null)
  const nav = buildNavigation(view.docs, view.mainId)
  assert.deepEqual(nav.tabs, [])
  assert.deepEqual(nav.profile, [])
  assert.deepEqual(nav.pages, {})
  assert.deepEqual(HOST_TABS.map(tab => tab.page), ['library', 'extensions', 'profile'])
  assert.ok(PURE_TABS.includes('extensions'))
  assert.deepEqual(ensureCoreTabs([]).map(tab => tab.page), ['library', 'profile'])
  // The old start page belonged to a package; the safe-boot bar falls back to
  // the library instead of pointing at a tab that no longer exists.
  assert.deepEqual(resolveLaunch(HOST_TABS, nav, 'discover', 'discover'), {
    tab: 'library',
    mode: 'recommended',
    missing: true,
  })

  // History is off in both directions while safe boot is active.
  const features = playbackFeatures(view.docs)
  assert.equal(features.history, false)
  assert.equal(features.historyPage, false)
  assert.equal(historyRecordOwner(account), null)
  assert.equal(historyReadAllowed(account), false)

  // Leaving safe boot restores the selected main experience and its features
  // without touching a single install or grant.
  state = withSafeBoot(state, KEY, false)
  const restored = docsOf(state)
  assert.equal(restored.safeBoot, false)
  assert.deepEqual(restored.installed, accountBefore.installed)
  assert.equal(restored.mainExperience, 'lr.main')
  const viewAfter = resolveHostView(restored)
  assert.equal(viewAfter.safeBoot, false)
  assert.equal(viewAfter.reason, null)
  assert.deepEqual(viewAfter.docs.map(doc => doc.id), ['lr.main', 'lr.opt'])
  assert.equal(viewAfter.mainId, 'lr.main')
  assert.equal(playbackFeatures(viewAfter.docs).history, true)
  assert.equal(playbackFeatures(viewAfter.docs).historyPage, true)
  assert.equal(historyRecordOwner(restored)?.id, 'lr.main')
  assert.equal(historyReadAllowed(restored), true)
  const navAfter = buildNavigation(viewAfter.docs, viewAfter.mainId)
  assert.deepEqual(navAfter.tabs.map(tab => tab.key), ['home'])
  assert.equal(navAfter.mainId, 'lr.main')
})

test('safe boot is persisted across a reload and an explicit exit does not revive a broken main', () => {
  const main = record('lr.main', {
    requires: [{ id: 'lr.dep', range: '^1.0.0' }],
  })
  let state = stateWith('device-aaaa', [main], 'lr.main')
  state = withSafeBoot(state, KEY, true)
  const reloaded = normalizeState(JSON.parse(JSON.stringify(state)), 'fallback')
  assert.equal(docsOf(reloaded).safeBoot, true)
  assert.deepEqual(Object.keys(docsOf(reloaded).installed), ['lr.main'])
  assert.ok(resolveHostView(docsOf(reloaded)).safeBoot)

  // Clearing the explicit flag with the dependency still missing leaves the
  // default interface active; safe boot is computed, not a one-way latch.
  const exited = withSafeBoot(reloaded, KEY, false)
  assert.equal(docsOf(exited).safeBoot, false)
  const view = resolveHostView(docsOf(exited))
  assert.equal(view.safeBoot, true)
  assert.equal(view.reason, 'main_dependency_missing')
  assert.deepEqual(view.docs, [])
  assert.deepEqual(Object.keys(docsOf(exited).installed), ['lr.main'])

  // The explicit route still works with a broken main: exit clears the flag,
  // the automatic fallback remains until the package is fixed.
  const explicitAgain = withSafeBoot(exited, KEY, true)
  assert.equal(resolveHostView(docsOf(explicitAgain)).reason, 'explicit')
  assert.equal(docsOf(explicitAgain).safeBoot, true)
})

// --------------------------------------------------------------- fallback ----

test('a dangling, corrupt or unavailable main experience falls back to the default interface', () => {
  // Dangling reference (the record was dropped or never restored).
  const dangling = stateWith('device-aaaa', [record('lr.main')], 'lr.ghost')
  const danglingView = resolveHostView(docsOf(dangling))
  assert.equal(danglingView.safeBoot, true)
  assert.equal(danglingView.reason, 'main_missing')
  assert.deepEqual(danglingView.docs, [])
  assert.deepEqual(Object.keys(docsOf(dangling).installed), ['lr.main'], 'ok package stays installed')

  // Corrupt stored document: the record survives normalisation (it still has
  // an id) but the document is unreadable, so the main experience falls back.
  const corruptAccount = normalizeAccount({
    installed: {
      'lr.main': { ...record('lr.main'), document: { id: 'lr.main' } as unknown as ExperienceDocument },
    },
    mainExperience: 'lr.main',
    revision: 2,
  })
  assert.equal(documentHealthy(corruptAccount.installed['lr.main']!), false)
  const corruptView = resolveHostView(corruptAccount)
  assert.equal(corruptView.safeBoot, true)
  assert.equal(corruptView.reason, 'main_corrupt')
  assert.deepEqual(corruptView.docs, [])
  assert.deepEqual(corruptView.dropped, [{ id: 'lr.main', version: '1.0.0', reason: 'document_invalid' }])
  assert.equal(corruptAccount.installed['lr.main']!.document.id, 'lr.main', 'record is kept for removal')

  // A corrupt optional package is dropped, but a healthy main keeps its bar.
  let state = stateWith('device-aaaa', [record('lr.main'), record('lr.opt')], 'lr.main')
  state = {
    ...state,
    accounts: {
      ...state.accounts,
      [KEY]: {
        ...accountOf(state, KEY),
        installed: {
          ...accountOf(state, KEY).installed,
          'lr.opt': { ...record('lr.opt'), document: { id: 'lr.opt' } as unknown as ExperienceDocument },
        },
      },
    },
  }
  const optionalView = resolveHostView(docsOf(state))
  assert.equal(optionalView.safeBoot, false)
  assert.equal(optionalView.mainId, 'lr.main')
  assert.deepEqual(optionalView.docs.map(doc => doc.id), ['lr.main'])
  assert.deepEqual(optionalView.dropped, [{ id: 'lr.opt', version: '1.0.0', reason: 'document_invalid' }])

  // Server verdict: an unavailable main falls back; an unavailable optional
  // package is dropped while the healthy main stays.
  const verdictMain = resolveHostView(docsOf(stateWith('device-aaaa', [record('lr.main')], 'lr.main')), {
    incompatibleKeys: ['lr.main@1.0.0'],
  })
  assert.equal(verdictMain.safeBoot, true)
  assert.equal(verdictMain.reason, 'main_unavailable')
  assert.deepEqual(verdictMain.docs, [])
  const optionalFresh = stateWith('device-aaaa', [record('lr.main'), record('lr.opt')], 'lr.main')
  const verdictOptional = resolveHostView(docsOf(optionalFresh), { incompatibleKeys: ['lr.opt@1.0.0'] })
  assert.equal(verdictOptional.safeBoot, false)
  assert.deepEqual(verdictOptional.docs.map(doc => doc.id), ['lr.main'])
  assert.deepEqual(verdictOptional.dropped, [{ id: 'lr.opt', version: '1.0.0', reason: 'unavailable' }])
})

test('a missing required dependency removes the dependant and falls back when it owned the bar', () => {
  const main = record('lr.main', { requires: [{ id: 'lr.dep', range: '^1.0.0' }] })
  const dep = record('lr.dep', { version: '1.2.0' })
  let state = stateWith('device-aaaa', [main, dep], 'lr.main')
  assert.deepEqual(resolveHostView(docsOf(state)).docs.map(doc => doc.id), ['lr.dep', 'lr.main'])

  // Removing the dependency: the dependent main record stays installed (so the
  // person can see and remove it), but it is inactive and the default interface
  // is used until the dependency is back.
  state = withRemoved(state, KEY, 'lr.dep')
  const account = docsOf(state)
  assert.deepEqual(Object.keys(account.installed), ['lr.main'])
  assert.deepEqual(account.installed['lr.main']!.grants, [])
  const view = resolveHostView(account)
  assert.equal(view.safeBoot, true)
  assert.equal(view.reason, 'main_dependency_missing')
  assert.deepEqual(view.docs, [])
  assert.deepEqual(view.dropped, [
    { id: 'lr.main', version: '1.0.0', reason: 'dependency_missing', detail: 'lr.dep ^1.0.0' },
  ])
  assert.equal(historyRecordOwner(account), null)

  // A dependency outside the declared range counts as missing.
  const wrongRange = stateWith('device-aaaa', [main, record('lr.dep', { version: '2.0.0' })], 'lr.main')
  assert.equal(resolveHostView(docsOf(wrongRange)).reason, 'main_dependency_missing')

  // Older records (installed before dependencies were stored with the record)
  // are still checked against the catalogue's dependency list.
  const oldMain = record('lr.old.main')
  const oldState = stateWith('device-aaaa', [oldMain], 'lr.old.main')
  const requirements = requirementsByPackage([
    {
      id: 'lr.old.main',
      version: '1.0.0',
      format: 'legacy',
      requires: [{ id: 'lr.dep', range: '^1.0.0' }],
    },
  ])
  assert.deepEqual(requirements, { 'lr.old.main@1.0.0': [{ id: 'lr.dep', range: '^1.0.0' }] })
  assert.equal(resolveHostView(docsOf(oldState), { requirementsByPackage: requirements }).reason, 'main_dependency_missing')
  const oldWithDep = stateWith('device-aaaa', [oldMain, record('lr.dep')], 'lr.old.main')
  assert.equal(
    resolveHostView(docsOf(oldWithDep), { requirementsByPackage: requirements }).safeBoot,
    false,
  )

  // An optional package losing its dependency is dropped; the main stays.
  const mainPlain = record('lr.main')
  const optional = record('lr.opt', { requires: [{ id: 'lr.dep', range: '^1.0.0' }] })
  const optionalState = stateWith('device-aaaa', [mainPlain, optional], 'lr.main')
  const optionalView = resolveHostView(docsOf(optionalState))
  assert.equal(optionalView.safeBoot, false)
  assert.deepEqual(optionalView.docs.map(doc => doc.id), ['lr.main'])
  assert.equal(optionalView.dropped[0]?.id, 'lr.opt')
  assert.equal(optionalView.dropped[0]?.reason, 'dependency_missing')

  // A chain: a missing leaf takes its dependant and the dependant's dependant.
  const leaf = record('lr.leaf')
  const mid = record('lr.mid', { requires: [{ id: 'lr.leaf', range: '^1.0.0' }] })
  const top = record('lr.top', { requires: [{ id: 'lr.mid', range: '^1.0.0' }] })
  const chain = stateWith('device-aaaa', [top, mid], 'lr.top')
  const chainView = resolveHostView(docsOf(chain))
  assert.equal(chainView.safeBoot, true)
  assert.equal(chainView.reason, 'main_dependency_missing')
  assert.deepEqual(chainView.dropped.map(item => item.id).sort(), ['lr.mid', 'lr.top'])
  assert.equal(leaf.id, 'lr.leaf', 'fixture sanity: leaf was never installed')
})

test('unsupported catalog entries are authoritative, transient preview failures are not', () => {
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
  }
  const failed = toCatalogEntry(unified, null, { failure: 'network' })
  const blocked = toCatalogEntry(unified, {
    status: 'blocked',
    blocked_reasons: ['missing_required_capability'],
    selected: [{ component: 'lr.test.unified.exp', runtime: 'declarative' }],
    package: { id: 'lr.test.unified', version: '1.0.0', digest: DIGEST },
  })
  assert.deepEqual(incompatibleKeys([failed, blocked]), ['lr.test.unified@1.0.0'])

  // A flaky preview must not drop an installed main: the entry stays listed as
  // not installable, the cached document keeps driving the bar.
  const state = stateWith('device-aaaa', [
    record('lr.test.unified', { format: 'localreel.package', component: 'lr.test.unified.exp' }),
  ], 'lr.test.unified')
  const view = resolveHostView(docsOf(state), { incompatibleKeys: incompatibleKeys([failed]) })
  assert.equal(view.safeBoot, false)
  assert.deepEqual(view.docs.map(doc => doc.id), ['lr.test.unified'])

  // The server's refusal is authoritative and does fall back.
  const blockedView = resolveHostView(docsOf(state), { incompatibleKeys: incompatibleKeys([blocked]) })
  assert.equal(blockedView.safeBoot, true)
  assert.equal(blockedView.reason, 'main_unavailable')
  assert.deepEqual(blockedView.docs, [])
})

test('withdrawing a package removes its record but touches no media or other device state', () => {
  const main = record('lr.main', { capabilities: ['history.write'], grants: ['history.record'] })
  const optional = record('lr.opt')
  let phoneA = stateWith('device-aaaa', [main, optional], 'lr.main')
  phoneA = withRevision(phoneA, KEY, 6)
  phoneA = withInstalls(phoneA, 'server-1|2', [record('lr.other.account')])
  const phoneB = stateWith('device-bbbb', [record('lr.main')], 'lr.main')
  const phoneBBefore = JSON.stringify(phoneB)
  // Media lives outside extension state; a withdrawal must not touch it.
  const media = { items: [{ id: 'm-1', title: 'Film', path: '/library/film.mkv' }], progress: { 'm-1': 42 } }
  const mediaBefore = JSON.stringify(media)

  // A withdrawal for another version does nothing.
  assert.equal(
    withWithdrawals(phoneA, KEY, [{ id: 'lr.main', version: '0.9.0' }]),
    phoneA,
  )
  assert.equal(withWithdrawals(phoneA, KEY, [{ id: 'lr.unknown', version: '1.0.0' }]), phoneA)

  const after = withWithdrawals(phoneA, KEY, [{ id: 'lr.main', version: '1.0.0' }])
  const account = accountOf(after, KEY)
  assert.deepEqual(Object.keys(account.installed), ['lr.opt'])
  assert.equal(account.mainExperience, null, 'withdrawn main falls back')
  assert.deepEqual(account.ignored, {})
  assert.equal(account.revision, 6)
  // Other account and other phone are untouched.
  assert.deepEqual(Object.keys(accountOf(after, 'server-1|2').installed), ['lr.other.account'])
  assert.equal(JSON.stringify(phoneB), phoneBBefore)
  // Media state is separate and unchanged; no extension module imports a media
  // delete path (a static check is in the evidence log).
  assert.equal(JSON.stringify(media), mediaBefore)

  // What remains is still usable: the optional package can still contribute,
  // or, if it is also withdrawn, the host shows its own default tabs.
  const view = resolveHostView(account)
  assert.equal(view.safeBoot, false)
  assert.deepEqual(view.docs.map(doc => doc.id), ['lr.opt'])
  assert.equal(view.mainId, null)
  assert.ok(ensureCoreTabs(buildNavigation(view.docs, view.mainId).tabs).some(tab => tab.page === 'library'))

  const everything = withWithdrawals(after, KEY, [{ id: 'lr.opt', version: '1.0.0' }])
  assert.deepEqual(Object.keys(accountOf(everything, KEY).installed), [])
  assert.deepEqual(resolveHostView(accountOf(everything, KEY)).docs, [])
})

// ----------------------------------------------------------------- history ---

test('unauthorized history is neither recorded, delivered nor shown', () => {
  // Capability and grant on the same package: allowed.
  const allowed = emptyAccount()
  const allowedAccount: AccountState = {
    ...allowed,
    installed: { 'lr.history': historyPackage('lr.history') },
  }
  const allowedView = resolveHostView(allowedAccount)
  assert.equal(historyRecordOwner(allowedAccount)?.id, 'lr.history')
  assert.ok(historyOwnerKey(historyRecordOwner(allowedAccount)))
  assert.equal(historyReadAllowed(allowedAccount), true)
  assert.equal(playbackFeatures(allowedView.docs).history, true)
  assert.equal(playbackFeatures(allowedView.docs).historyPage, true)

  // Missing grant: the capability alone does not record.
  const noGrant: AccountState = {
    ...allowed,
    installed: { 'lr.history': historyPackage('lr.history', { grants: [] }) },
  }
  assert.equal(historyRecordOwner(noGrant), null)
  assert.equal(historyReadAllowed(noGrant), false)
  assert.equal(playbackFeatures(resolveHostView(noGrant).docs).history, false)
  assert.equal(historyOwnerKey(null), null)

  // Wrong grant is not the history permission.
  const wrongGrant: AccountState = {
    ...allowed,
    installed: { 'lr.history': historyPackage('lr.history', { grants: ['likes.write'] }) },
  }
  assert.equal(historyRecordOwner(wrongGrant), null)
  assert.equal(historyReadAllowed(wrongGrant), false)

  // Grant alone, without the host capability, does not record either.
  const noCapability: AccountState = {
    ...allowed,
    installed: { 'lr.history': historyPackage('lr.history', { capabilities: ['media.read'] }) },
  }
  assert.equal(historyRecordOwner(noCapability), null)
  assert.equal(historyReadAllowed(noCapability), false)

  // A reader may have the read capability and grant without write rights.
  const readerOnly: AccountState = {
    ...allowed,
    installed: {
      'lr.history': historyPackage('lr.history', { capabilities: ['history.read', 'media.read'] }),
    },
  }
  assert.equal(historyRecordOwner(readerOnly), null)
  assert.equal(historyReadAllowed(readerOnly), true)
  assert.equal(playbackFeatures(resolveHostView(readerOnly).docs).history, false)
  assert.equal(playbackFeatures(resolveHostView(readerOnly).docs).historyPage, true)

  // One package cannot supply the capability and another the consent.
  const split: AccountState = {
    ...allowed,
    installed: {
      'lr.reader': historyPackage('lr.reader', { capabilities: ['history.read', 'history.write'], grants: [] }),
      'lr.other': record('lr.other', { capabilities: [], grants: ['history.record'] }),
    },
  }
  assert.equal(historyRecordOwner(split), null)
  assert.equal(historyReadAllowed(split), false)

  // Safe boot disables both recording and the history surface even though the
  // install and grant remain stored.
  const booted = withSafeBoot({ version: 1, deviceId: 'device-aaaa', servers: {}, accounts: { [KEY]: allowedAccount } }, KEY, true)
  const bootedAccount = accountOf(booted, KEY)
  assert.deepEqual(Object.keys(bootedAccount.installed), ['lr.history'])
  assert.deepEqual(bootedAccount.installed['lr.history']!.grants, ['history.record'])
  assert.equal(historyRecordOwner(bootedAccount), null)
  assert.equal(historyReadAllowed(bootedAccount), false)
  const bootedView = resolveHostView(bootedAccount)
  assert.equal(playbackFeatures(bootedView.docs).history, false)
  assert.equal(playbackFeatures(bootedView.docs).historyPage, false)

  // Automatic fallback (main lost a dependency) also switches history off.
  const brokenMain: AccountState = {
    ...allowed,
    installed: {
      'lr.history': historyPackage('lr.history', {
        requires: [{ id: 'lr.dep', range: '^1.0.0' }],
      }),
    },
    mainExperience: 'lr.history',
  }
  assert.equal(resolveHostView(brokenMain).safeBoot, true)
  assert.equal(historyRecordOwner(brokenMain), null)
  assert.equal(historyReadAllowed(brokenMain), false)

  const dropped = { ...brokenMain, mainExperience: null }
  const visible = resolveHostView(dropped)
  assert.equal(visible.safeBoot, false)
  assert.equal(visible.dropped[0]?.id, 'lr.history')
  assert.equal(historyReadAllowed(dropped), false)
  assert.equal(playbackFeatures(visible.docs).historyPage, false)
  assert.ok(dropped.installed['lr.history']?.grants?.includes('history.record'))
})

test('document health and safe-boot explanations are stable', () => {
  assert.equal(documentHealthy(record('lr.ok')), true)
  assert.equal(documentHealthy(record('lr.ok', { document: { id: 'lr.ok' } as unknown as ExperienceDocument })), false)
  assert.equal(
    documentHealthy(record('lr.ok', { document: { ...document('lr.ok'), pages: [] } as unknown as ExperienceDocument })),
    false,
  )
  assert.equal(
    documentHealthy(record('lr.ok', { document: { ...document('lr.ok'), tabs: {} } as unknown as ExperienceDocument })),
    false,
  )
  assert.match(safeBootExplanation('explicit', false), /turned safe boot on/)
  assert.match(safeBootExplanation('explicit', true), /手动开启/)
  assert.match(safeBootExplanation('main_dependency_missing', false), /required dependency/)
  assert.equal(safeBootExplanation(null, false), '')
  // Kept for type clarity in this test: a minimal catalog entry shape is
  // accepted by incompatibleKeys alongside mapped unified entries.
  const plain: Pick<CatalogEntry, 'id' | 'version' | 'incompatible'> = {
    id: 'lr.x',
    version: '1.0.0',
    incompatible: 'host_incompatible',
  }
  assert.deepEqual(incompatibleKeys([plain]), ['lr.x@1.0.0'])
})

test('wiring checks: history is gated on capability+grant and guarded by safe boot', () => {
  // HistoryScreen cannot be rendered in Node tests, so pin the two predicates
  // that make an unauthorized history surface unavailable, plus the host route
  // guard that hides it while safe boot is active.
  const historyScreen = readFileSync(new URL('../screens/HistoryScreen.tsx', import.meta.url), 'utf8')
  // A dropped non-main package remains installed for repair but cannot authorize a deep link.
  assert.match(historyScreen, /const allowed = docs\.some/)
  assert.match(historyScreen, /entry\.capabilities\?\.includes\('history\.read'\)/)
  assert.match(historyScreen, /entry\.grants\?\.includes\('history\.record'\)/)
  assert.match(historyScreen, /if \(!allowed\) return <HistoryUnavailable \/>/)

  const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
  assert.match(app, /function HistoryRoute\(\)/)
  assert.match(app, /if \(!safeBoot\) return <HistoryScreen \/>/)
  assert.match(app, /component=\{HistoryRoute\}/)

  // Delivery is gated by the same pure helper the tests exercise.
  const delivery = readFileSync(new URL('./delivery.ts', import.meta.url), 'utf8')
  assert.match(delivery, /historyRecordOwner\(account, options\)/)
})

test('extension modules contain no media mutation, so withdrawal cannot delete media', () => {
  const directory = fileURLToPath(new URL('.', import.meta.url))
  const files = readdirSync(directory).filter(
    name => (name.endsWith('.ts') || name.endsWith('.tsx')) && !name.endsWith('.test.ts'),
  )
  assert.ok(files.length >= 10, 'extension modules should be present')
  const mediaOperation = /\/api\/v1\/media|deleteMedia|removeMedia|DELETE\s+.*media/i
  for (const name of files) {
    const source = readFileSync(`${directory}${name}`, 'utf8')
    assert.equal(mediaOperation.test(source), false, `${name} must not perform media operations`)
  }
})

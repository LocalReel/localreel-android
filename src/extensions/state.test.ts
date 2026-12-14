import assert from 'node:assert/strict'
import test from 'node:test'

import {
  accountOf,
  compareVersions,
  emptyAccount,
  emptyState,
  ignoredKey,
  isIgnored,
  normalizeAccount,
  normalizeState,
  verdictFor,
  withIgnored,
  withInstall,
  withInstalls,
  withMainExperience,
  withRemoved,
  withRevision,
  type InstallRecord,
} from './state.ts'
import { SCHEMA, type ExperienceDocument } from './schema.ts'

/**
 * Install state is per phone, per account. These tests pin the parts that decide
 * whether a package is offered, kept, replaced or removed — the behaviour the
 * two-device acceptance case depends on.
 */

function document(id: string): ExperienceDocument {
  return {
    schema: SCHEMA,
    id,
    api: 1,
    pages: {},
    tabs: [],
    profile: [],
    settings: [],
  }
}

function record(id: string, version = '1.0.0'): InstallRecord {
  return {
    id,
    version,
    digest: 'a'.repeat(64),
    installedAt: 1,
    document: document(id),
  }
}

test('a damaged stored blob keeps what can still be understood', () => {
  const state = normalizeState(
    {
      version: 1,
      deviceId: 'device-1234',
      accounts: {
        'srv|1': {
          installed: {
            'lr.test.one': record('lr.test.one'),
            broken: { id: 'broken' },
          },
          ignored: { 'lr.test.two@1.0.0': 5, 'lr.test.three@1.0.0': 'later' },
          mainExperience: 'lr.test.one',
          revision: 7,
        },
        nonsense: 4,
      },
    },
    'fallback-device',
  )
  assert.equal(state.deviceId, 'device-1234')
  assert.deepEqual(Object.keys(state.accounts['srv|1']!.installed), ['lr.test.one'])
  assert.equal(state.accounts['srv|1']!.ignored['lr.test.two@1.0.0'], 5)
  assert.equal(state.accounts['srv|1']!.ignored['lr.test.three@1.0.0'], undefined)
  assert.equal(state.accounts['srv|1']!.mainExperience, 'lr.test.one')
  assert.equal(state.accounts['srv|1']!.revision, 7)
  assert.equal(state.accounts.nonsense!.revision, 0)
})

test('a missing device id falls back rather than being invented per account', () => {
  const state = normalizeState({ accounts: {} }, 'generated-device')
  assert.equal(state.deviceId, 'generated-device')
  assert.deepEqual(state.accounts, {})
})

test('normalising an account never mutates the stored document', () => {
  const stored = { installed: { 'lr.test.one': record('lr.test.one') } }
  const account = normalizeAccount(stored)
  assert.equal(account.installed['lr.test.one']!.document.id, 'lr.test.one')
  assert.notEqual(account.installed['lr.test.one'], stored.installed['lr.test.one'])
})

test('a version that is already installed is not offered again', () => {
  const account = { ...emptyAccount(), installed: { 'lr.test.one': record('lr.test.one', '1.2.0') } }
  assert.deepEqual(verdictFor(account, { id: 'lr.test.one', version: '1.2.0', status: 'published' }), {
    action: 'none',
    reason: 'installed',
  })
})

test('a newer version is an update and an older one is a rollback', () => {
  const account = { ...emptyAccount(), installed: { 'lr.test.one': record('lr.test.one', '1.2.0') } }
  assert.deepEqual(verdictFor(account, { id: 'lr.test.one', version: '1.3.0', status: 'published' }), {
    action: 'update',
    from: '1.2.0',
    reason: 'newer',
  })
  assert.deepEqual(verdictFor(account, { id: 'lr.test.one', version: '1.1.0', status: 'published' }), {
    action: 'rollback',
    from: '1.2.0',
    to: '1.1.0',
    reason: 'server-rolled-back',
  })
  assert.ok(compareVersions('1.10.0', '1.9.0') > 0)
  assert.ok(compareVersions('2.0.0-rc.1', '2.0.0') < 0)
})

test('ignored versions, withdrawn packages and incompatible builds are not offered', () => {
  const base = emptyAccount()
  const ignored = withIgnored(
    { version: 1, deviceId: 'd', servers: {}, accounts: { a: base } },
    'a',
    'lr.test.one',
    '1.0.0',
    10,
  )
  assert.ok(isIgnored(accountOf(ignored, 'a'), 'lr.test.one', '1.0.0'))
  // The centre keys its "ignored" button state on the reason, not just the
  // action, so the reason is part of the contract here.
  assert.deepEqual(
    verdictFor(accountOf(ignored, 'a'), { id: 'lr.test.one', version: '1.0.0', status: 'published' }),
    { action: 'none', reason: 'ignored' },
  )
  // Ignoring one version does not ignore the next.
  assert.equal(
    verdictFor(accountOf(ignored, 'a'), { id: 'lr.test.one', version: '1.1.0', status: 'published' })
      .action,
    'install',
  )
  assert.equal(
    verdictFor(base, { id: 'x.y', version: '1.0.0', status: 'published', incompatible: 'host_incompatible' })
      .action,
    'none',
  )
  assert.equal(verdictFor(base, { id: 'x.y', version: '1.0.0', status: 'withdrawn' }).action, 'none')
})

test('installing and removing one account leaves the other untouched', () => {
  let state = emptyState('device')
  state = withInstall(state, 'server|1', record('lr.test.one'))
  state = withInstall(state, 'server|2', record('lr.test.two'))
  assert.deepEqual(Object.keys(accountOf(state, 'server|1').installed), ['lr.test.one'])
  assert.deepEqual(Object.keys(accountOf(state, 'server|2').installed), ['lr.test.two'])
  state = withRemoved(state, 'server|1', 'lr.test.one')
  assert.deepEqual(accountOf(state, 'server|1').installed, {})
  assert.deepEqual(Object.keys(accountOf(state, 'server|2').installed), ['lr.test.two'])
})

test('removing the main experience falls back to the pure client', () => {
  let state = withInstall(emptyState('d'), 's|1', record('lr.test.one'))
  state = withMainExperience(state, 's|1', 'lr.test.one')
  assert.equal(accountOf(state, 's|1').mainExperience, 'lr.test.one')
  state = withRemoved(state, 's|1', 'lr.test.one')
  assert.equal(accountOf(state, 's|1').mainExperience, null)
})

test('a batch commit adds every member at once and nothing on an empty batch', () => {
  const base = emptyState('d')
  const batch = [
    record('lr.test.one'),
    record('lr.test.two'),
    record('lr.test.three'),
  ]
  const next = withInstalls(base, 's|1', batch)
  assert.deepEqual(Object.keys(accountOf(next, 's|1').installed).sort(), [
    'lr.test.one',
    'lr.test.three',
    'lr.test.two',
  ])
  // An aborted transaction hands over an empty batch; the account must be the
  // exact object it was before (no partial members, no new account key).
  assert.equal(withInstalls(base, 's|1', []), base)
})

test('a revision only moves forward', () => {
  let state = withRevision(emptyState('d'), 's|1', 5)
  state = withRevision(state, 's|1', 3)
  assert.equal(accountOf(state, 's|1').revision, 5)
  assert.equal(ignoredKey('lr.test.one', '1.0.0'), 'lr.test.one@1.0.0')
})

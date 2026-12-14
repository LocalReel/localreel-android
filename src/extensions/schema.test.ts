import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import {
  checkHost,
  parseDocument,
  parseManifest,
  rangeMatches,
  parseVersion,
  compareVersions,
} from './schema.ts'

/**
 * The phone reads the same fixture set as the server and the CLI.
 *
 * A package that the server accepted and the phone then refuses is a broken
 * install; the only way to know that does not happen is to run both against the
 * same bytes. `index.json` states the stage and the code each case must produce.
 */

const root = join(import.meta.dirname, 'fixtures', 'experience-v1')

interface Case {
  path: string
  valid?: true
  stage?: 'manifest' | 'document'
  code?: string
}

function cases(): Case[] {
  return (JSON.parse(readFileSync(join(root, 'index.json'), 'utf8')) as { cases: Case[] }).cases
}

function read(casePath: string, name: string): unknown {
  return JSON.parse(readFileSync(join(root, casePath, name), 'utf8'))
}

test('every valid fixture is accepted by the phone', () => {
  let checked = 0
  for (const item of cases()) {
    if (!item.valid) continue
    const manifest = parseManifest(read(item.path, 'manifest.json'))
    assert.equal(manifest.ok, true, `${item.path}: ${manifest.ok ? '' : manifest.error.message}`)
    if (!manifest.ok) continue
    assert.equal(manifest.value.id, (read(item.path, 'manifest.json') as { id: string }).id)
    const document = parseDocument(read(item.path, 'experience.json'), manifest.value.id)
    assert.equal(document.ok, true, `${item.path}: ${document.ok ? '' : document.error.message}`)
    const host = checkHost(manifest.value)
    assert.equal(host.ok, true, `${item.path}: ${host.ok ? '' : host.error.message}`)
    checked += 1
  }
  assert.equal(checked, 6)
})

test('every invalid fixture is refused with the contract code', () => {
  let checked = 0
  for (const item of cases()) {
    if (item.valid) continue
    const manifest = parseManifest(read(item.path, 'manifest.json'))
    if (item.stage === 'manifest') {
      assert.equal(manifest.ok, false, `${item.path}: expected ${item.code}`)
      if (!manifest.ok) assert.equal(manifest.error.code, item.code, item.path)
      checked += 1
      continue
    }
    assert.equal(manifest.ok, true, `${item.path}: manifest should be accepted`)
    if (!manifest.ok) continue
    const document = parseDocument(read(item.path, 'experience.json'), manifest.value.id)
    assert.equal(document.ok, false, `${item.path}: expected ${item.code}`)
    if (!document.ok) assert.equal(document.error.code, item.code, item.path)
    checked += 1
  }
  assert.equal(checked, 27)
})

test('a package built for another host is refused at install time', () => {
  const manifest = parseManifest({
    schema: 'localreel.experience/v1',
    id: 'lr.test.future',
    version: '2.0.0',
    kind: 'experience',
    platforms: ['android'],
    host: { min: '3.0.0', max: '4.0.0' },
    name: { en: 'Future' },
    entry: 'experience.json',
  })
  assert.equal(manifest.ok, true)
  if (!manifest.ok) return
  const host = checkHost(manifest.value)
  assert.equal(host.ok, false)
  if (!host.ok) assert.equal(host.error.code, 'host_incompatible')

  const ios = { ...manifest.value, platforms: ['ios'] }
  const wrongPlatform = checkHost(ios)
  assert.equal(wrongPlatform.ok, false)
  if (!wrongPlatform.ok) assert.equal(wrongPlatform.error.code, 'platform_unsupported')
})

test('version ranges agree with the server implementation', () => {
  assert.ok(rangeMatches('>=1.0.0 <2.0.0', '1.9.9'))
  assert.ok(!rangeMatches('>=1.0.0 <2.0.0', '2.0.0'))
  assert.ok(rangeMatches('^1.2.3', '1.9.0'))
  assert.ok(!rangeMatches('^1.2.3', '2.0.0'))
  assert.ok(rangeMatches('~1.2.3', '1.2.9'))
  assert.ok(!rangeMatches('~1.2.3', '1.3.0'))
  assert.ok(rangeMatches('*', '9.9.9'))
  assert.equal(parseVersion('1.2'), null)
  assert.ok(compareVersions('1.0.0-rc.2', '1.0.0') < 0)
  assert.ok(compareVersions('1.9.9', '1.10.0') < 0)
})

test('a document served by the server (with null optionals) is accepted', () => {
  // Rust serialises `Option` as `null`; the contract means "absent". The phone
  // strips them once, so the wire form and a hand-written fixture validate the
  // same way.
  const served = {
    schema: 'localreel.experience/v1',
    id: 'lr.test.served',
    api: 1,
    pages: {
      discover: {
        title: { en: 'Discover' },
        node: {
          type: 'immersiveStage',
          bind: 'discovery.items',
          action: null,
          icon: null,
          label: null,
          props: {},
          when: null,
          children: [],
          style: { gap: null, columns: null, grow: null },
        },
      },
    },
    tabs: [
      {
        key: 'discover',
        label: { en: 'Discover' },
        icon: 'clapperboard',
        page: 'discover',
        order: 10,
        when: null,
      },
    ],
    navigation: null,
    startup: { page: 'discover', fallback: null, mode: 'page' },
    gestures: null,
    profile: [],
    settings: [],
    player: { overlay: [], inline: [] },
  }
  const parsed = parseDocument(served, 'lr.test.served')
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.error.message)
})
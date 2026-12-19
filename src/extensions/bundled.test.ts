import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { choose, deviceSelection } from '../../vendor/experiences/selection.ts'
import { bundledView } from './bundled.ts'

const catalog = JSON.parse(readFileSync(new URL('../../vendor/experiences/catalog.json', import.meta.url), 'utf8'))
const initial = deviceSelection(null, catalog)

test('release entries contribute tabs and removal does not affect another device', () => {
  const second = deviceSelection(null, catalog)
  const tabs = bundledView(catalog, initial)?.tabs
  assert.deepEqual(tabs?.map(t => t.page), ['library', 'extensions', 'settings'])
  const noCenter = choose(initial, 'extensions', null)
  assert.equal(bundledView(catalog, noCenter)?.hasCenter, false)
  const removed = choose(noCenter, 'main', null)
  assert.equal(bundledView(catalog, deviceSelection(JSON.stringify(removed), catalog)), null)
  assert.equal(bundledView(catalog, second)?.hasCenter, true)
  const alternate = catalog.find((item: { id: string }) => item.id === 'localreel.library')
  const restored = choose(removed, 'main', alternate.digest)
  assert.deepEqual(bundledView(catalog, restored)?.tabs.map(t => t.page), ['browse', 'library', 'preferences', 'profile'])
})

test('a bad main document enters recovery and a bad center cannot remove the main UI', () => {
  const broken = structuredClone(catalog)
  broken[0].android.id = 'unrelated.id'
  assert.equal(bundledView(broken, initial), null)
  const other = structuredClone(catalog)
  other.find((item: { id: string }) => item.id === 'localreel.extensions').android = null
  assert.equal(bundledView(other, initial)?.hasCenter, false)
})

test('the reels-first main package is selectable with its own Android tabs', () => {
  const reels = catalog.find((item: { id: string }) => item.id === 'localreel.reels')
  const selected = choose(initial, 'main', reels.digest)
  assert.deepEqual(bundledView(catalog, selected)?.tabs.map(t => t.page), ['library', 'extensions', 'settings'])
  const noCenter = choose(selected, 'extensions', null)
  assert.equal(bundledView(catalog, noCenter)?.hasCenter, false)
})

test('library-first starts on a package-declared Browse page with owner capabilities', () => {
  const library = catalog.find((item: { id: string }) => item.id === 'localreel.library')
  const view = bundledView(catalog, choose(initial, 'main', library.digest))
  assert.equal(view?.startup, 'browse')
  const owner = view?.owners[library.id]
  assert.deepEqual(owner?.capabilities, ['media.read', 'state.read'])
  const page = owner?.document.pages.browse
  assert.equal(page?.node.type, 'column')
  assert.ok(page?.node.children?.some(child => child.bind === 'library.media'))
})

test('library-first exposes package-declared preference toggles rendered from bundled nav', () => {
  const library = catalog.find((item: { id: string }) => item.id === 'localreel.library')
  const view = bundledView(catalog, choose(initial, 'main', library.digest))
  assert.ok(view?.nav.settings.some(entry => entry.key === 'autoNext' && entry.pref === 'autoNext'))
  assert.equal(view?.nav.settings.length, 4)
  const page = view?.owners[library.id]?.document.pages.preferences
  assert.equal(page?.node.type, 'column')
  assert.ok(page?.node.children?.[0]?.children?.some(child => child.type === 'settingsList'))
})

import { parseMediaFlow } from '../../vendor/experiences/flow.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { choose, deviceCatalog, deviceSelection } from '../../vendor/experiences/selection.ts'
import { bundledView } from './bundled.ts'
import { buildAndroidRuntimeCatalog, offlineAndroidCatalog, slotForAndroidDocument } from './runtimeCatalog.ts'
import type { CatalogResponse, DeviceEnvironment, PreviewReport, PreviewRequest } from './api.ts'

const staticCatalog = JSON.parse(readFileSync(new URL('../../vendor/experiences/catalog.json', import.meta.url), 'utf8'))
const env = {} as DeviceEnvironment

function unifiedResponse(overrides: Record<string, unknown> = {}): CatalogResponse {
  return {
    server_id: 'server-test', revision: 8, platform: 'android', host_api: '1.0.0',
    entries: [], incompatible: [], withdrawn: [],
    unified: staticCatalog.map((item: { id: string; version: string; digest: string; name: unknown }) => ({
      id: item.id, version: item.version, digest: item.digest, name: item.name, kind: 'experience', ...overrides,
    })),
  } as unknown as CatalogResponse
}

const transport = {
  async fetchCatalog(): Promise<CatalogResponse> { return unifiedResponse() },
  async preview(_connection: unknown, request: PreviewRequest): Promise<PreviewReport> {
    const item = staticCatalog.find((entry: { id: string }) => entry.id === request.id)
    if (!item) return { status: 'blocked', blocked_reasons: ['role_not_applicable'], selected: [] }
    return {
      status: 'applicable', blocked_reasons: [], selected: [{ component: `${item.id}.android`, runtime: 'declarative' }],
      package: { id: item.id, version: item.version, digest: item.digest },
    }
  },
  async fetchDocument(_connection: unknown, id: string): Promise<unknown> {
    return staticCatalog.find((entry: { id: string }) => entry.id === id)?.android
  },
}

test('Android runtime catalog previews and loads selected declarative documents, then drives bundledView', async () => {
  const result = await buildAndroidRuntimeCatalog(unifiedResponse(), env, null, transport)
  assert.equal(result.source, 'server')
  assert.equal(result.revision, 8)
  assert.equal(result.catalog.length, 4)
  assert.deepEqual(result.catalog.map(item => [item.id, item.slot, item.componentId, item.preinstall]), [
    ['localreel.standard', 'main', 'localreel.standard.android', true],
    ['localreel.library', 'main', 'localreel.library.android', false],
    ['localreel.reels', 'main', 'localreel.reels.android', false],
    ['localreel.extensions', 'extensions', 'localreel.extensions.android', true],
  ])
  const initial = deviceSelection(null, result.catalog)
  assert.deepEqual(bundledView(result.catalog, initial)?.tabs.map(t => t.page), ['library', 'extensions', 'settings'])
  const library = result.catalog.find(item => item.id === 'localreel.library')!
  const view = bundledView(result.catalog, choose(initial, 'main', library.digest))
  assert.deepEqual(view?.tabs.map(t => t.page), ['browse', 'library', 'extensions', 'preferences', 'profile'])
  assert.ok(view?.owners['localreel.library']?.document.pages.browse)
})

test('Android runtime catalog skips blocked, digest-mismatched and malformed documents with diagnostics', async () => {
  const brokenTransport = {
    ...transport,
    async preview(_connection: unknown, request: PreviewRequest): Promise<PreviewReport> {
      if (request.id === 'localreel.reels') return { status: 'blocked', blocked_reasons: ['host_api_incompatible'], selected: [] }
      if (request.id === 'localreel.library') return { status: 'applicable', blocked_reasons: [], selected: [{ component: 'localreel.library.android', runtime: 'declarative' }], package: { id: request.id, version: request.version, digest: '0'.repeat(64) } }
      return transport.preview(null, request)
    },
    async fetchDocument(_connection: unknown, id: string): Promise<unknown> {
      if (id === 'localreel.standard') return { id: 'unrelated.document', tabs: [] }
      return transport.fetchDocument(null, id)
    },
  }
  const result = await buildAndroidRuntimeCatalog(unifiedResponse(), env, null, brokenTransport)
  assert.deepEqual(result.catalog.map(item => item.id), ['localreel.extensions'])
  assert.ok(result.diagnostics.some(item => item.includes('localreel.reels') && item.includes('blocked')))
  assert.ok(result.diagnostics.some(item => item.includes('localreel.library') && item.includes('digest does not match')))
  assert.ok(result.diagnostics.some(item => item.includes('localreel.standard') && item.includes('invalid Android document')))
})

test('Android offline fallback uses bundled documents and an empty server catalog stays empty', async () => {
  const offline = offlineAndroidCatalog('down', staticCatalog)
  assert.equal(offline.source, 'offline')
  assert.equal(offline.catalog.length, 4)
  assert.deepEqual(bundledView(offline.catalog, deviceSelection(null, offline.catalog))?.tabs.map(t => t.page), ['library', 'extensions', 'settings'])
  const empty = await buildAndroidRuntimeCatalog({ ...unifiedResponse(), unified: [] }, env, null, transport)
  assert.equal(empty.source, 'server')
  assert.equal(empty.catalog.length, 0)
  assert.equal(bundledView(empty.catalog, deviceSelection(null, empty.catalog)), null)
  assert.equal(slotForAndroidDocument({ id: 'x', tabs: [{ key: 'e', page: 'extensions', label: { en: 'Ext' }, icon: 'puzzle' }] } as never), 'extensions')
})

test('flow v1 accepts ordered media bindings and rejects malformed or unreachable actions', () => {
  const valid = {
    id: 'test.main', flow: 1, start: 'library',
    browse: [{ bind: 'series', layout: 'grid', select: 'detail' }],
    detail: ['episodes', 'title'],
    watch: { presentation: 'inline', controls: ['forward', 'toggle'], back: 'detail', ended: 'start' },
  }
  const parse = (input: unknown) => parseMediaFlow(input, valid.id)
  assert.deepEqual(parse(valid), valid)
  const { watch, ...browseOnly } = valid
  assert.ok(parse(browseOnly))
  for (const patch of [
    { flow: 2 }, { id: 'other' }, { script: '' }, { detail: null }, { detail: ['title'] },
    { browse: [...valid.browse, ...valid.browse] }, { watch: null },
    { watch: { ...watch, controls: ['toggle', 'toggle'] } },
    { watch: { ...watch, controls: ['toggle', 'authorize'] } },
    { watch: { ...watch, ended: 'https://example.com' } },
    { browse: [{ bind: 'recent', layout: 'list', select: 'play' }] },
  ]) assert.equal(parse({ ...valid, ...patch }), null)
})

test('a primary flow without legacy tabs is selectable but never preinstalled by its name', async () => {
  const result = await buildAndroidRuntimeCatalog(unifiedResponse(), env, null, {
    ...transport,
    async fetchDocument(connection, id) {
      return id !== 'localreel.standard' ? transport.fetchDocument(connection, id) : {
        id: id + '.android', flow: 1, start: 'home',
        browse: [{ bind: 'recent', layout: 'list', select: 'play' }],
        watch: { presentation: 'fullscreen', controls: ['toggle'], back: 'start', ended: 'start' },
      }
    },
  })
  const initial = deviceSelection(null, result.catalog)
  assert.equal(initial?.main, null)
  const flow = result.catalog.find(item => item.id === 'localreel.standard')!
  const view = bundledView(result.catalog, choose(initial, 'main', flow.digest))
  assert.equal(view?.flow?.watch?.presentation, 'fullscreen')
  assert.equal(view?.hasCenter, true)
  assert.equal(view?.tabs.length, 0)
})

test('installed Android layouts work before publication without reviving removed selections', () => {
  const prior = JSON.parse(readFileSync(new URL('../../vendor/experiences/previous.json', import.meta.url), 'utf8'))
  const local = offlineAndroidCatalog('', staticCatalog).catalog
  const old = offlineAndroidCatalog('', prior).catalog
  const fresh = deviceCatalog(local, old, [])
  const saved = deviceSelection(null, old)
  assert.deepEqual(bundledView(fresh, deviceSelection(null, fresh))?.tabs.map(t => t.page), ['library', 'extensions', 'settings'])
  assert.deepEqual(bundledView(deviceCatalog(local, old, [], saved), saved)?.tabs.map(t => t.page), ['library', 'extensions', 'settings'])
  assert.equal(bundledView(fresh, choose(saved, 'main', null)), null)
})

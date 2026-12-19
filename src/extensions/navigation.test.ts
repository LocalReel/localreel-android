import { readFileSync } from 'node:fs'
import { resolveLaunch } from '../launch.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

import { buildNavigation, playbackFeatures, ensureCenterTab, ensureCoreTabs, type InstalledDoc, type NavTab } from './navigation.ts'
import { SCHEMA, type ExperienceDocument, type Page } from './schema.ts'

/**
 * The composition rules: stable order, host pages protected, and a main
 * experience that can reorder the bar without inventing tabs.
 */

function doc(
  id: string,
  overrides: Partial<ExperienceDocument> = {},
): InstalledDoc {
  const base: ExperienceDocument = {
    schema: SCHEMA,
    id,
    api: 1,
    pages: {},
    tabs: [],
    profile: [],
    settings: [],
  }
  return { id, version: '1.0.0', document: { ...base, ...overrides } }
}

function page(): Page {
  return { node: { type: 'stack', children: [{ type: 'text', text: { en: 'x' } }] } }
}

test('two layouts may link to the same host page, while the chosen one owns its label', () => {
  const layout = (id: string, target = 'library') => doc(id, {
    tabs: [{ key: 'library', page: target, label: { en: id }, icon: 'library' }],
    navigation: { tabs: ['library'] },
  })
  const installed = [layout('a.base'), layout('x.shelf')]
  assert.deepEqual(buildNavigation(installed).conflicts, [])
  const nav = buildNavigation(installed, 'x.shelf')
  assert.equal(nav.tabs.length, 1)
  assert.equal(nav.tabs[0]?.owner, 'x.shelf')
  assert.equal(nav.tabs[0]?.label.en, 'x.shelf')
  assert.ok(buildNavigation([...installed, layout('other', 'profile')]).conflicts.includes('tab:library'))
})

test('tabs are ordered by their declared order, then package id', () => {
  const navigation = buildNavigation([
    doc('z.pkg', {
      pages: { discover: page() },
      tabs: [
        { key: 'discover', label: { en: 'Discover' }, icon: 'clapperboard', page: 'discover', order: 10 },
        { key: 'zebra', label: { en: 'Zebra' }, icon: 'library', page: 'discover', order: 50 },
      ],
    }),
    doc('a.pkg', {
      pages: { shelf: page() },
      tabs: [{ key: 'shelf', label: { en: 'Shelf' }, icon: 'folder', page: 'shelf', order: 10 }],
    }),
  ])
  assert.deepEqual(
    navigation.tabs.map(tab => tab.key),
    // `shelf` and `discover` share order 10; the package id breaks the tie.
    ['shelf', 'discover', 'zebra'],
  )
})

test('a duplicate tab key goes to the first package by id and is reported', () => {
  const navigation = buildNavigation([
    doc('b.pkg', {
      pages: { home: page() },
      tabs: [{ key: 'home', label: { en: 'B' }, icon: 'library', page: 'home' }],
    }),
    doc('a.pkg', {
      pages: { home: page() },
      tabs: [{ key: 'home', label: { en: 'A' }, icon: 'library', page: 'home' }],
    }),
  ])
  assert.equal(navigation.tabs.length, 1)
  assert.equal(navigation.tabs[0]!.owner, 'a.pkg')
  assert.ok(navigation.conflicts.includes('tab:home'))
  assert.ok(navigation.conflicts.includes('page:home'))
})

test('a main experience orders the bar and drops tabs it does not list', () => {
  const docs = [
    doc('lr.official.immersive', {
      pages: { discover: page() },
      tabs: [{ key: 'discover', label: { en: 'Discover' }, icon: 'clapperboard', page: 'discover' }],
    }),
    doc('lr.official.set', {
      navigation: { tabs: ['discover', 'library', 'profile'] },
      pages: {},
      tabs: [
        { key: 'library', label: { en: 'Library' }, icon: 'library', page: 'library' },
        { key: 'profile', label: { en: 'Me' }, icon: 'user', page: 'profile' },
      ],
    }),
    doc('studio.extra', {
      pages: { extra: page() },
      tabs: [{ key: 'extra', label: { en: 'Extra' }, icon: 'folder', page: 'extra' }],
    }),
  ]
  const navigation = buildNavigation(docs, 'lr.official.set')
  assert.deepEqual(
    navigation.tabs.map(tab => tab.key),
    ['discover', 'library', 'profile'],
  )
  assert.equal(navigation.mainId, 'lr.official.set')
  // The bar is a property of the installed bundle; uninstalling it returns to
  // order-by-contribution without a new install step.
  const pure = buildNavigation(docs, null)
  assert.deepEqual(
    pure.tabs.map(tab => tab.key),
    ['discover', 'library', 'profile', 'extra'],
  )
})

test('A to B to A keeps B in the same place', () => {
  const a = doc('lr.official.immersive', {
    pages: { discover: page() },
    tabs: [
      { key: 'discover', label: { en: 'Discover' }, icon: 'clapperboard', page: 'discover', order: 10 },
    ],
  })
  const b = doc('lr.official.episodes', {
    pages: { shows: page() },
    tabs: [{ key: 'shows', label: { en: 'Shows' }, icon: 'episodes', page: 'shows', order: 20 }],
  })
  const first = buildNavigation([a, b], null)
  const second = buildNavigation([b], null)
  const third = buildNavigation([a, b], null)
  assert.deepEqual(first.tabs.map(tab => tab.key), third.tabs.map(tab => tab.key))
  assert.deepEqual(second.tabs.map(tab => tab.key), ['shows'])
})

test('a package cannot take over a host page', () => {
  const navigation = buildNavigation([
    doc('lr.test.greedy', {
      pages: { library: page(), own: page() },
      tabs: [{ key: 'own', label: { en: 'Own' }, icon: 'library', page: 'own' }],
    }),
  ])
  assert.equal(navigation.pages.library, undefined)
  assert.ok(navigation.pages.own)
  assert.ok(navigation.conflicts.includes('page:library'))
})

test('a conditional tab appears only when its dependency is installed', () => {
  const history = doc('lr.official.history', {
    pages: { history: page() },
    tabs: [
      {
        key: 'history',
        label: { en: 'History' },
        icon: 'history',
        page: 'history',
        when: { installed: 'lr.official.history' },
      },
    ],
    profile: [
      {
        key: 'history',
        label: { en: 'Watch history' },
        action: { type: 'navigate', page: 'history' },
        when: { installed: 'lr.official.history' },
      },
    ],
  })
  const withIt = buildNavigation([history, doc('lr.official.likes')], null, {
    installedIds: new Set(['lr.official.history', 'lr.official.likes']),
  })
  assert.deepEqual(withIt.tabs.map(tab => tab.key), ['history'])
  assert.deepEqual(withIt.profile.map(entry => entry.key), ['history'])

  const without = buildNavigation([history], null, { installedIds: new Set(['lr.official.likes']) })
  assert.deepEqual(without.tabs, [])
  assert.deepEqual(without.profile, [])
})

test('gestures and the end policy come from the main experience', () => {
  const immersive = doc('lr.official.immersive', {
    gestures: { vertical: 'work', horizontal: 'episode' },
    endPolicy: { default: 'nextEpisode', options: ['nextEpisode', 'pause'] },
  })
  const episodes = doc('lr.official.episodes', {
    endPolicy: { default: 'nextWork', options: ['nextWork', 'loop'] },
  })
  const navigation = buildNavigation([immersive, episodes], 'lr.official.immersive')
  assert.equal(navigation.gestures?.vertical, 'work')
  assert.equal(navigation.endPolicy?.default, 'nextEpisode')
})

const packages: InstalledDoc[] = JSON.parse(readFileSync(new URL('./fixtures/optional-packages.json', import.meta.url), 'utf8'))
for (let mask = 0; mask < 32; mask++) {
  test(`optional packages ${mask.toString(2).padStart(5, '0')}: feed, shuffle, episodes, history, saves`, () => {
    const selected = packages.filter((_, index) => !!(mask & (1 << index)))
    const [feed, shuffle, episodes, history, likes] = [1, 2, 4, 8, 16].map(bit => !!(mask & bit))
    const nav = buildNavigation(selected)
    assert.equal(!!nav.pages.discover, feed)
    assert.equal(!!nav.pages.history, history)
    assert.equal(!!nav.pages.likes, likes)
    assert.equal(nav.profile.some(row => row.action?.target === 'random'), shuffle)
    assert.equal(!!nav.endPolicy, episodes)
    assert.equal(nav.sorts.length, shuffle ? 2 : 0)
    assert.deepEqual(playbackFeatures(selected), {
      episodes, shuffle, history, historyPage: history, likes, favorites: likes,
      horizontal: feed && episodes, doubleTap: feed && likes,
    })
    const tabs = ensureCoreTabs(nav.tabs)
    assert.equal(resolveLaunch(tabs, nav, 'continue').tab, feed ? 'discover' : 'library')
    assert.equal(resolveLaunch(tabs, nav, 'last', 'discover').missing, !feed)
    assert.equal(playbackFeatures(selected.filter(pkg => !pkg.capabilities?.includes('history.write'))).history, false)
  })
}

test('one package cannot supply the consent another package lacks', () => {
  const reader = { ...doc('reader'), capabilities: ['history.read', 'history.write', 'state.write'] }
  const other = { ...doc('other'), grants: ['history.record', 'likes.write', 'favorites.write'] }
  const features = playbackFeatures([reader, other])
  assert.equal(features.history || features.historyPage || features.likes || features.favorites, false)
})

test('an unmounted bundled default is not a missing user preference', () => {
  const nav = buildNavigation([])
  const tabs = ensureCoreTabs([])
  assert.equal(resolveLaunch(tabs, nav, null, null, 'browse').tab, 'library')
  assert.equal(resolveLaunch(tabs, nav, null, null, 'browse').missing, false)
  assert.equal(resolveLaunch(tabs, nav, 'browse', null, 'library').missing, true)
  assert.equal(resolveLaunch(tabs, nav, 'last', 'removed', 'library').missing, true)
  const browse = { ...tabs[0]!, key: 'books', page: 'browse' }
  assert.equal(resolveLaunch([...tabs, browse], nav, null, null, 'browse').tab, 'books')
})

test('a contributed feed can be renamed without changing the start preference logic', () => {
  const shelf = doc('third.party', {
    tabs: [{ key: 'newtab', page: 'films', icon: 'play', label: { en: 'Films' } }],
    pages: { films: { node: { type: 'immersiveStage' } } },
  })
  const nav = buildNavigation([shelf])
  assert.deepEqual(resolveLaunch(nav.tabs, nav, 'continue'), { tab: 'newtab', mode: 'continue', missing: false })
  assert.equal(resolveLaunch(nav.tabs, nav, 'films').tab, 'newtab')
})

test('a server-installed experience keeps the host extension centre reachable', () => {
  const shelf = doc('third.party', {
    tabs: [{ key: 'newtab', page: 'films', icon: 'play', label: { en: 'Films' } }],
    pages: { films: { node: { type: 'immersiveStage' } } },
  })
  const nav = buildNavigation([shelf])
  const core = ensureCoreTabs(nav.tabs)
  assert.equal(core.some(tab => tab.page === 'extensions'), false)
  const withCenter = ensureCenterTab(core, true)
  const center = withCenter.find(tab => tab.page === 'extensions')
  assert.ok(center)
  assert.equal(center?.owner, 'host')
  assert.equal(ensureCenterTab(core, false).length, core.length)
  const conflict: NavTab[] = [...core, { ...center!, key: 'host-extensions', page: 'films' }]
  const resolved = ensureCenterTab(conflict, true)
  const resolvedCenter = resolved.find(tab => tab.page === 'extensions')
  assert.ok(resolvedCenter)
  assert.notEqual(resolvedCenter?.key, 'host-extensions')
})

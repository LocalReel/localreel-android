import assert from 'node:assert/strict'
import test from 'node:test'

import { continueWorks, decideOnEnd, pageIndexAt } from './flow.ts'

test('an offset rounds to the page the pager will snap to', () => {
  assert.equal(pageIndexAt(0, 800), 0)
  assert.equal(pageIndexAt(400, 800), 1)
  assert.equal(pageIndexAt(799, 800), 1)
  assert.equal(pageIndexAt(1120, 800), 1)
  assert.equal(pageIndexAt(1360, 800), 2)
})

test('a half page rounds up, because that is the nearer page', () => {
  assert.equal(pageIndexAt(801, 800), 1)
  assert.equal(pageIndexAt(1199, 800), 1)
  assert.equal(pageIndexAt(1201, 800), 2)
})

test('nonsense offsets and heights stay on the first page', () => {
  assert.equal(pageIndexAt(-120, 800), 0)
  assert.equal(pageIndexAt(Number.NaN, 800), 0)
  assert.equal(pageIndexAt(500, 0), 0)
  assert.equal(pageIndexAt(500, Number.NaN), 0)
})

test('continue watching keeps only works with unfinished progress, in order', () => {
  const works = [
    { id: 'fresh', position: 0, finished: false },
    { id: 'started', position: 42, finished: false },
    { id: 'done', position: 30, finished: true },
    { id: 'almost', position: 0.6, finished: false },
  ]
  assert.deepEqual(
    continueWorks(works).map(work => work.id),
    ['started', 'almost'],
  )
})

test('the end-of-playback table, written out independently', () => {
  // policy, nextEpisode, nextWork -> expected action
  const table: Array<[Parameters<typeof decideOnEnd>[0], boolean, boolean, string]> = [
    ['loop', false, false, 'loop'],
    ['loop', true, true, 'loop'],
    ['nextEpisode', true, false, 'nextEpisode'],
    ['nextEpisode', false, false, 'ended'],
    ['nextEpisode', false, true, 'ended'],
    ['nextWork', true, true, 'nextWork'],
    ['nextWork', true, false, 'ended'],
    ['pause', true, true, 'ended'],
    ['pause', false, false, 'ended'],
  ]
  for (const [policy, hasNextEpisode, hasNextWork, expected] of table) {
    assert.equal(decideOnEnd(policy, { hasNextEpisode, hasNextWork }), expected, `${policy}/${hasNextEpisode}/${hasNextWork}`)
  }
})

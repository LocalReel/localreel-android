import assert from 'node:assert/strict'
import test from 'node:test'

import { clearWatchReturn, rememberWatchReturn, takeWatchReturn } from './watchReturn.ts'

/**
 * The fullscreen player hands one episode and position back to the feed.
 * It is one-shot, scoped to the work that opened it, and expires, so a stale
 * hand-off can never move a later visit to another work.
 */

test('a hand-off is consumed once for the work that opened it', () => {
  clearWatchReturn()
  rememberWatchReturn({ workId: 'work-a', mediaId: 6, position: 17.5, at: Date.now() })
  assert.equal(takeWatchReturn('work-b'), null)
  const value = takeWatchReturn('work-a')
  assert.deepEqual(value && { mediaId: value.mediaId, position: value.position }, { mediaId: 6, position: 17.5 })
  assert.equal(takeWatchReturn('work-a'), null)
})

test('an expired hand-off is forgotten rather than applied', () => {
  clearWatchReturn()
  rememberWatchReturn({ workId: 'work-a', mediaId: 6, position: 17, at: Date.now() - 10 * 60_000 })
  assert.equal(takeWatchReturn('work-a'), null)
  assert.equal(takeWatchReturn('work-a'), null)
})

test('no work id means no hand-off', () => {
  clearWatchReturn()
  rememberWatchReturn({ workId: 'work-a', mediaId: 6, position: 17, at: Date.now() })
  assert.equal(takeWatchReturn(null), null)
  // A query without a work did not consume it, so the right work still gets it.
  assert.notEqual(takeWatchReturn('work-a'), null)
})

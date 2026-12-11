import assert from 'node:assert/strict'
import test from 'node:test'

import { pageIndexAt } from './flow.ts'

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

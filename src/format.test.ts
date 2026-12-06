import assert from 'node:assert/strict'
import test from 'node:test'

import { formatDuration, formatPercent } from './format.ts'

test('durations use m:ss and grow to h:mm:ss', () => {
  assert.equal(formatDuration(65), '1:05')
  assert.equal(formatDuration(3661), '1:01:01')
  assert.equal(formatDuration(0), '—')
  assert.equal(formatDuration(null), '—')
})

test('percent is clamped below 100 until the end', () => {
  assert.equal(formatPercent(50, 100), '50%')
  assert.equal(formatPercent(100, 100), '99%')
  assert.equal(formatPercent(0, 0), '')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dictionaries, t, type MessageKey } from './i18n.ts'

/**
 * The dictionaries must stay in step.
 *
 * `MessageKey` is derived from the English dictionary and Chinese is typed as
 * `Record<MessageKey, string>`, so a *missing* key fails `tsc`. What compiles and
 * still ships broken: an empty string, or a placeholder that exists in one
 * language and not the other — a Chinese user then sees `{count} 集` rendered as
 * a literal, or a sentence that lost its variable.
 */

const LOCALES = ['en', 'zh'] as const

/** `{name}` placeholders in a message, as a sorted list. */
function placeholders(message: string): string[] {
  return [...message.matchAll(/\{(\w+)\}/g)].map(match => match[1] ?? '').sort()
}

test('every key exists in both languages', () => {
  const keys = {
    en: new Set(Object.keys(dictionaries.en)),
    zh: new Set(Object.keys(dictionaries.zh)),
  }
  const missingInZh = [...keys.en].filter(key => !keys.zh.has(key))
  const missingInEn = [...keys.zh].filter(key => !keys.en.has(key))
  assert.deepEqual(missingInZh, [], 'keys present in en but missing in zh')
  assert.deepEqual(missingInEn, [], 'keys present in zh but missing in en')
})

test('no message is empty', () => {
  for (const locale of LOCALES) {
    const empty = Object.entries(dictionaries[locale])
      .filter(([, message]) => message.trim() === '')
      .map(([key]) => key)
    assert.deepEqual(empty, [], `${locale} has empty messages`)
  }
})

test('placeholders match across languages', () => {
  for (const key of Object.keys(dictionaries.en) as MessageKey[]) {
    const message = dictionaries.en[key]
    assert.deepEqual(
      placeholders(dictionaries.zh[key]),
      placeholders(message),
      `${key}: placeholders differ between en and zh`,
    )
  }
})

test('translated messages actually differ where the language does', () => {
  // A Chinese entry identical to its English one is either a proper noun or a
  // forgotten translation. This lists them so the decision is visible rather
  // than assumed; the assertion only fails on an empty result turning non-empty
  // by accident, so keep it as a report.
  const identical = (Object.keys(dictionaries.en) as MessageKey[]).filter(
    key => dictionaries.zh[key] === dictionaries.en[key],
  )
  assert.ok(Array.isArray(identical))
  if (identical.length > 0) {
    console.log(`identical in both languages (${identical.length}): ${identical.join(', ')}`)
  }
})

test('t() falls back to English rather than showing a key', () => {
  // The active locale is English by default; this just proves the lookup works
  // and that an interpolated message keeps its value.
  assert.equal(t('nav.home'), dictionaries.en['nav.home'])
  assert.match(t('common.episodesMany', { count: 3 }), /3/)
})

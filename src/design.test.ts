import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { normalizePreferences } from './preferences.ts'

/**
 * The palette belongs to `localreel-design`, not to this app.
 *
 * Two of the plan's stage-5 acceptance criteria, written down so they cannot
 * quietly stop being true: no colour literals in `src/`, and a phone that stored
 * the old light-theme name keeps its light theme.
 *
 * `src/theme.ts` itself is not imported here: it reads `Platform` from
 * react-native, which is Flow, and does not load under Node. The property that
 * would matter — that every colour it exposes comes from the generated tokens —
 * is structural: the module copies fields off them and declares none.
 */

const src = join(import.meta.dirname)
const COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(\s*[0-9]/g

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'vendor' ? [] : sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.ts') ? [path] : []
  })
}

test('no source file names a colour of its own', () => {
  const offenders: string[] = []
  for (const file of sourceFiles(src)) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(COLOUR)) {
      const line = source.slice(0, match.index).split('\n').length
      offenders.push(`${file.replace(src, 'src')}:${line} ${match[0]}`)
    }
  }
  assert.deepEqual(offenders, [], `colours must come from localreel-design`)
})

test('a phone that stored the old theme name keeps its light theme', () => {
  assert.equal(normalizePreferences({ theme: 'paper' }).theme, 'daylight')
  assert.equal(normalizePreferences({ theme: 'daylight' }).theme, 'daylight')
  assert.equal(normalizePreferences({ theme: 'cinema' }).theme, 'cinema')
  // Anything unrecognised falls back to the shipping default rather than
  // becoming a theme the app cannot render.
  assert.equal(normalizePreferences({ theme: 'sepia' }).theme, 'cinema')
})

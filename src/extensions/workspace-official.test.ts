import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  applyWorkspace,
  exportWorkspace,
  parseWorkspace,
  planWorkspaceImport,
  serializeWorkspace,
  workspaceInstalledRefs,
} from './workspace.ts'
import { parseDocument } from './schema.ts'
import {
  emptyState,
  withInstalls,
  withMainExperience,
  type ExtensionState,
  type InstallRecord,
} from './state.ts'

const catalog = JSON.parse(
  readFileSync(new URL('../../vendor/experiences/catalog.json', import.meta.url), 'utf8'),
) as Array<{ id: string; version: string; digest: string; android: unknown }>
const KEY = 'official-server|1'

function records(): InstallRecord[] {
  return catalog.map(item => {
    const parsed = parseDocument(item.android, item.id + '.android')
    assert.equal(parsed.ok, true, `official ${item.id} parses`)
    if (!parsed.ok) throw new Error('unreachable')
    return {
      id: item.id,
      version: item.version,
      digest: item.digest,
      installedAt: 1,
      capabilities: parsed.value.capabilities ?? [],
      grants: [],
      document: parsed.value,
    }
  })
}

function stateWithMain(main: string): ExtensionState {
  let state = withInstalls(emptyState('device'), KEY, records())
  state = withMainExperience(state, KEY, main)
  return state
}

test('official package workspace export previews on another device and restores the previous layout', () => {
  const installed = records()
  const first = stateWithMain('localreel.library')
  const exported = exportWorkspace(first.accounts[KEY]!)
  const text = serializeWorkspace(exported)
  const parsed = parseWorkspace(text)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) throw new Error('unreachable')
  assert.equal(exported.experiences.length, 4)
  assert.equal(exported.experiences.find(item => item.main)?.id, 'localreel.library')

  const destination = stateWithMain('localreel.standard')
  const preview = planWorkspaceImport(parsed.value, {
    catalog: [],
    installed: workspaceInstalledRefs(destination.accounts[KEY]!),
  })
  assert.equal(preview.missing.length, 0)
  assert.equal(preview.digest_mismatch.length, 0)
  assert.equal(preview.main_missing, false)
  assert.equal(preview.resolved.filter(item => item.installed).length, 4)
  assert.equal(preview.resolved.find(item => item.main)?.id, 'localreel.library')

  const applied = applyWorkspace(destination, KEY, parsed.value, preview)
  assert.equal(applied.changed, true)
  assert.equal(applied.state.accounts[KEY]!.mainExperience, 'localreel.library')

  const old = exportWorkspace(destination.accounts[KEY]!)
  const oldParsed = parseWorkspace(serializeWorkspace(old))
  assert.equal(oldParsed.ok, true)
  if (!oldParsed.ok) throw new Error('unreachable')
  const rollbackPreview = planWorkspaceImport(oldParsed.value, {
    catalog: [],
    installed: workspaceInstalledRefs(applied.state.accounts[KEY]!),
  })
  const rolledBack = applyWorkspace(applied.state, KEY, oldParsed.value, rollbackPreview)
  assert.equal(rolledBack.changed, true)
  assert.equal(rolledBack.state.accounts[KEY]!.mainExperience, 'localreel.standard')
  assert.equal(installed.length, 4)
})

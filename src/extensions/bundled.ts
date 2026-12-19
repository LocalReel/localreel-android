import { selected, type Selection } from '../../vendor/experiences/selection.ts'
import { buildNavigation, type InstalledDoc } from './navigation.ts'
import { parseDocument } from './schema.ts'

interface Source {
  id: string
  slot: string
  version: string
  preinstall: boolean
  digest: string
  android: unknown
}

function contribution(item: Source | undefined): InstalledDoc | null {
  if (!item) return null
  const parsed = parseDocument(item.android, item.id + '.android')
  if (!parsed.ok) return null
  return {
    id: item.id,
    version: item.version,
    document: parsed.value,
    capabilities: parsed.value.capabilities ?? [],
    grants: [],
  }
}

/** Resolve only the embedded release entries. Server packages retain their own grants. */
export function bundledView(catalog: Source[], choice: Selection | null) {
  const main = contribution(selected(catalog, choice, 'main'))
  if (!main?.document.tabs?.some(tab => tab.page === 'library')) return null
  const center = contribution(selected(catalog, choice, 'extensions'))
  const hasCenter = !!center?.document.tabs?.some(tab => tab.page === 'extensions')
  const docs = center && hasCenter ? [main, center] : [main]
  const nav = buildNavigation(docs, main.id)
  if (nav.conflicts.length || !nav.tabs.some(t => ['settings', 'profile'].includes(t.page))) return null
  const owners = Object.fromEntries(docs.map(doc => [doc.id, doc])) as Record<string, InstalledDoc>
  const startup = main.document.startup?.page ?? null
  return { tabs: nav.tabs, hasCenter, owners, startup, nav }
}

import { parseMediaFlow } from '../../vendor/experiences/flow.ts'
import { selected, type Selection } from '../../vendor/experiences/selection.ts'
import { buildNavigation, type InstalledDoc } from './navigation.ts'
import { parseDocument } from './schema.ts'

export interface Source {
  id: string
  slot: string
  version: string
  preinstall: boolean
  digest: string
  name?: { en: string; zh?: string }
  android: unknown
  /** Runtime manifest component id when it is not the bundled `<id>.android`. */
  componentId?: string
}

function contribution(item: Source | undefined): InstalledDoc | null {
  if (!item) return null
  const parsed = parseDocument(item.android, item.componentId ?? item.id + '.android')
  if (!parsed.ok) return null
  return {
    id: item.id,
    version: item.version,
    document: parsed.value,
    capabilities: parsed.value.capabilities ?? [],
    grants: [],
  }
}

/** Resolve the selected document without inheriting grants from other packages. */
export function bundledView(catalog: Source[], choice: Selection | null) {
  const item = selected(catalog, choice, 'main')
  const flow = item && parseMediaFlow(item.android, item.componentId ?? item.id + '.android')
  const main = contribution(item)
  const center = contribution(selected(catalog, choice, 'extensions'))
  const hasCenter = !!center?.document.tabs?.some(tab => tab.page === 'extensions')
  if (flow) {
    const nav = buildNavigation([])
    return { flow, tabs: nav.tabs, hasCenter, owners: {} as Record<string, InstalledDoc>, startup: null, nav }
  }
  if (!main?.document.tabs?.some(tab => tab.page === 'library')) return null
  const docs = center && hasCenter ? [main, center] : [main]
  const nav = buildNavigation(docs, main.id)
  if (nav.conflicts.length || !nav.tabs.some(t => ['settings', 'profile'].includes(t.page))) return null
  const owners = Object.fromEntries(docs.map(doc => [doc.id, doc])) as Record<string, InstalledDoc>
  const startup = main.document.startup?.page ?? null
  return { flow: null, tabs: nav.tabs, hasCenter, owners, startup, nav }
}

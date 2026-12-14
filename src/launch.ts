import type { NavTab, NavModel } from './extensions/navigation.ts'

export function resolveLaunch(tabs: NavTab[], nav: NavModel, requested: string | null, last?: string | null) {
  const preferred = requested === 'last' ? last : requested
  const stage = tabs.find(tab => nav.pages[tab.page]?.page.node.type === 'immersiveStage')
  const target = preferred === 'continue' ? stage : tabs.find(tab => tab.key === preferred || tab.page === preferred)
  const library = tabs.find(tab => tab.page === 'library')
  return {
    tab: target?.key ?? library?.key ?? tabs[0]?.key ?? 'library',
    mode: preferred === 'continue' && stage ? 'continue' as const : 'recommended' as const,
    missing: !!preferred && !target,
  }
}

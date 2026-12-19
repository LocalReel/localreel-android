import { Component, createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

import catalog from '../../vendor/experiences/catalog.json'
import { choose, deviceSelection, selected, type Selection } from '../../vendor/experiences/selection'
import { useApp } from '../AppContext'
import { Screen } from '../components/Screen'
import { Text } from '../components/Text'
import { space } from '../theme'
import { bundledView } from './bundled'

const storageKey = 'localreel.interface.android'
const Interface = createContext<{
  view: NonNullable<ReturnType<typeof bundledView>>
  manage: () => void
  selection: Selection | null
  applySelection: (next: Selection) => Promise<void>
} | null>(null)

export function useInterface() {
  const value = useContext(Interface)
  if (!value) throw new Error('InterfaceHost is missing')
  return value
}

/** Optional access for package pages that may render outside the bundled host. */
export function useOptionalInterface() {
  return useContext(Interface)
}

class Boundary extends Component<{ children: ReactNode; recover: () => void }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.recover() }
  render() { return this.state.failed ? null : this.props.children }
}

export function InterfaceLink() {
  const { manage } = useInterface()
  const { prefs } = useApp()
  return (
    <Pressable accessibilityRole="button" onPress={manage} style={{ paddingVertical: space.md }}>
      <Text tone="accent">{prefs.language === 'zh' ? '本机界面与恢复' : 'Interface and recovery'}</Text>
    </Pressable>
  )
}

export function InterfaceHost({ children }: { children: ReactNode }) {
  const { prefs, theme } = useApp()
  const zh = prefs.language === 'zh'
  const [selection, setSelection] = useState<Selection | null>()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    async function read() {
      try {
        const raw = await AsyncStorage.getItem(storageKey)
        const choice = deviceSelection(raw, catalog)
        if (!live) return
        if (raw === null && choice) await AsyncStorage.setItem(storageKey, JSON.stringify(choice))
        if (live) setSelection(choice)
      } catch {
        if (live) { setSelection(null); setFailed(true) }
      }
    }
    void read()
    return () => { live = false }
  }, [])

  async function save(next: Selection) {
    setBusy(true)
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify(next))
      setSelection(next)
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  if (selection === undefined) return <ActivityIndicator />
  const view = bundledView(catalog, selection)
  const manage = () => setEditing(true)
  if (view && !editing) {
    return (
      <Interface.Provider value={{ view, manage, selection, applySelection: save }}>
        <Boundary recover={manage}>{children}</Boundary>
      </Interface.Provider>
    )
  }
  return (
    <Screen scroll contentStyle={{ gap: space.lg, paddingTop: space.xl }}>
      <Text variant="kicker" tone="accent">LocalReel</Text>
      <Text variant="title">{zh ? '本机界面与恢复' : 'Interface and recovery'}</Text>
      <Text tone="muted">
        {zh ? '只更改本机界面。媒体、进度、布局和授权均保留。' :
          'Only the interface on this device changes. Media, progress, layout and permissions are kept.'}
      </Text>
      {failed && <Text tone="danger">{zh ? '无法读写本机存储。' : 'Device storage is unavailable.'}</Text>}
      {catalog.map(item => {
        const slot = item.slot === 'main' ? 'main' : 'extensions'
        const current = selected(catalog, selection, slot)
        const active = current === item
        const label = zh ? item.name.zh : item.name.en
        const action = active ? (zh ? '移除' : 'Remove') : current ? (zh ? '切换' : 'Switch') : (zh ? '安装' : 'Install')
        return (
          <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Text variant="heading">{label}</Text>
              <Text tone="muted" variant="small">
                {item.version} · {active ? (zh ? '已启用' : 'Active') : (zh ? '可安装' : 'Available')}
              </Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={action + ' ' + label} disabled={busy}
              onPress={() => { setEditing(true); void save(choose(selection, slot, active ? null : item.digest)) }}
              style={{ padding: space.md, backgroundColor: theme.raised }}>
              <Text tone="accent">{action}</Text>
            </Pressable>
          </View>
        )
      })}
      {view ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => setEditing(false)}
          style={{ paddingVertical: space.md }}>
          <Text tone="accent">{zh ? '进入 LocalReel' : 'Open LocalReel'}</Text>
        </Pressable>
      ) : (
        <Text tone="muted">{zh ? '请选择可用的主体验。' : 'Choose a working main interface to continue.'}</Text>
      )}
    </Screen>
  )
}

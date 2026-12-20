import { Component, createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

import catalog from '../../vendor/experiences/catalog.json'
import previousCatalog from '../../vendor/experiences/previous.json'
import { choose, deviceCatalog, deviceSelection, selected, type Selection } from '../../vendor/experiences/selection'
import { useApp } from '../AppContext'
import { Screen } from '../components/Screen'
import { Text } from '../components/Text'
import { space } from '../theme'
import { bundledView, type Source } from './bundled'
import { useExtensions } from './context'
import { deviceArch } from './deviceArch'
import type { RuntimeCatalogResult } from './runtimeCatalog'
import { loadAndroidRuntimeCatalog } from './runtimeTransport'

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
  const { prefs, theme, connection } = useApp()
  const { account } = useExtensions()
  const zh = prefs.language === 'zh'
  const [selection, setSelection] = useState<Selection | null>()
  const [runtime, setRuntime] = useState<RuntimeCatalogResult | null>(null)
  const [reloadAttempt, setReloadAttempt] = useState(0)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    setSelection(undefined)
    setRuntime(null)
    loadAndroidRuntimeCatalog(connection, catalog, account, deviceArch()).then(result => {
      if (live) setRuntime(result)
    }).catch(() => {
      if (live) setRuntime({ catalog: [], source: 'offline', revision: null, diagnostics: ['catalog load failed'] })
    })
    return () => { live = false }
  }, [connection?.baseUrl, connection?.user.id, reloadAttempt, account])

  useEffect(() => {
    if (!runtime) return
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
  }, [runtime])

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

  if (!runtime || selection === undefined) return <ActivityIndicator />
  const activeCatalog = deviceCatalog<Source>(catalog, previousCatalog, runtime.catalog, selection)
  const view = bundledView(activeCatalog, selection)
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
      <Text tone="muted" variant="small">
        {runtime.source === 'server'
          ? (zh ? `运行时目录 · 修订 ${runtime.revision ?? '?'} · ${runtime.catalog.length} 个兼容包` : `Runtime catalog · revision ${runtime.revision ?? '?'} · ${runtime.catalog.length} compatible packages`)
          : (zh ? '服务器目录不可用 · 使用离线内置包恢复' : 'Server catalog unavailable · using offline bundled packages for recovery')}
      </Text>
      {runtime.source === 'server' && runtime.catalog.length === 0 && (
        <Text tone="danger">{zh ? '服务器没有发布兼容的体验包。仍可选择本机自带的界面。' : 'No compatible experience is published on this server. Installed layouts are available below.'}</Text>
      )}
      {runtime.diagnostics.length > 0 && (
        <Text tone="muted" variant="small">
          {zh ? '目录诊断：' : 'Catalog diagnostics: '}{runtime.diagnostics.join('; ')}
        </Text>
      )}
      {activeCatalog.map(item => {
        const slot = item.slot === 'main' ? 'main' : 'extensions'
        const current = selected(activeCatalog, selection, slot)
        const active = current === item
        const label = zh ? (item.name?.zh ?? item.id) : (item.name?.en ?? item.id)
        const action = active ? (zh ? '移除' : 'Remove') : current ? (zh ? '切换' : 'Switch') : (zh ? '安装' : 'Install')
        return (
          <View key={item.digest} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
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
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setReloadAttempt(value => value + 1)}
        style={{ paddingVertical: space.md }}>
        <Text tone="accent">{zh ? '刷新运行时目录' : 'Refresh runtime catalog'}</Text>
      </Pressable>
    </Screen>
  )
}

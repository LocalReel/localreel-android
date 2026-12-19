import { useEffect, useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

import catalog from '../../../vendor/experiences/catalog.json'
import { choose, selected, type Selection } from '../../../vendor/experiences/selection'
import { useApp } from '../../AppContext'
import { Screen } from '../../components/Screen'
import { Text } from '../../components/Text'
import { useInterface } from '../../extensions/InterfaceHost'
import { HOST_API, parseDocument } from '../../extensions/schema'
import {
  parseWorkspace,
  planWorkspaceImport,
  serializeWorkspace,
  WORKSPACE_SCHEMA,
  type Workspace,
  type WorkspacePackageRef,
} from '../../extensions/workspace'
import { space } from '../../theme'
import type { Preferences } from '../../preferences'

const KEY = 'localreel.workspace.android'

function officialRefs(): WorkspacePackageRef[] {
  return catalog.map(item => {
    const parsed = parseDocument(item.android, item.id + '.android')
    return {
      id: item.id,
      version: item.version,
      digest: item.digest,
      components: parsed.ok ? [parsed.value.id] : [item.id],
    }
  })
}

function currentWorkspace(selection: Selection | null, prefs: Preferences): Workspace {
  const main = selected(catalog, selection, 'main')
  return {
    schema: WORKSPACE_SCHEMA,
    host: { role: 'android', host_api: HOST_API, platform: 'android' },
    experiences: catalog.map(item => ({
      id: item.id,
      version: item.version,
      digest: item.digest,
      main: main?.id === item.id,
    })),
    preferences: {
      language: prefs.language,
      theme: prefs.theme,
      autoNext: prefs.autoNext,
      keepAwake: prefs.keepAwake,
      compatible: prefs.compatible,
      feedMuted: prefs.feedMuted,
      watchMuted: prefs.watchMuted,
      watchVolume: prefs.watchVolume,
    },
  }
}

export function WorkspaceSettings() {
  const { theme, prefs, updatePrefs } = useApp()
  const { selection, applySelection } = useInterface()
  const zh = prefs.language === 'zh'
  const [value, setValue] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [preview, setPreview] = useState<Workspace | null>(null)

  useEffect(() => {
    AsyncStorage.getItem(KEY).then(stored => {
      if (stored) setValue(stored)
    }).catch(() => {})
  }, [])

  const exportCurrent = async () => {
    const text = serializeWorkspace(currentWorkspace(selection, prefs), true)
    setValue(text)
    setPreview(null)
    setNotice(zh ? '已导出当前布局快照' : 'Current layout snapshot prepared')
    await AsyncStorage.setItem(KEY, text).catch(() => {})
  }

  const runPreview = async () => {
    const parsed = parseWorkspace(value)
    if (!parsed.ok) {
      setPreview(null)
      setNotice(`${parsed.error.code}: ${parsed.error.message}`)
      return
    }
    const refs = officialRefs()
    const plan = planWorkspaceImport(parsed.value, { catalog: refs, installed: refs })
    if (plan.missing.length || plan.digest_mismatch.length || plan.main_missing) {
      setPreview(null)
      setNotice(
        zh
          ? `缺少 ${plan.missing.length}，摘要不符 ${plan.digest_mismatch.length}，主体验不可用 ${plan.main_missing ? '是' : '否'}`
          : `missing ${plan.missing.length}, digest mismatch ${plan.digest_mismatch.length}, main missing ${plan.main_missing}`,
      )
      return
    }
    setPreview(parsed.value)
    const main = parsed.value.experiences.find(item => item.main)
    setNotice(
      zh
        ? `可应用：${plan.resolved.length} 个包可解析，主体验 ${main?.id ?? '无'}`
        : `Ready: ${plan.resolved.length} packages resolve, main ${main?.id ?? 'none'}`,
    )
    await AsyncStorage.setItem(KEY, value).catch(() => {})
  }

  const applyPreview = async () => {
    if (!preview) return
    const mainRef = preview.experiences.find(item => item.main)
    const mainEntry = mainRef
      ? catalog.find(item => item.id === mainRef.id && item.digest === mainRef.digest)
      : undefined
    const extensionRef = preview.experiences.find(item => item.id === 'localreel.extensions')
    const extensionEntry = extensionRef
      ? catalog.find(item => item.id === extensionRef.id && item.digest === extensionRef.digest)
      : undefined
    if (!mainEntry) {
      setNotice(zh ? '没有可应用的主体验' : 'No applicable main experience')
      return
    }
    let next = choose(selection, 'main', mainEntry.digest)
    next = choose(next, 'extensions', extensionEntry?.digest ?? null)
    await applySelection(next)
    const restored = preview.preferences ?? {}
    const patch: Partial<Preferences> = {}
    if (typeof restored.autoNext === 'boolean') patch.autoNext = restored.autoNext
    if (typeof restored.keepAwake === 'boolean') patch.keepAwake = restored.keepAwake
    if (typeof restored.compatible === 'boolean') patch.compatible = restored.compatible
    if (typeof restored.feedMuted === 'boolean') patch.feedMuted = restored.feedMuted
    if (typeof restored.watchMuted === 'boolean') patch.watchMuted = restored.watchMuted
    if (typeof restored.watchVolume === 'number' && restored.watchVolume >= 0 && restored.watchVolume <= 1) {
      patch.watchVolume = restored.watchVolume
    }
    if (restored.language === 'system' || restored.language === 'en' || restored.language === 'zh') {
      patch.language = restored.language
    }
    if (restored.theme === 'cinema' || restored.theme === 'daylight') patch.theme = restored.theme
    if (Object.keys(patch).length) updatePrefs(patch)
    setNotice(
      zh
        ? `已切到 ${mainEntry.name.zh}${extensionEntry ? ' + 扩展中心' : ''}`
        : `Applied ${mainEntry.name.en}${extensionEntry ? ' + extension center' : ''}`,
    )
  }

  return (
    <Screen scroll contentStyle={{ gap: space.lg, paddingBottom: space.xxl }}>
      <Text variant="kicker" tone="accent">
        {zh ? '工作空间' : 'WORKSPACE'}
      </Text>
      <Text variant="title">{zh ? '布局快照预览' : 'Layout snapshot preview'}</Text>
      <Text tone="muted">
        {zh
          ? '只预览和应用已安装且摘要匹配的包；不安装包、不改变授权，不携带路径、令牌或账号。'
          : 'Preview and apply only installed packages with matching digests. Nothing is installed or granted, and the snapshot never carries paths, tokens or accounts.'}
      </Text>
      <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={zh ? '导出当前布局' : 'Export current layout'}
          onPress={() => void exportCurrent()}
          style={{ padding: space.md, backgroundColor: theme.raised, borderRadius: 12 }}
        >
          <Text tone="accent">{zh ? '导出当前布局' : 'Export current layout'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={zh ? '预览导入' : 'Preview import'}
          onPress={() => void runPreview()}
          style={{ padding: space.md, backgroundColor: theme.raised, borderRadius: 12 }}
        >
          <Text tone="accent">{zh ? '预览导入' : 'Preview import'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={zh ? '应用预览' : 'Apply preview'}
          disabled={!preview}
          onPress={() => void applyPreview()}
          style={{
            padding: space.md,
            backgroundColor: theme.raised,
            borderRadius: 12,
            opacity: preview ? 1 : 0.4,
          }}
        >
          <Text tone="accent">{zh ? '应用预览' : 'Apply preview'}</Text>
        </Pressable>
      </View>
      {notice ? <Text tone="muted">{notice}</Text> : null}
      <TextInput
        accessibilityLabel={zh ? '工作空间 JSON' : 'Workspace JSON'}
        multiline
        value={value}
        onChangeText={text => {
          setValue(text)
          setPreview(null)
        }}
        autoCapitalize="none"
        autoCorrect={false}
        style={{
          minHeight: 220,
          padding: space.md,
          borderRadius: 12,
          backgroundColor: theme.raised,
          color: theme.fg,
          fontFamily: 'monospace',
          fontSize: 12,
          textAlignVertical: 'top',
        }}
      />
    </Screen>
  )
}

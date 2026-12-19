import { useCallback, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { useExtensions } from '../extensions/context'
import { useOptionalInterface } from '../extensions/InterfaceHost'
import { NodeView } from '../extensions/renderer'
import { localized, type Action } from '../extensions/schema'
import { Text } from '../components/Text'
import { t } from '../i18n'
import type { RootStackParamList } from '../navigation'
import { space } from '../theme'

type Props = NativeStackScreenProps<RootStackParamList, 'ExtPage'>

/** A package page, opened from a tab or from another package page. */
export function PackagePageScreen({ route }: Props) {
  return <PackagePage folder={route.params.folder} owner={route.params.owner} page={route.params.page} />
}

export function PackagePage({ owner, page, folder, initialMode }: { owner: string; page: string; folder?: string; initialMode?: 'recommended' | 'continue' }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const insets = useSafeAreaInsets()
  const [search, setSearch] = useState('')
  const { nav: hostNav, docs } = useExtensions()
  const iface = useOptionalInterface()
  const { theme, prefs } = useApp()
  const locale = prefs.language

  const bundled = iface?.view.owners[owner]
  const official = !!bundled && !docs.some(doc => doc.id === owner)
  const installed = docs.find(doc => doc.id === owner) ?? bundled
  const nav = official ? iface!.view.nav : hostNav
  const document = installed?.document
  const declared = document?.pages?.[page]
  const canRead = installed?.capabilities?.includes('media.read') === true
  // A page need not name itself: a package that only declares tabs still has a
  // label for the page it opens, and "shelves" is not what the author wrote.
  const tabLabel = document?.tabs?.find(tab => tab.page === page)?.label
  const title = declared?.title
    ? localized(declared.title, locale)
    : tabLabel
      ? localized(tabLabel, locale)
      : undefined

  const onAction = useCallback(
    (action: Action) => {
      switch (action.type) {
        case 'navigate': {
          const target = action.page
          if (!target) return
          if (document?.pages?.[target]) {
            navigation.push('ExtPage', { owner, page: target })
            return
          }
          const elsewhere = nav.pages[target]
          if (elsewhere) {
            navigation.navigate('ExtPage', { owner: elsewhere.owner, page: target })
            return
          }
          // A package may point at a host page it does not own.
          if (target === 'library') navigation.navigate('Main')
          return
        }
        case 'open':
          if (action.target === 'folder' && canRead && typeof action.value === 'string') {
            navigation.push('ExtPage', { owner, page, folder: action.value })
            return
          }
          if (action.target === 'history' && installed?.capabilities?.includes('history.read')) {
            navigation.navigate('History')
            return
          }
          if (!canRead) return
          // Cards hand over the item they drew; open that work or that file
          // rather than dropping the person on the feed.
          if (action.target === 'series' && installed?.capabilities?.includes('series.read') && typeof action.value === 'string') {
            navigation.navigate('Show', { id: action.value })
            return
          }
          if (action.target === 'media' && typeof action.value === 'number') {
            navigation.navigate('Watch', { id: action.value })
            return
          }
          Alert.alert(t('extensions.emptyBody'))
          return
        case 'back':
        case 'close':
          if (navigation.canGoBack()) navigation.goBack()
          else navigation.navigate('Main')
          return
        case 'settings':
          navigation.navigate('SettingsAbout')
          return
        default:
          return
      }
    },
    [canRead, document?.pages, installed, nav.pages, navigation, owner, page],
  )

  if (!declared || (declared.node.type === 'immersiveStage' && !installed?.capabilities?.includes('discovery.read'))) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.bg, paddingTop: insets.top + 20 }]}>
          <Text variant="title">{t('extensions.title')}</Text>
        <Text variant="small" tone="muted" style={styles.emptyBody}>
            {locale === 'zh' ? '此体验不可用，请在扩展中心检查安装与授权。' : 'Check the installation and permissions for this experience.'}
        </Text>
          <Pressable accessibilityRole="button" onPress={() => navigation.navigate('Extensions')} style={{ minHeight: 48, justifyContent: 'center' }}>
            <Text tone="accent">{t('extensions.title')}</Text>
          </Pressable>
      </View>
    )
  }

  const fullBleed = declared.node.type === 'immersiveStage' || declared.node.type === 'playerSurface'

  if (fullBleed) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg }}>
        <NodeView node={declared.node} nav={nav} initialMode={initialMode} owner={owner} onAction={onAction} />
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <View
        style={{
          flex: 1,
          paddingTop: insets.top + 8,
          paddingBottom: insets.bottom + 80,
          paddingHorizontal: space.lg,
        }}
      >
        {/*
         * A page opened from "Me" is a stack screen with no tab bar, so it has
         * to carry its own way back. Without this it is a black screen you can
         * only leave with the system gesture.
         */}
        <View style={[styles.chrome, { paddingBottom: space.sm }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            onPress={() => {
              if (navigation.canGoBack()) navigation.goBack()
              else navigation.navigate('Main')
            }}
            style={styles.back}
          >
            <ChevronLeft color={theme.fg} size={24} />
          </Pressable>
          <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
            {folder === undefined ? title ?? page : folder || t('library.rootFolder')}
          </Text>
        </View>
        {declared.node.type === 'historyList' || declared.node.type === 'scroll' ? (
          <NodeView node={declared.node} nav={nav} initialMode={initialMode} owner={owner} onAction={onAction} />
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
            <NodeView node={folder === undefined ? declared.node : {
              type: 'column', children: [{ type: 'search' }, { type: 'grid', bind: 'library.media', props: { folder } }],
            }} nav={nav} owner={owner} search={search} setSearch={setSearch} onAction={onAction} />
          </ScrollView>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  emptyBody: { textAlign: 'center', maxWidth: 280 },
  chrome: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
  },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
})

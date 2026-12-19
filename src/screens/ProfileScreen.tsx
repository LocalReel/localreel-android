import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  Bookmark,
  ChevronRight,
  Clock,
  Heart,
  Languages,
  Layers,
  LogOut,
  Monitor,
  Palette,
  Play,
  Puzzle,
  Server,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
} from 'lucide-react-native'

import { fetchDiscovery } from '../api'
import { useApp } from '../AppContext'
import { InterfaceLink } from '../extensions/InterfaceHost'
import { Text } from '../components/Text'
import { useExtensions } from '../extensions/context'
import { safeBootExplanation } from '../extensions/safeBoot'
import { localized } from '../extensions/schema'
import { t } from '../i18n'
import { radius, space } from '../theme'
import type { RootStackParamList } from '../navigation'

type Nav = NativeStackNavigationProp<RootStackParamList>

const END_OPTIONS = ['nextEpisode', 'nextWork', 'loop', 'pause'] as const

/**
 * "Me": the account, the personal entries the installed packages contribute, and
 * this device's own settings.
 *
 * Everything here is a row, not a card: the screen is a map of where things are,
 * and the console's own settings pages stay one tap away.
 */
export function ProfileScreen() {
  const { connection, theme, prefs } = useApp()
  const navigation = useNavigation<Nav>()
  const insets = useSafeAreaInsets()
  const {
    nav,
    account,
    setPreference,
    catalog,
    remove,
    safeBoot,
    safeBootReason,
    setSafeBoot,
  } = useExtensions()
  const [openDevice, setOpenDevice] = useState<string | null>(null)

  if (!connection) return null

  const serverName = connection.serverName ?? hostOf(connection.baseUrl)
  const initial = (connection.user.username || 'L').slice(0, 1).toUpperCase()
  const locale = prefs.language
  const startup = account.startup ?? 'library'
  const startupChoices = ['library', 'last', ...(nav.tabs.some(tab => nav.pages[tab.page]?.page.node.type === 'immersiveStage') ? ['continue'] : [])].map(value => ({ value, label: startupLabel(value, locale) }))
  for (const tab of nav.tabs) {
    if (!startupChoices.some(item => item.value === tab.key) && nav.pages[tab.page]) startupChoices.push({ value: tab.key, label: localized(tab.label, locale) ?? tab.key })
  }
  const endPolicy = account.endPolicy ?? nav.endPolicy?.default ?? 'nextEpisode'

  const toggleSafeBoot = () => {
    const zh = locale === 'zh'
    if (safeBoot && account.safeBoot) {
      void setSafeBoot(false)
      return
    }
    if (safeBoot) {
      Alert.alert(
        zh ? '安全启动已自动开启' : 'Safe boot is on automatically',
        zh
          ? '选中的主体验当前不可用。可以到扩展中心移除或重新安装它；已安装的扩展、权限和数据都会保留。'
          : 'The selected main experience is unavailable. Remove or reinstall it in Extensions; installed packages, permissions and data are kept.',
        [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('extensions.title'), onPress: () => navigation.navigate('Extensions') },
        ],
      )
      return
    }
    Alert.alert(
      zh ? '开启安全启动？' : 'Turn on safe boot?',
      zh
        ? '可选体验会暂停，应用显示默认界面。已安装的扩展、权限、缓存和数据都会保留，关闭安全启动即可恢复。'
        : 'Optional experiences are paused and the default interface is shown. Installed packages, permissions, cached documents and data are kept, and turning safe boot off restores them.',
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: zh ? '开启' : 'Turn on', onPress: () => void setSafeBoot(true) },
      ],
      { cancelable: true },
    )
  }

  /**
   * A personal entry does whatever its action says.
   *
   * Every row used to open the history screen, which was wrong the moment a
   * package contributed "my likes" or "shuffle": the label promised one thing
   * and the tap did another.
   */
  const openEntry = (entry: (typeof nav.profile)[number]) => {
    const action = entry.action
    if (!action) return
    switch (action.type) {
      case 'navigate': {
        const page = action.page
        if (!page) return
        const owned = nav.pages[page]
        if (owned) {
          navigation.navigate('ExtPage', { owner: owned.owner, page })
          return
        }
        navigation.navigate('Main')
        return
      }
      case 'open':
        if (action.target === 'history') {
          navigation.navigate('History')
          return
        }
        navigation.navigate('Main')
        return
      case 'play':
        if (action.target !== 'random' || !account.installed[entry.owner]?.capabilities?.includes('discovery.read')) return
        void fetchDiscovery(connection, {
          seed: Math.floor(Math.random() * 2 ** 31), limit: 1, shuffle: true,
          grouped: Object.values(account.installed).some(item => item.capabilities?.includes('series.read') && item.document.endPolicy),
        }).then(page => {
          if (!navigation.isFocused()) return
          if (page.items[0]) navigation.navigate('Watch', { id: page.items[0].media_id })
          else Alert.alert(t('library.empty'))
        }).catch(() => { if (navigation.isFocused()) Alert.alert(t('library.loadError')) })
        return
      default:
        return
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.bg }}
      contentContainerStyle={{
        paddingTop: insets.top + 10,
        paddingHorizontal: space.xl,
        paddingBottom: insets.bottom + 96,
        gap: space.lg,
      }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.titleRow}>
        <Text variant="heading" style={{ flex: 1 }}>
          {t('nav.profile')}
        </Text>
        <Monitor color={theme.fg} size={22} />
      </View>

      <View style={styles.account}>
        <View style={[styles.avatar, { backgroundColor: theme.accentSoft }]}>
          <Text variant="title" style={{ color: theme.accent }}>
            {initial}
          </Text>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title">{connection.user.username}</Text>
          <Text variant="caption" tone="muted">
            {t('profile.connected', { server: serverName })}
          </Text>
        </View>
      </View>

      {nav.profile.length > 0 ? (
        <Group>
          {nav.profile.map(entry => (
            <Row
              key={entry.key}
              icon={<PersonalIcon name={entry.icon} />}
              label={localized(entry.label, locale) ?? entry.key}
              detail={entry.detail ? localized(entry.detail, locale) : undefined}
              onPress={() => openEntry(entry)}
            />
          ))}
        </Group>
      ) : null}

      <InterfaceLink />
      <SectionTitle title={t('profile.device')} />
      <Group>
        <Row
          icon={<Puzzle color={theme.accent} size={19} />}
          label={t('extensions.title')}
          detail={t('extensions.count', {
            installed: Object.keys(account.installed).length,
            total: catalog?.entries.length ?? 0,
          })}
          onPress={() => navigation.navigate('Extensions')}
        />
        <Row
          icon={
            safeBoot ? (
              <ShieldCheck color={theme.accent} size={19} />
            ) : (
              <ShieldOff color={theme.muted} size={19} />
            )
          }
          label={locale === 'zh' ? '安全启动' : 'Safe boot'}
          detail={
            safeBoot
              ? account.safeBoot
                ? locale === 'zh'
                  ? '已开启'
                  : 'On'
                : locale === 'zh'
                  ? '自动'
                  : 'Auto'
              : locale === 'zh'
                ? '关闭'
                : 'Off'
          }
          onPress={toggleSafeBoot}
        />
        <Row
          icon={<Play color={theme.accent} size={19} />}
          label={t('profile.startup')}
          detail={startupChoices.find(item => item.value === startup)?.label ?? startupLabel(startup, locale)}
          onPress={() => setOpenDevice(openDevice === 'startup' ? null : 'startup')}
        />
        {openDevice === 'startup' ? (
          <Choices
            options={startupChoices}
            selected={startup}
            onSelect={value => {
              setOpenDevice(null)
              void setPreference({ startup: value })
            }}
          />
        ) : null}
        <Row
          icon={<Clock color={theme.accent} size={19} />}
          label={t('profile.endPolicy')}
          detail={endLabel(endPolicy, locale)}
          onPress={() => setOpenDevice(openDevice === 'end' ? null : 'end')}
        />
        {openDevice === 'end' ? (
          <Choices
            options={END_OPTIONS.filter(value => value !== 'nextEpisode' || !!nav.endPolicy).map(value => ({ value, label: endLabel(value, locale) }))}
            selected={endPolicy}
            onSelect={value => {
              setOpenDevice(null)
              void setPreference({ endPolicy: value })
            }}
          />
        ) : null}
        <Row
          icon={<Server color={theme.accent} size={19} />}
          label={t('extensions.server')}
          detail={serverName}
          onPress={() => navigation.navigate('SettingsServer')}
        />
      </Group>

      <SectionTitle title={t('nav.settings')} />
      <Group>
        <Row
          icon={<Languages color={theme.fg} size={19} />}
          label={t('settings.language')}
          detail={prefs.language === 'system' ? t('settings.languageSystem') : prefs.language === 'zh' ? '中文' : 'English'}
          onPress={() => navigation.navigate('SettingsAppearance')}
        />
        <Row
          icon={<Palette color={theme.fg} size={19} />}
          label={t('settings.appearance')}
          onPress={() => navigation.navigate('SettingsAppearance')}
        />
        <Row
          icon={<SlidersHorizontal color={theme.fg} size={19} />}
          label={t('settings.playback')}
          onPress={() => navigation.navigate('SettingsPlayback')}
        />
        <Row
          icon={<Layers color={theme.fg} size={19} />}
          label={locale === 'zh' ? '\u5de5\u4f5c\u7a7a\u95f4' : 'Workspace'}
          onPress={() => navigation.navigate('SettingsWorkspace')}
        />
        <Row icon={<Puzzle color={theme.fg} size={19} />} label={t('settings.about')} onPress={() => navigation.navigate('SettingsAbout')} />
      </Group>

      {safeBoot ? (
        <View style={[styles.safeBoot, { backgroundColor: theme.raised, borderColor: theme.line }]}>
          <Text variant="small">
            {locale === 'zh'
              ? '安全启动已开启。可选体验已暂停，扩展中心与恢复入口仍可使用。'
              : 'Safe boot is on. Optional experiences are paused; the extension centre and recovery entry stay available.'}
          </Text>
          <Text variant="caption" tone="muted">
            {safeBootExplanation(safeBootReason, locale === 'zh')}
          </Text>
        </View>
      ) : null}

      {Object.keys(account.installed).length > 0 ? (
        <Pressable
          accessibilityRole="button"
          // This wipes every installed package and there is no undo short of
          // reinstalling them one by one, so it asks first — the same way the
          // Advanced page guards disconnecting.
          onPress={() => {
            Alert.alert(t('extensions.restorePure'), t('extensions.restoreBody'), [
              { text: t('common.cancel'), style: 'cancel' },
              {
                text: t('extensions.remove'),
                style: 'destructive',
                onPress: () => {
                  for (const id of Object.keys(account.installed)) void remove(id)
                },
              },
            ])
          }}
          style={[styles.reset, { borderColor: theme.line }]}
        >
          <Text variant="caption" tone="muted">
            {t('extensions.restorePure')}
          </Text>
        </Pressable>
      ) : null}
    </ScrollView>
  )
}

function Group({ children }: { children: React.ReactNode }) {
  const { theme } = useApp()
  return (
    <View style={{ gap: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: theme.line }}>
      {children}
    </View>
  )
}

function SectionTitle({ title }: { title: string }) {
  return (
    <Text variant="title" style={{ marginTop: space.sm }}>
      {title}
    </Text>
  )
}

function Row({
  icon,
  label,
  detail,
  onPress,
}: {
  icon: React.ReactNode
  label: string
  detail?: string
  onPress: () => void
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        minHeight: 56,
        paddingHorizontal: space.lg,
        backgroundColor: theme.raised,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {icon}
      <Text variant="body" style={{ flex: 1 }}>
        {label}
      </Text>
      {detail ? (
        <Text variant="caption" tone="faint" numberOfLines={1} style={{ maxWidth: 140 }}>
          {detail}
        </Text>
      ) : null}
      <ChevronRight color={theme.faint} size={16} />
    </Pressable>
  )
}

function Choices({
  options,
  selected,
  onSelect,
}: {
  options: Array<{ value: string; label: string }>
  selected: string
  onSelect: (value: string) => void
}) {
  const { theme } = useApp()
  return (
    <View style={{ backgroundColor: theme.sunken, paddingVertical: 4 }}>
      {options.map(option => (
        <Pressable
          key={option.value}
          accessibilityRole="button"
          accessibilityState={{ selected: option.value === selected }}
          onPress={() => onSelect(option.value)}
          style={styles.choice}
        >
          <Text
            variant="small"
            style={{ color: option.value === selected ? theme.accent : theme.muted, flex: 1 }}
          >
            {option.label}
          </Text>
          {option.value === selected ? <Text style={{ color: theme.accent }}>✓</Text> : null}
        </Pressable>
      ))}
    </View>
  )
}

function PersonalIcon({ name }: { name?: string }) {
  const { theme } = useApp()
  switch (name) {
    case 'history':
      return <Clock color={theme.fg} size={19} />
    case 'bookmark':
      return <Bookmark color={theme.fg} size={19} />
    case 'heart':
      return <Heart color={theme.fg} size={19} />
    case 'log-out':
      return <LogOut color={theme.fg} size={19} />
    default:
      return <Clock color={theme.fg} size={19} />
  }
}

function startupLabel(value: string, locale: string): string {
  switch (value) {
    case 'discover':
      return localized({ en: 'Discover', zh: '发现' }, locale) ?? 'Discover'
    case 'continue':
      return localized({ en: 'Continue watching', zh: '继续观看' }, locale) ?? 'Continue'
    case 'last':
      return localized({ en: 'Last screen', zh: '上次页面' }, locale) ?? 'Last'
    case 'library':
    default:
      return t('nav.library')
  }
}

function endLabel(value: string, locale: string): string {
  switch (value) {
    case 'nextWork':
      return t('episodes.nextWork')
    case 'loop':
      return t('episodes.loop')
    case 'pause':
      return t('episodes.pause')
    case 'nextEpisode':
    default:
      return t('episodes.nextEpisode')
  }
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname
  } catch {
    return baseUrl
  }
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  account: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm },
  avatar: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  choice: {
    minHeight: 44,
    paddingHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  reset: {
    marginTop: space.lg,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  safeBoot: {
    marginTop: space.lg,
    gap: 4,
    padding: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
  },
})

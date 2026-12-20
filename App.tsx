import { useState, useEffect } from 'react'
import { Alert } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { media } from './vendor/design/native/tokens.ts'
import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import {
  Clapperboard,
  Compass,
  Library,
  Puzzle,
  Settings,
  User,
} from 'lucide-react-native'

import { FlowBrowse, FlowDetail } from './src/extensions/FlowScreens'
import { AppProvider, useApp } from './src/AppContext'
import { InterfaceHost, InterfaceLink, useInterface } from './src/extensions/InterfaceHost'
import { ExtensionsProvider, useExtensions } from './src/extensions/context'
import { ensureCenterTab, ensureCoreTabs, HOST_TABS, type NavTab } from './src/extensions/navigation'
import { resolveLaunch } from './src/launch'
import { PageView } from './src/extensions/renderer'
import { Text } from './src/components/Text'
import { PackagePage, PackagePageScreen } from './src/screens/PackagePage'
import { t } from './src/i18n.ts'
import { ConnectScreen } from './src/screens/ConnectScreen'
import { ExtensionCenterScreen } from './src/screens/ExtensionCenterScreen'
import { HistoryScreen } from './src/screens/HistoryScreen'
import { LibraryScreen } from './src/screens/LibraryScreen'
import { ProfileScreen } from './src/screens/ProfileScreen'
import { SettingsScreen } from './src/screens/SettingsScreen'
import { AboutSettings } from './src/screens/settings/AboutSettings'
import { AdvancedSettings } from './src/screens/settings/AdvancedSettings'
import { WorkspaceSettings } from './src/screens/settings/WorkspaceSettings'
import { AppearanceSettings } from './src/screens/settings/AppearanceSettings'
import { PlaybackSettings } from './src/screens/settings/PlaybackSettings'
import { ServerSettings } from './src/screens/settings/ServerSettings'
import { ShowScreen } from './src/screens/ShowScreen'
import { WatchScreen } from './src/screens/WatchScreen'
import type { RootStackParamList, TabParamList } from './src/navigation'
import { type } from './src/theme'

const Stack = createNativeStackNavigator<RootStackParamList>()
const Tab = createBottomTabNavigator<TabParamList>()

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <ExtensionsProvider>
          <InterfaceHost>
            <Root />
          </InterfaceHost>
        </ExtensionsProvider>
      </AppProvider>
    </SafeAreaProvider>
  )
}

function ExtensionRoute() {
  const { view } = useInterface()
  return view.hasCenter ? <ExtensionCenterScreen /> : (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <InterfaceLink />
    </View>
  )
}

function Root() {
  const { booting, connection, theme } = useApp()

  const { ready, catalog, safeBoot } = useExtensions()
  const { view } = useInterface()
  const flow = safeBoot ? null : view.flow
  if (booting || (connection && !ready)) {
    return (
      <>
        <StatusBar style={theme.isDark ? 'light' : 'dark'} />
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.bg,
          }}
        >
          <ActivityIndicator color={theme.accent} />
        </View>
      </>
    )
  }

  if (!connection) {
    return <ConnectScreen />
  }

  const base = theme.isDark ? DarkTheme : DefaultTheme
  const navigationTheme = {
    ...base,
    dark: theme.isDark,
    colors: {
      ...base.colors,
      primary: theme.accent,
      background: theme.bg,
      card: theme.raised,
      text: theme.fg,
      border: theme.line,
      notification: theme.accent,
    },
  }

  return (
    <>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <NavigationContainer key={`${catalog?.server_id ?? connection.baseUrl}|${connection.user.id}|${flow?.id ?? 'default'}`} theme={navigationTheme}>
        <Stack.Navigator
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.bg },
            animation: 'fade',
          }}
        >
          <Stack.Screen name="Main" component={flow ? FlowBrowse : MainTabs} />
          <Stack.Screen
            name="SettingsPlayback"
            component={PlaybackSettings}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen
            name="SettingsAppearance"
            component={AppearanceSettings}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen
            name="SettingsServer"
            component={ServerSettings}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen
            name="SettingsAbout"
            component={AboutSettings}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen
            name="SettingsAdvanced"
            component={AdvancedSettings}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen
            name="SettingsWorkspace"
            component={WorkspaceSettings}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen
            name="Extensions"
            component={ExtensionRoute}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen
            name="History"
            component={HistoryRoute}
            options={{ animation: 'slide_from_right' }}
          />
          <Stack.Screen name="ExtPage" component={PackagePageScreen} options={{ animation: 'fade' }} />
          {(!flow || flow.detail) && <Stack.Screen name="Show" component={flow ? FlowDetail : ShowScreen} />}
          {(!flow || flow.watch) && <Stack.Screen
            name="Watch"
            component={WatchScreen}
            options={{ presentation: 'card', animation: 'fade', gestureEnabled: false }}
          />}
        </Stack.Navigator>
      </NavigationContainer>
    </>
  )
}

/**
 * History stays a host route, but safe boot pauses optional experiences — and
 * their history is one of them. The guard means a deep link cannot open the
 * history surface while safe boot is on; installs, grants and data are kept.
 */
function HistoryRoute() {
  const { safeBoot } = useExtensions()
  if (!safeBoot) return <HistoryScreen />
  return <SafeBootHistoryNotice />
}

function SafeBootHistoryNotice() {
  const { theme, prefs } = useApp()
  const zh = prefs.language === 'zh'
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 32,
        gap: 8,
        backgroundColor: theme.bg,
      }}
    >
      <Text variant="title">{zh ? '安全启动已开启' : 'Safe boot is on'}</Text>
      <Text variant="small" tone="muted" style={{ textAlign: 'center' }}>
        {zh
          ? '可选体验已暂停，历史记录暂不可用。已安装的扩展、权限和数据仍然保留。'
          : 'Optional experiences are paused, so history is unavailable. Installed packages, permissions and your data are kept.'}
      </Text>
    </View>
  )
}

/**
 * The stage palette has no muted white; 62% white reads as secondary against
 * #050506 without vanishing into it.
 */
const ON_STAGE_MUTED = 'rgba(255, 255, 255, 0.62)'

/**
 * The tab bar the installed packages ask for.
 *
 * With nothing installed it is the pure client: library, extensions, settings.
 * A package that declares `navigation.tabs` owns the bar; the host keeps the
 * recovery entry in "Me" so a broken install can always be removed.
 */
function MainTabs() {
  const { view } = useInterface()
  const { theme, prefs } = useApp()
  const { nav, account, notice, dismissNotice, setPreference, safeBoot } = useExtensions()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  useEffect(() => {
    if (!notice || !navigation.isFocused()) return
    const zh = prefs.language === 'zh'
    Alert.alert(t('extensions.title'), zh ? `服务器有 ${notice.added.length} 个可选扩展或更新。` : `${notice.added.length} optional extensions or updates available.`, [
      { text: zh ? '稍后' : 'Later', style: 'cancel', onPress: dismissNotice },
      { text: zh ? '查看' : 'Review', onPress: () => { dismissNotice(); navigation.navigate('Extensions') } },
    ])
  }, [notice, navigation, dismissNotice, prefs.language])

  const defaultTabs: NavTab[] = (safeBoot ? HOST_TABS : view.tabs).map(tab =>
    // With a package contributing personal entries (history, likes), the
    // third tab has to be "Me": otherwise those entries exist and there is
    // no way to open them. With nothing installed it stays the pure
    // Settings tab, as the design shows. Safe boot keeps "Me" so its own
    // safe-boot row (and the extension/recovery rows) stay reachable.
    tab.page === 'settings' && nav.profile.length > 0
      ? { ...tab, label: { en: 'Me', zh: '我的' }, icon: 'user', page: 'profile' }
      : tab,
  )
  // Safe boot skips every optional experience: the host's own tabs are used
  // even if the composed navigation still had something to offer.
  const composed: NavTab[] = safeBoot
    ? defaultTabs
    : nav.tabs.length > 0
      ? ensureCoreTabs(nav.tabs)
      : defaultTabs
  const tabs = view.hasCenter
    ? ensureCenterTab(composed, true)
    : composed.filter(tab => tab.page !== 'extensions')
  const pure = !safeBoot && nav.tabs.length === 0 && tabs.some(tab => tab.page === 'settings')

  /*
   * "Start page" is a promise, not a label: the tab named there is the one the
   * app opens on. It was only ever read back for display, so every launch landed
   * on whichever tab happened to be first. A choice that no longer exists (the
   * package was removed, or the key is not a tab) falls back to the library,
   * which is what the contract asks for.
   */
  const [launch] = useState(() => resolveLaunch(tabs, nav, account.startup, account.lastTab, view.startup))
  // A safe-boot toggle can remove the tab the bar was launched on. Keep the
  // navigator on a tab that exists, and do not report a start page as "missing"
  // when safe boot itself replaced the bar.
  const initialTab = tabs.some(tab => tab.key === launch.tab) ? launch.tab : tabs[0]?.key ?? 'library'
  useEffect(() => {
    if (launch.missing && !safeBoot) Alert.alert(t('extensions.title'), prefs.language === 'zh' ? '原启动页已不可用，已打开媒体库。' : 'The start page is unavailable. Opened the library.')
  }, [launch, safeBoot, prefs.language])
  return (
    <Tab.Navigator
      initialRouteName={initialTab}
      screenListeners={({ route }) => ({ focus: () => {
        if (route.name !== account.lastTab && tabs.some(tab => tab.key === route.name && !['settings', 'profile', 'extensions'].includes(tab.page))) {
          void setPreference({ lastTab: route.name }).catch(() => {})
        }
      } })}
      screenOptions={({ route }) => {
        const onStage = nav.pages[tabs.find(tab => tab.key === route.name)?.page ?? '']?.page.node.type === 'immersiveStage'
        return {
          headerShown: false,
          tabBarActiveTintColor: onStage ? media.pure : theme.accent,
          tabBarInactiveTintColor: onStage ? ON_STAGE_MUTED : theme.faint,
          tabBarStyle: {
            backgroundColor: onStage ? theme.stage : theme.raised,
            borderTopColor: onStage ? theme.stage : theme.line,
            paddingTop: 4,
          },
          tabBarLabelStyle: {
            fontSize: type.micro,
            fontWeight: '700',
            letterSpacing: 0.2,
          },
          tabBarHideOnKeyboard: true,
          tabBarIcon: ({ color, size }) => tabIcon(route.name, color, size, pure),
        }
      }}
    >
      {tabs.map(tab => (
        <Tab.Screen
          key={tab.key}
          name={tab.key}
          options={{ title: tabLabel(tab, prefs.language) }}
        >
          {() => <TabContent tab={tab} initialMode={tab.key === initialTab ? launch.mode : 'recommended'} />}
        </Tab.Screen>
      ))}
    </Tab.Navigator>
  )
}

function tabIcon(name: string, color: string, size: number, pure: boolean) {
  const height = size - 1
  switch (name) {
    case 'library':
      return <Library color={color} size={height} />
    case 'extensions':
      return <Puzzle color={color} size={height} />
    case 'discover':
      return <Compass color={color} size={height} />
    case 'settings':
      return <Settings color={color} size={height} />
    case 'profile':
      return pure ? <Settings color={color} size={height} /> : <User color={color} size={height} />
    default:
      return <Clapperboard color={color} size={height} />
  }
}

function TabContent({ tab, initialMode }: { tab: NavTab; initialMode: 'recommended' | 'continue' }) {
  const { nav } = useExtensions()
  // The host's own pages are the only ones identified by name; everything else
  // is whatever page that package declared, drawn by the generic renderer.
  switch (tab.page) {
    case 'library':
      return <LibraryScreen />
    case 'extensions':
      return <ExtensionRoute />
    case 'profile':
      return <ProfileScreen />
    case 'settings':
      return <SettingsScreen />
    default:
      return (
        <PageView>
          <PackagePage owner={tab.owner} page={tab.page} initialMode={initialMode} />
        </PageView>
      )
  }
}

export function tabLabel(tab: NavTab, language: string): string {
  if (language === 'zh') return tab.label.zh ?? tab.label.en
  return tab.label.en
}

export { t }

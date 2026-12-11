import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { media } from './vendor/design/native/tokens.ts'
import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { Clapperboard, Home, Library, Settings } from 'lucide-react-native'

import { AppProvider, useApp } from './src/AppContext'
import { t } from './src/i18n.ts'
import { ConnectScreen } from './src/screens/ConnectScreen'
import { FlowScreen } from './src/screens/FlowScreen'
import { HomeScreen } from './src/screens/HomeScreen'
import { LibraryScreen } from './src/screens/LibraryScreen'
import { SettingsScreen } from './src/screens/SettingsScreen'
import { AboutSettings } from './src/screens/settings/AboutSettings'
import { AdvancedSettings } from './src/screens/settings/AdvancedSettings'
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
        <Root />
      </AppProvider>
    </SafeAreaProvider>
  )
}

function Root() {
  const { booting, connection, theme } = useApp()

  if (booting) {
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
      <NavigationContainer theme={navigationTheme}>
        <Stack.Navigator
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.bg },
            animation: 'fade',
          }}
        >
          <Stack.Screen name="Main" component={MainTabs} />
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
          <Stack.Screen name="Show" component={ShowScreen} />
          <Stack.Screen
            name="Watch"
            component={WatchScreen}
            options={{ presentation: 'card', animation: 'fade', gestureEnabled: false }}
          />
        </Stack.Navigator>
      </NavigationContainer>
    </>
  )
}

/**
 * The stage palette has no muted white; 62% white reads as secondary against
 * #050506 without vanishing into it.
 */
const ON_STAGE_MUTED = 'rgba(255, 255, 255, 0.62)'

function MainTabs() {
  const { theme } = useApp()
  return (
    <Tab.Navigator
      screenOptions={({ route }) => {
        // The short-video tab is a full-bleed stage: its chrome stays light on
        // dark whatever the app theme is, so this bar must not inherit it.
        const onStage = route.name === 'Flow'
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
        tabBarIcon: ({ color, size }) => {
          if (route.name === 'Home') return <Home color={color} size={size - 1} />
          if (route.name === 'Library') return <Library color={color} size={size - 1} />
          if (route.name === 'Flow') return <Clapperboard color={color} size={size - 1} />
          return <Settings color={color} size={size - 1} />
        },
      }}}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: t('nav.home') }} />
      <Tab.Screen name="Library" component={LibraryScreen} options={{ title: t('nav.library') }} />
      <Tab.Screen name="Flow" component={FlowScreen} options={{ title: t('nav.flow') }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: t('nav.settings') }} />
    </Tab.Navigator>
  )
}

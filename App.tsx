import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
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

function MainTabs() {
  const { theme } = useApp()
  return (
    <Tab.Navigator
      // React Navigation keeps the tab bar it built when the navigator first
      // mounted; changing the theme repaints the screens but left the bar on the
      // old palette. Remounting on a light/dark flip is the smallest change that
      // makes that impossible — it costs a tab reset, which a theme switch is
      // rare enough to afford.
      key={theme.isDark ? 'tabs-dark' : 'tabs-light'}

      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: theme.accent,
        tabBarBackground: () => (
          <View style={{ flex: 1, backgroundColor: theme.raised }} />
        ),
        tabBarInactiveTintColor: theme.faint,
        tabBarStyle: {
          backgroundColor: theme.raised,
          borderTopColor: theme.line,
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
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: t('nav.home') }} />
      <Tab.Screen name="Library" component={LibraryScreen} options={{ title: t('nav.library') }} />
      <Tab.Screen name="Flow" component={FlowScreen} options={{ title: t('nav.flow') }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: t('nav.settings') }} />
    </Tab.Navigator>
  )
}

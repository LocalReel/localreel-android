import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { Platform } from 'react-native'

import { deviceLogin, normalizeBaseUrl, revokeThisDevice, type Connection } from './api'
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
  type Preferences,
} from './preferences'
import { clearConnection, loadConnection, saveConnection } from './storage'
import { themeWithAccent, type Theme } from './theme'

interface AppValue {
  connection: Connection | null
  prefs: Preferences
  theme: Theme
  booting: boolean
  signIn: (baseUrl: string, username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  updatePrefs: (patch: Partial<Preferences>) => void
}

const AppContext = createContext<AppValue | null>(null)

function deviceName(): string {
  return `LocalReel · ${Platform.OS === 'android' ? 'Android' : 'phone'}`
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [connection, setConnection] = useState<Connection | null>(null)
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES)
  const [booting, setBooting] = useState(true)

  useEffect(() => {
    let active = true
    void Promise.all([loadConnection(), loadPreferences()])
      .then(([storedConnection, storedPrefs]) => {
        if (!active) return
        if (storedConnection) setConnection(storedConnection)
        setPrefs(storedPrefs)
      })
      .finally(() => {
        if (active) setBooting(false)
      })
    return () => {
      active = false
    }
  }, [])

  const signIn = useCallback(
    async (baseUrl: string, username: string, password: string) => {
      const normalized = normalizeBaseUrl(baseUrl)
      const result = await deviceLogin(normalized, username.trim(), password, deviceName())
      const next: Connection = {
        baseUrl: normalized,
        token: result.token,
        user: result.user,
      }
      await saveConnection(next)
      setConnection(next)
    },
    [],
  )

  const signOut = useCallback(async () => {
    if (connection) await revokeThisDevice(connection)
    await clearConnection()
    setConnection(null)
  }, [connection])

  const updatePrefs = useCallback((patch: Partial<Preferences>) => {
    setPrefs(current => {
      const next = { ...current, ...patch }
      void savePreferences(next)
      return next
    })
  }, [])

  const theme = useMemo(
    () => themeWithAccent(prefs.theme, prefs.accent),
    [prefs.accent, prefs.theme],
  )

  const value = useMemo(
    () => ({ connection, prefs, theme, booting, signIn, signOut, updatePrefs }),
    [booting, connection, prefs, signIn, signOut, theme, updatePrefs],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppProvider')
  return value
}

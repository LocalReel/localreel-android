import AsyncStorage from '@react-native-async-storage/async-storage'

import type { AccentName, ThemeName } from './theme'

const PREFERENCES_KEY = 'localreel.android.preferences.v1'

export interface Preferences {
  theme: ThemeName
  accent: AccentName
  feedMuted: boolean
  watchMuted: boolean
  autoNext: boolean
  keepAwake: boolean
  compatible: boolean
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'cinema',
  accent: 'tungsten',
  feedMuted: true,
  watchMuted: false,
  autoNext: true,
  keepAwake: true,
  compatible: false,
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

export function normalizePreferences(value: unknown): Preferences {
  const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    theme: stored.theme === 'paper' ? 'paper' : 'cinema',
    accent:
      stored.accent === 'mint' ||
      stored.accent === 'rose' ||
      stored.accent === 'steel'
        ? stored.accent
        : 'tungsten',
    feedMuted: boolOr(stored.feedMuted, DEFAULT_PREFERENCES.feedMuted),
    watchMuted: boolOr(stored.watchMuted, DEFAULT_PREFERENCES.watchMuted),
    autoNext: boolOr(stored.autoNext, DEFAULT_PREFERENCES.autoNext),
    keepAwake: boolOr(stored.keepAwake, DEFAULT_PREFERENCES.keepAwake),
    compatible: boolOr(stored.compatible, DEFAULT_PREFERENCES.compatible),
  }
}

export async function loadPreferences(): Promise<Preferences> {
  try {
    const raw = await AsyncStorage.getItem(PREFERENCES_KEY)
    return raw ? normalizePreferences(JSON.parse(raw)) : { ...DEFAULT_PREFERENCES }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export async function savePreferences(preferences: Preferences): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences))
  } catch {
    // A preference is a nicety; the session keeps working without it.
  }
}

import AsyncStorage from '@react-native-async-storage/async-storage'

import type { AccentName, ThemeName } from './theme'
import type { LanguagePreference } from './i18n'

const PREFERENCES_KEY = 'localreel.android.preferences.v1'

export interface Preferences {
  theme: ThemeName
  accent: AccentName
  /** `system` follows the phone; `en` / `zh` pin one. */
  language: LanguagePreference
  /** Player level, 0–1; mute is a separate switch so it can restore this. */
  watchVolume: number
  feedMuted: boolean
  watchMuted: boolean
  autoNext: boolean
  keepAwake: boolean
  compatible: boolean
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'cinema',
  accent: 'tungsten',
  language: 'system',
  watchVolume: 1,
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
    // The light theme is `daylight` now, the name the web has always used. A
    // stored `paper` is a phone that has not been opened since the rename: it
    // meant the same thing, so it migrates silently rather than resetting to
    // cinema.
    theme: stored.theme === 'daylight' || stored.theme === 'paper' ? 'daylight' : 'cinema',
    accent:
      stored.accent === 'mint' ||
      stored.accent === 'rose' ||
      stored.accent === 'steel'
        ? stored.accent
        : 'tungsten',
    language:
      stored.language === 'en' || stored.language === 'zh' ? stored.language : 'system',
    watchVolume:
      typeof stored.watchVolume === 'number' && Number.isFinite(stored.watchVolume)
        ? Math.min(1, Math.max(0, stored.watchVolume))
        : DEFAULT_PREFERENCES.watchVolume,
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

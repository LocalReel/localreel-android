import type { LanguagePreference, MessageKey } from '../../i18n'
import type { AccentName, ThemeName } from '../../theme'

/**
 * The names the settings pages and the hub's one-line summaries share.
 *
 * Both need to say "Screening room · Tungsten · 中文", and the hub's summary
 * has to follow a change the page made; keeping the mappings in one place is
 * what stops them from disagreeing.
 */
export const THEME_COPY: Record<ThemeName, { title: MessageKey; body: MessageKey }> = {
  cinema: { title: 'settings.cinema', body: 'settings.cinemaBody' },
  daylight: { title: 'settings.daylight', body: 'settings.daylightBody' },
}

export const LANGUAGES: Array<{ value: LanguagePreference; label: MessageKey }> = [
  { value: 'system', label: 'settings.languageSystem' },
  { value: 'zh', label: 'settings.languageChinese' },
  { value: 'en', label: 'settings.languageEnglish' },
]

export const ACCENT_COPY: Record<AccentName, MessageKey> = {
  tungsten: 'accent.tungsten',
  mint: 'accent.mint',
  rose: 'accent.rose',
  steel: 'accent.steel',
}

export function languageLabel(preference: LanguagePreference): MessageKey {
  return LANGUAGES.find(option => option.value === preference)?.label ?? 'settings.languageSystem'
}

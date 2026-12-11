import { Pressable, StyleSheet, View } from 'react-native'
import { Check } from 'lucide-react-native'

import { useApp } from '../../AppContext'
import { SettingsCard } from '../../components/ToggleRow'
import { Text } from '../../components/Text'
import { t } from '../../i18n'
import {
  ACCENT_NAMES,
  THEME_NAMES,
  THEMES,
  radius,
  space,
  themeWithAccent,
} from '../../theme'
import { ACCENT_COPY, LANGUAGES, THEME_COPY } from './copy'
import { SettingsPage } from './SettingsPage'

/**
 * Theme, accent and language — the three choices that repaint the whole app.
 *
 * The theme list comes from the design package rather than a literal here: the
 * last time it was written out by hand it still offered `paper` after the theme
 * had been renamed, and the `as ThemeName[]` cast hid that from the type checker.
 */
export function AppearanceSettings() {
  const { prefs, theme, updatePrefs } = useApp()

  return (
    <SettingsPage
      kicker={t('settings.kicker')}
      title={t('settings.appearance')}
      note={t('settings.appearanceNote')}
    >
      <View style={styles.stack}>
        <View style={styles.section}>
          <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
            {t('settings.language')}
          </Text>
          <SettingsCard>
            <View style={styles.languageRow}>
              {LANGUAGES.map(option => {
                const active = prefs.language === option.value
                return (
                  <Pressable
                    key={option.value}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => updatePrefs({ language: option.value })}
                    style={[
                      styles.languageChip,
                      {
                        backgroundColor: active ? theme.accent : theme.raised,
                        borderColor: active ? theme.accent : theme.line,
                      },
                    ]}
                  >
                    <Text
                      variant="caption"
                      style={{
                        color: active ? theme.accentInk : theme.muted,
                        fontWeight: '600',
                      }}
                    >
                      {t(option.label)}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
            <Text variant="caption" tone="muted" style={styles.languageNote}>
              {t('settings.languageBody')}
            </Text>
          </SettingsCard>
        </View>

        <View style={styles.section}>
          <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
            {t('settings.theme')}
          </Text>
          <View style={styles.themes}>
            {THEME_NAMES.map(name => {
              const palette = THEMES[name]
              const active = prefs.theme === name
              return (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => updatePrefs({ theme: name })}
                  style={[
                    styles.themeCard,
                    {
                      backgroundColor: palette.bg,
                      borderColor: active ? theme.accent : theme.line,
                      borderWidth: active ? 2 : StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  <View style={styles.palette}>
                    <View style={[styles.swatch, { backgroundColor: palette.raised }]} />
                    <View style={[styles.swatch, { backgroundColor: palette.fg }]} />
                    <View style={[styles.swatch, { backgroundColor: palette.accent }]} />
                  </View>
                  <Text variant="small" style={{ color: palette.fg, fontWeight: '700' }}>
                    {t(THEME_COPY[name].title)}
                  </Text>
                  <Text variant="caption" style={{ color: palette.muted }}>
                    {t(THEME_COPY[name].body)}
                  </Text>
                  {active ? (
                    <View style={[styles.check, { backgroundColor: palette.accent }]}>
                      <Check color={palette.accentInk} size={13} />
                    </View>
                  ) : null}
                </Pressable>
              )
            })}
          </View>
        </View>

        <View
          style={[styles.accentRow, { borderColor: theme.line, backgroundColor: theme.raised }]}
        >
          <View style={styles.accentCopy}>
            <Text variant="body" style={styles.strong}>
              {t('settings.accent')}
            </Text>
            <Text variant="caption" tone="muted">
              {t('settings.accentBody', { name: t(ACCENT_COPY[prefs.accent]) })}
            </Text>
          </View>
          <View style={styles.accentSwatches}>
            {ACCENT_NAMES.map(name => {
              const swatchTheme = themeWithAccent(prefs.theme, name)
              const active = prefs.accent === name
              return (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityLabel={t(ACCENT_COPY[name])}
                  accessibilityState={{ selected: active }}
                  onPress={() => updatePrefs({ accent: name })}
                  style={[
                    styles.accentSwatch,
                    { backgroundColor: swatchTheme.accent },
                    active ? { borderColor: theme.fg, borderWidth: 2 } : null,
                  ]}
                />
              )
            })}
          </View>
        </View>
      </View>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.xl },
  section: { gap: space.sm },
  sectionLabel: { marginLeft: 2 },
  strong: { fontWeight: '600' },
  languageRow: { flexDirection: 'row', gap: space.sm, padding: space.lg },
  languageChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
  },
  languageNote: { paddingHorizontal: space.lg, paddingBottom: space.lg, lineHeight: 18 },
  themes: { flexDirection: 'row', gap: space.md },
  themeCard: { flex: 1, gap: space.sm, padding: space.md, borderRadius: radius.md },
  palette: { flexDirection: 'row', gap: 5, marginBottom: 4 },
  swatch: { width: 18, height: 18, borderRadius: 5 },
  check: {
    position: 'absolute',
    top: space.sm,
    right: space.sm,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  accentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  accentCopy: { flex: 1, gap: 2 },
  accentSwatches: { flexDirection: 'row', gap: space.sm },
  accentSwatch: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: 'transparent',
  },
})

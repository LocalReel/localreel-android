import { Alert, Pressable, StyleSheet, View } from 'react-native'
import Constants from 'expo-constants'
import { Check, LogOut, Server, Sparkles } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { Button } from '../components/Button'
import { Screen } from '../components/Screen'
import { Text } from '../components/Text'
import { SettingsCard, ToggleRow } from '../components/ToggleRow'
import { t, type LanguagePreference, type MessageKey } from '../i18n'
import { ACCENT_NAMES, THEME_NAMES, THEMES, radius, space, themeWithAccent, type AccentName, type ThemeName } from '../theme'

const THEME_COPY: Record<ThemeName, { title: MessageKey; body: MessageKey }> = {
  cinema: { title: 'settings.cinema', body: 'settings.cinemaBody' },
  daylight: { title: 'settings.daylight', body: 'settings.daylightBody' },
}

const LANGUAGES: Array<{ value: LanguagePreference; label: MessageKey }> = [
  { value: 'system', label: 'settings.languageSystem' },
  { value: 'zh', label: 'settings.languageChinese' },
  { value: 'en', label: 'settings.languageEnglish' },
]

const ACCENT_COPY: Record<AccentName, MessageKey> = {
  tungsten: 'accent.tungsten',
  mint: 'accent.mint',
  rose: 'accent.rose',
  steel: 'accent.steel',
}

export function SettingsScreen() {
  const { connection, prefs, theme, updatePrefs, signOut } = useApp()

  const confirmSignOut = () => {
    Alert.alert(
      t('settings.disconnectPrompt'),
      t('settings.disconnectBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('settings.disconnect'), style: 'destructive', onPress: () => void signOut() },
      ],
    )
  }

  return (
    <Screen scroll contentStyle={{ gap: space.xxl, paddingBottom: space.xxl }}>
      <View style={styles.head}>
        <Text variant="kicker" tone="accent">
          {t('settings.kicker')}
        </Text>
        <Text variant="display">{t('settings.title')}</Text>
        <Text variant="small" tone="muted" style={styles.note}>
          {t('settings.note')}
        </Text>
      </View>

      <View style={styles.section}>
        <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
          {t('settings.server')}
        </Text>
        <SettingsCard>
          <View style={styles.serverRow}>
            <View style={[styles.serverIcon, { backgroundColor: theme.accentSoft }]}>
              <Server color={theme.accent} size={19} />
            </View>
            <View style={styles.serverCopy}>
              <Text variant="body" style={styles.strong}>
                {connection?.baseUrl ?? t('settings.notConnected')}
              </Text>
              <Text variant="caption" tone="muted">
                {connection?.user.username ?? ''} · {connection?.user.role ?? ''}
              </Text>
            </View>
            <View style={[styles.dot, { backgroundColor: theme.success }]} />
          </View>
        </SettingsCard>
      </View>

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
          {t('settings.appearance')}
        </Text>
        <View style={styles.themes}>
          {/* The list comes from the design package, not from a literal here:
              the last time it was written out by hand it still offered `paper`
              after the theme had been renamed, and the `as ThemeName[]` cast
              hid that from the type checker. */}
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

        <View style={[styles.accentRow, { borderColor: theme.line, backgroundColor: theme.raised }]}>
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

      <View style={styles.section}>
        <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
          {t('settings.playback')}
        </Text>
        <SettingsCard>
          <ToggleRow
            label={t('settings.muteFlow')}
            body={t('settings.muteFlowBody')}
            value={prefs.feedMuted}
            onValueChange={value => updatePrefs({ feedMuted: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label={t('settings.openMuted')}
            body={t('settings.openMutedBody')}
            value={prefs.watchMuted}
            onValueChange={value => updatePrefs({ watchMuted: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label={t('settings.autoNext')}
            body={t('settings.autoNextBody')}
            value={prefs.autoNext}
            onValueChange={value => updatePrefs({ autoNext: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label={t('settings.keepAwake')}
            body={t('settings.keepAwakeBody')}
            value={prefs.keepAwake}
            onValueChange={value => updatePrefs({ keepAwake: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label={t('settings.compatible')}
            body={t('settings.compatibleBody')}
            value={prefs.compatible}
            onValueChange={value => updatePrefs({ compatible: value })}
          />
        </SettingsCard>
      </View>

      <View style={styles.section}>
        <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
          {t('settings.about')}
        </Text>
        <SettingsCard>
          <View style={styles.aboutRow}>
            <Sparkles color={theme.accent} size={17} />
            <Text variant="small" tone="muted" style={styles.aboutText}>
              {t('settings.aboutBody', {
                version: Constants.expoConfig?.version ?? '0.1.0',
              })}
            </Text>
          </View>
        </SettingsCard>
      </View>

      <Button
        title={t('settings.disconnect')}
        variant="secondary"
        icon={<LogOut color={theme.fg} size={16} />}
        onPress={confirmSignOut}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  head: { gap: space.sm, paddingTop: space.sm },
  note: { lineHeight: 21, maxWidth: 360 },
  section: { gap: space.sm },
  sectionLabel: { marginLeft: 2 },
  serverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
  },
  serverIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  serverCopy: { flex: 1, gap: 2 },
  languageRow: { flexDirection: 'row', gap: space.sm, padding: space.lg },
  languageChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
  },
  languageNote: { paddingHorizontal: space.lg, paddingBottom: space.lg, lineHeight: 18 },
  strong: { fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  themes: { flexDirection: 'row', gap: space.md },
  themeCard: {
    flex: 1,
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
  },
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
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space.lg },
  aboutRow: { flexDirection: 'row', gap: space.md, padding: space.lg },
  aboutText: { flex: 1, lineHeight: 19 },
})

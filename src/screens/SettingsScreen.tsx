import { Alert, Pressable, StyleSheet, View } from 'react-native'
import { Check, LogOut, Server, Sparkles } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { Button } from '../components/Button'
import { Screen } from '../components/Screen'
import { Text } from '../components/Text'
import { SettingsCard, ToggleRow } from '../components/ToggleRow'
import { ACCENT_NAMES, THEMES, radius, space, themeWithAccent, type AccentName, type ThemeName } from '../theme'

const THEME_COPY: Record<ThemeName, { title: string; body: string }> = {
  cinema: { title: 'Screening room', body: 'Dark, warm, made for the couch.' },
  paper: { title: 'Paper', body: 'Light and tactile, with a quieter palette.' },
}

const ACCENT_COPY: Record<AccentName, string> = {
  tungsten: 'Tungsten',
  mint: 'Mint',
  rose: 'Rose',
  steel: 'Steel',
}

export function SettingsScreen() {
  const { connection, prefs, theme, updatePrefs, signOut } = useApp()

  const confirmSignOut = () => {
    Alert.alert(
      'Disconnect this phone?',
      'The app will forget the server and its device token. The library stays where it is.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Disconnect', style: 'destructive', onPress: () => void signOut() },
      ],
    )
  }

  return (
    <Screen scroll contentStyle={{ gap: space.xxl, paddingBottom: space.xxl }}>
      <View style={styles.head}>
        <Text variant="kicker" tone="accent">
          THIS DEVICE
        </Text>
        <Text variant="display">Settings</Text>
        <Text variant="small" tone="muted" style={styles.note}>
          Playback and appearance live on this phone. Your library and account
          stay on the server.
        </Text>
      </View>

      <View style={styles.section}>
        <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
          SERVER
        </Text>
        <SettingsCard>
          <View style={styles.serverRow}>
            <View style={[styles.serverIcon, { backgroundColor: theme.accentSoft }]}>
              <Server color={theme.accent} size={19} />
            </View>
            <View style={styles.serverCopy}>
              <Text variant="body" style={styles.strong}>
                {connection?.baseUrl ?? 'Not connected'}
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
          APPEARANCE
        </Text>
        <View style={styles.themes}>
          {(['cinema', 'paper'] as ThemeName[]).map(name => {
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
                  {THEME_COPY[name].title}
                </Text>
                <Text variant="caption" style={{ color: palette.muted }}>
                  {THEME_COPY[name].body}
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
              Accent
            </Text>
            <Text variant="caption" tone="muted">
              {ACCENT_COPY[prefs.accent]} draws the eye.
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
                  accessibilityLabel={ACCENT_COPY[name]}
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
          PLAYBACK
        </Text>
        <SettingsCard>
          <ToggleRow
            label="Mute the Flow"
            body="The feed starts quiet; unmute from the feed’s top bar."
            value={prefs.feedMuted}
            onValueChange={value => updatePrefs({ feedMuted: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label="Open the player muted"
            body="The single-file player starts without sound."
            value={prefs.watchMuted}
            onValueChange={value => updatePrefs({ watchMuted: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label="Play the next episode"
            body="When a file ends, move to the next one in the series."
            value={prefs.autoNext}
            onValueChange={value => updatePrefs({ autoNext: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label="Keep the screen on"
            body="Stop the phone dimming while a video is playing."
            value={prefs.keepAwake}
            onValueChange={value => updatePrefs({ keepAwake: value })}
          />
          <View style={[styles.divider, { backgroundColor: theme.line }]} />
          <ToggleRow
            label="Compatible playback"
            body="Ask the server for HLS first. Slower to start, but survives phone browsers and decoders that dislike direct MP4."
            value={prefs.compatible}
            onValueChange={value => updatePrefs({ compatible: value })}
          />
        </SettingsCard>
      </View>

      <View style={styles.section}>
        <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
          ABOUT
        </Text>
        <SettingsCard>
          <View style={styles.aboutRow}>
            <Sparkles color={theme.accent} size={17} />
            <Text variant="small" tone="muted" style={styles.aboutText}>
              LocalReel for Android 0.1.0. The Flow and settings borrow their
              shape from TikLocal’s LumaFold; the library, server and identity
              are LocalReel’s.
            </Text>
          </View>
        </SettingsCard>
      </View>

      <Button
        title="Disconnect this phone"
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

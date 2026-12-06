import { useState } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Wifi } from 'lucide-react-native'

import { ApiError } from '../api'
import { useApp } from '../AppContext'
import { Button } from '../components/Button'
import { Field } from '../components/Field'
import { Text } from '../components/Text'
import { radius, space } from '../theme'

/**
 * The first screen: connect to the server on the LAN.
 *
 * Nothing is stored until the server has accepted the credentials and issued a
 * device token, so a typo or a wrong password leaves no half-configured app on
 * the phone.
 */
export function ConnectScreen() {
  const { signIn, theme } = useApp()
  const insets = useSafeAreaInsets()
  const [baseUrl, setBaseUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setError(null)
    if (!baseUrl.trim() || !username.trim() || !password) {
      setError('Fill in the server address and your account.')
      return
    }
    setBusy(true)
    try {
      await signIn(baseUrl, username, password)
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : 'Could not reach the server.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.root, { backgroundColor: theme.bg }]}
    >
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 26, paddingBottom: insets.bottom + 26 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brand}>
          <View style={[styles.brandBar, { backgroundColor: theme.accent }]} />
          <Text variant="kicker" tone="fg">
            LOCALREEL
          </Text>
        </View>

        <View style={styles.hero}>
          <Text variant="kicker" tone="accent">
            YOUR OWN SCREENING ROOM
          </Text>
          <Text variant="display" style={styles.title}>
            Your library,{'\n'}in your pocket.
          </Text>
          <Text variant="small" tone="muted" style={styles.subtitle}>
            Sign in to LocalReel on the same Wi-Fi. Playback, progress and
            favourites stay on your own machine.
          </Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: theme.raised, borderColor: theme.line },
          ]}
        >
          <Field
            label="Server address"
            value={baseUrl}
            onChangeText={setBaseUrl}
            placeholder="http://192.168.1.20:3001"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="next"
            hint="Shown in LocalReel → Console → Settings."
          />
          <Field
            label="Username"
            value={username}
            onChangeText={setUsername}
            placeholder="owner"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            secureTextEntry
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
          />
          {error ? (
            <View style={[styles.error, { backgroundColor: theme.accentSoft }]}>
              <Text variant="caption" tone="danger">
                {error}
              </Text>
            </View>
          ) : null}
          <Button title="Connect" onPress={() => void submit()} loading={busy} />
        </View>

        <View style={styles.note}>
          <Wifi color={theme.faint} size={15} />
          <Text variant="caption" tone="faint" style={styles.noteText}>
            This app talks only to your LocalReel server. There is no cloud, no
            account with us and nothing to upload.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: space.xl,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandBar: { width: 5, height: 18, borderRadius: 3 },
  hero: { marginTop: 48, marginBottom: 28 },
  title: { marginTop: 10 },
  subtitle: { marginTop: 16, maxWidth: 360, lineHeight: 21 },
  card: {
    gap: space.lg,
    padding: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
  },
  error: { padding: space.md, borderRadius: radius.sm },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    marginTop: space.xl,
  },
  noteText: { flex: 1, lineHeight: 17 },
})

import { useState } from 'react'
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ScanLine, Wifi } from 'lucide-react-native'

import { ApiError } from '../api'
import { useApp } from '../AppContext'
import { InterfaceLink } from '../extensions/InterfaceHost'
import { Button } from '../components/Button'
import { CodeScanner } from '../components/CodeScanner'
import { Field } from '../components/Field'
import { Text } from '../components/Text'
import { t } from '../i18n'
import type { PairingPayload } from '../pairing'
import { radius, space } from '../theme'

/**
 * The first screen: connect to the server on the LAN.
 *
 * Nothing is stored until the server has accepted the credentials and issued a
 * device token, so a typo or a wrong password leaves no half-configured app on
 * the phone.
 */
export function ConnectScreen() {
  const { signIn, signInWithCode, theme } = useApp()
  const insets = useSafeAreaInsets()
  // Two ways in: the password, and the code the console shows. The code exists
  // because typing an address and a password onto a phone is the step people
  // fail at, and a wrong one only produces a network error.
  const [mode, setMode] = useState<'password' | 'code'>('password')
  const [baseUrl, setBaseUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  // A headline in the reader's language, plus the raw failure for the case
  // where it is the only clue: java.net.NoRouteToHostException means nothing
  // to a person, but it is what we have when the phone is on the wrong network.
  const [error, setError] = useState<{ headline: string; detail?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [scannerOpen, setScannerOpen] = useState(false)

  // One place for every refusal, so a wrong password, a dead server and an
  // expired code all read as the same kind of sentence.
  const explain = (cause: unknown) => {
    if (cause instanceof ApiError) {
      setError({
        headline:
          cause.status === 401 || cause.status === 403
            ? t('connect.rejected')
            : t('connect.unreachable'),
        detail: cause.message,
      })
    } else {
      setError({
        headline: t('connect.unreachable'),
        detail: cause instanceof Error ? cause.message : String(cause),
      })
    }
  }

  const pair = async (server: string, code: string) => {
    setError(null)
    setBusy(true)
    try {
      await signInWithCode(server, code)
    } catch (cause) {
      explain(cause)
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    setError(null)
    const missing =
      mode === 'code'
        ? !baseUrl.trim() || !code.trim()
        : !baseUrl.trim() || !username.trim() || !password
    if (missing) {
      setError({ headline: t(mode === 'code' ? 'connect.fillCode' : 'connect.fillAll') })
      return
    }
    if (mode === 'code') {
      await pair(baseUrl, code)
      return
    }
    setBusy(true)
    try {
      await signIn(baseUrl, username, password)
    } catch (cause) {
      explain(cause)
    } finally {
      setBusy(false)
    }
  }

  // A scanned payload names the server and the code, so it is the whole form:
  // filling the fields first and asking for a second tap would be a step for
  // nobody. A code that is not ours never gets here; the sheet says so itself.
  const scanned = (payload: PairingPayload) => {
    setScannerOpen(false)
    setMode('code')
    setBaseUrl(payload.baseUrl)
    setCode(payload.code)
    void pair(payload.baseUrl, payload.code)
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
            {t('connect.kicker')}
          </Text>
          <Text variant="display" style={styles.title}>
            {t('connect.title')}
          </Text>
          <Text variant="small" tone="muted" style={styles.subtitle}>
            {t('connect.body')}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: theme.raised, borderColor: theme.line },
          ]}
        >
          <Field
            label={t('connect.server')}
            value={baseUrl}
            onChangeText={setBaseUrl}
            placeholder="http://192.168.1.20:3001"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="next"
            hint={t('connect.serverHint')}
          />
          {mode === 'password' ? (
            <>
            <Field
              label={t('connect.username')}
              value={username}
              onChangeText={setUsername}
              placeholder="owner"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
            />
            <Field
              label={t('connect.password')}
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
              secureTextEntry
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
            />
            </>
          ) : (
            <>
              <Field
                label={t('connect.code')}
                value={code}
                onChangeText={setCode}
                placeholder="9V3M-LFJD"
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="go"
                hint={t('connect.codeHint')}
                onSubmitEditing={() => void submit()}
              />
              <Pressable
                onPress={() => setScannerOpen(true)}
                accessibilityRole="button"
                style={styles.scanRow}
              >
                <ScanLine color={theme.accent} size={16} />
                <Text variant="caption" tone="accent">
                  {t('connect.scan')}
                </Text>
              </Pressable>
            </>
          )}
          {error ? (
            <View style={[styles.error, { backgroundColor: theme.accentSoft }]}>
              <Text variant="caption" tone="danger">
                {error.headline}
              </Text>
              {error.detail ? (
                <Text variant="caption" tone="danger">
                  {error.detail}
                </Text>
              ) : null}
            </View>
          ) : null}
          <Button
            title={t(mode === 'code' ? 'connect.pairAction' : 'connect.connect')}
            onPress={() => void submit()}
            loading={busy}
          />
          <Pressable
            onPress={() => {
              setMode(mode === 'code' ? 'password' : 'code')
              setError(null)
            }}
            accessibilityRole="switch"
            accessibilityState={{ checked: mode === 'code' }}
          >
            <Text variant="caption" tone="muted">
              {t(mode === 'code' ? 'connect.usePassword' : 'connect.useCode')}
            </Text>
          </Pressable>
        </View>

        <View style={styles.note}>
          <Wifi color={theme.faint} size={15} />
          <Text variant="caption" tone="faint" style={styles.noteText}>
            {t('connect.note')}
          </Text>
        </View>
        <InterfaceLink />
      </ScrollView>

      <CodeScanner
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onPairing={scanned}
      />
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
  scanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    alignSelf: 'flex-start',
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    marginTop: space.xl,
  },
  noteText: { flex: 1, lineHeight: 17 },
})

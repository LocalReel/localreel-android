import { useRef, useState } from 'react'
import { Linking, Modal, Pressable, StyleSheet, View } from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ScanLine, X } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { Button } from './Button'
import { Text } from './Text'
import { t } from '../i18n'
import { parsePairingUrl, type PairingPayload } from '../pairing'
import { radius, space } from '../theme'

/**
 * The camera, held up to the console's QR code.
 *
 * This is the one place the app needs a native module (`expo-camera`), which is
 * why pairing by scan arrived in its own APK rather than a JavaScript update.
 * The camera is not asked for until the person opens this sheet, and saying no
 * only closes it: the address and the code can still be typed.
 */
export function CodeScanner({
  visible,
  onClose,
  onPairing,
}: {
  visible: boolean
  onClose: () => void
  onPairing: (payload: PairingPayload) => void
}) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  const [permission, requestPermission] = useCameraPermissions()
  // A QR code in frame fires the callback many times a second; one answer per
  // scan is enough, and the second one can only race the first.
  const handled = useRef(false)
  const [refused, setRefused] = useState(false)
  // A QR code that is not ours is a misread, not a reason to close: say so in
  // the sheet and start looking again, so the person does not have to reopen it.
  const [bad, setBad] = useState(false)

  const close = () => {
    handled.current = false
    setRefused(false)
    setBad(false)
    onClose()
  }

  const scan = (data: string) => {
    if (handled.current) return
    handled.current = true
    const payload = parsePairingUrl(data)
    if (!payload) {
      setBad(true)
      setTimeout(() => {
        handled.current = false
        setBad(false)
      }, 1500)
      return
    }
    onPairing(payload)
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={close}
    >
      <View style={[styles.root, { backgroundColor: theme.stage }]}>
        <View style={[styles.bar, { paddingTop: insets.top + space.md }]}>
          <View>
            <Text variant="kicker" tone="accent">
              {t('connect.scanKicker')}
            </Text>
            <Text variant="title" tone="fg" style={styles.title}>
              {t('connect.scanTitle')}
            </Text>
          </View>
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            style={styles.close}
          >
            <X color={theme.fg} size={22} />
          </Pressable>
        </View>

        {permission?.granted ? (
          <View style={styles.viewport}>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={result => scan(result.data)}
            />
            <View style={[styles.frame, { borderColor: theme.accent }]} pointerEvents="none" />
            <Text variant="caption" tone={bad ? 'danger' : 'muted'} style={styles.hint}>
              {bad ? t('connect.scanBad') : t('connect.scanHint')}
            </Text>
          </View>
        ) : (
          <View style={styles.ask}>
            <ScanLine color={theme.accent} size={34} />
            <Text variant="body" tone="fg" style={styles.askTitle}>
              {refused || (permission && !permission.canAskAgain)
                ? t('connect.scanDenied')
                : t('connect.scanAsk')}
            </Text>
            {permission && !permission.canAskAgain ? (
              <Button
                title={t('connect.scanOpenSettings')}
                variant="secondary"
                onPress={() => {
                  void Linking.openSettings()
                }}
              />
            ) : (
              <Button
                title={t('connect.scanAllow')}
                onPress={() => {
                  setRefused(false)
                  void requestPermission().then(result => {
                    if (!result.granted) setRefused(true)
                  })
                }}
              />
            )}
            <Pressable onPress={close} accessibilityRole="button">
              <Text variant="caption" tone="muted">
                {t('connect.scanTypeInstead')}
              </Text>
            </Pressable>
          </View>
        )}

        <View style={{ height: insets.bottom + space.lg }} />
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingHorizontal: space.xl,
    paddingBottom: space.md,
  },
  title: { marginTop: 6 },
  close: {
    padding: space.sm,
    borderRadius: radius.pill,
    marginRight: -space.sm,
  },
  viewport: { flex: 1, justifyContent: 'center' },
  camera: { flex: 1 },
  frame: {
    position: 'absolute',
    alignSelf: 'center',
    width: '68%',
    aspectRatio: 1,
    borderWidth: 2,
    borderRadius: radius.lg,
  },
  hint: { textAlign: 'center', paddingVertical: space.lg, paddingHorizontal: space.xl },
  ask: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
    paddingHorizontal: space.xl,
  },
  askTitle: { textAlign: 'center' },
})

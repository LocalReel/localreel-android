import { Alert, StyleSheet, View } from 'react-native'
import { LogOut } from 'lucide-react-native'

import { useApp } from '../../AppContext'
import { Button } from '../../components/Button'
import { Text } from '../../components/Text'
import { t } from '../../i18n'
import { space } from '../../theme'
import { SettingsPage } from './SettingsPage'

/**
 * The page for actions that leave the app, parked away from the controls used
 * every day so neither the settings nor the danger is one mis-tap apart.
 */
export function AdvancedSettings() {
  const { theme, signOut } = useApp()

  const confirmSignOut = () => {
    Alert.alert(t('settings.disconnectPrompt'), t('settings.disconnectBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('settings.disconnect'), style: 'destructive', onPress: () => void signOut() },
    ])
  }

  return (
    <SettingsPage
      kicker={t('settings.kicker')}
      title={t('settings.advanced')}
      note={t('settings.advancedNote')}
    >
      <View style={styles.stack}>
        <Text variant="small" tone="muted" style={styles.body}>
          {t('settings.disconnectBody')}
        </Text>
        <Button
          title={t('settings.disconnect')}
          variant="secondary"
          icon={<LogOut color={theme.danger} size={16} />}
          onPress={confirmSignOut}
        />
      </View>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.lg },
  body: { lineHeight: 21, maxWidth: 380 },
})

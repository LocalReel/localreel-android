import { StyleSheet, View } from 'react-native'
import { Server } from 'lucide-react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'

import { useApp } from '../../AppContext'
import { Button } from '../../components/Button'
import { SettingsCard } from '../../components/ToggleRow'
import { Text } from '../../components/Text'
import { t } from '../../i18n'
import type { RootStackParamList } from '../../navigation'
import { radius, space } from '../../theme'
import { SettingsPage } from './SettingsPage'
import { InfoRow, RowDivider } from './parts'

/**
 * Which server this phone is bound to, and whose account it carries.
 *
 * Read-only on purpose: changing either means pairing again, and that is the
 * Advanced page's job. A person looking here wants the address, usually to type
 * it into a second phone, so it is selectable text rather than a control.
 */
export function ServerSettings() {
  const { connection, theme } = useApp()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()

  return (
    <SettingsPage
      kicker={t('settings.kicker')}
      title={t('settings.server')}
      note={t('settings.serverNote')}
    >
      <View style={styles.stack}>
        <View style={[styles.identity, { backgroundColor: theme.raised, borderColor: theme.line }]}>
          <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
            <Server color={theme.accent} size={21} />
          </View>
          <View style={styles.copy}>
            <Text variant="body" style={styles.strong} selectable>
              {connection?.baseUrl ?? t('settings.notConnected')}
            </Text>
            <Text variant="caption" tone="muted">
              {connection
                ? `${connection.user.username} · ${connection.user.role}`
                : t('settings.notConnected')}
            </Text>
          </View>
          <View style={[styles.dot, { backgroundColor: connection ? theme.success : theme.faint }]} />
        </View>

        <SettingsCard>
          <InfoRow
            label={t('settings.infoAddress')}
            value={connection?.baseUrl ?? t('settings.notConnected')}
          />
          <RowDivider />
          <InfoRow
            label={t('settings.infoAccount')}
            value={connection ? connection.user.username : t('settings.notConnected')}
          />
          <RowDivider />
          <InfoRow
            label={t('settings.infoRole')}
            value={connection ? connection.user.role : '—'}
            tone="muted"
          />
        </SettingsCard>

        <Text variant="caption" tone="faint" style={styles.hint}>
          {t('settings.serverHint')}
        </Text>
        {/* The hint used to point at "Advanced" without offering a way to get
            there; the page is read-only by design, so it links out instead of
            growing a destructive control of its own. */}
        <Button
          title={t('settings.advanced')}
          variant="secondary"
          onPress={() => navigation.navigate('SettingsAdvanced')}
        />
      </View>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  icon: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
  },
  copy: { flex: 1, gap: 2 },
  strong: { fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hint: { lineHeight: 17, paddingHorizontal: 2 },
})

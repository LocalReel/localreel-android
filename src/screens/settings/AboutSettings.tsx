import { StyleSheet, View } from 'react-native'
import Constants from 'expo-constants'
import { Sparkles } from 'lucide-react-native'

import { useApp } from '../../AppContext'
import { SettingsCard } from '../../components/ToggleRow'
import { Text } from '../../components/Text'
import { t } from '../../i18n'
import { space } from '../../theme'
import { SettingsPage } from './SettingsPage'
import { InfoRow, RowDivider } from './parts'

/**
 * What this build is, and what it owes.
 *
 * The version is a row rather than part of a paragraph so a bug report can quote
 * it, and the credits keep their own paragraph so adding a line does not push
 * the version out of sight.
 */
export function AboutSettings() {
  const { theme } = useApp()
  const version = Constants.expoConfig?.version ?? '0.1.0'

  return (
    <SettingsPage
      kicker={t('settings.kicker')}
      title={t('settings.about')}
      note={t('settings.aboutNote')}
    >
      <View style={styles.stack}>
        <SettingsCard>
          <InfoRow label={t('settings.infoApp')} value="LocalReel for Android" />
          <RowDivider />
          <InfoRow label={t('settings.infoVersion')} value={version} />
        </SettingsCard>

        <View style={styles.credits}>
          <View style={styles.creditHead}>
            <Sparkles color={theme.accent} size={17} />
            <Text variant="caption" tone="muted">
              {t('settings.aboutCredits')}
            </Text>
          </View>
          <Text variant="caption" tone="faint" style={styles.creditBody}>
            {t('settings.aboutBody', { version })}
          </Text>
        </View>
      </View>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  credits: { gap: space.sm },
  creditHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  creditBody: { lineHeight: 18 },
})

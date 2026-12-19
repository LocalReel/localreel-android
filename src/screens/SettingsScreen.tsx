import Constants from 'expo-constants'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Info, Layers, Palette, Play, Server, ShieldAlert } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { InterfaceLink } from '../extensions/InterfaceHost'
import { Screen } from '../components/Screen'
import { SettingsCard } from '../components/ToggleRow'
import { Text } from '../components/Text'
import { t } from '../i18n'
import type { RootStackParamList } from '../navigation'
import { space } from '../theme'
import { ACCENT_COPY, THEME_COPY, languageLabel } from './settings/copy'
import { HubRow, RowDivider, Section } from './settings/parts'

/**
 * The settings hub.
 *
 * This page lists groups and their live state; each row pushes the page that
 * owns the controls. It used to be the controls themselves — server, language,
 * themes, accents, five playback switches, about and disconnect, all in one
 * scroll — which meant every new setting had to be wedged into an already full
 * page. A new group is now one row here and one screen in `settings/`.
 */
export function SettingsScreen() {
  const { connection, prefs, theme } = useApp()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const version = Constants.expoConfig?.version ?? '0.1.0'

  // The summary is the page's current answer, not a description: the hub has to
  // be readable without opening every row.
  const appearance = [
    t(THEME_COPY[prefs.theme].title),
    t(ACCENT_COPY[prefs.accent]),
    t(languageLabel(prefs.language)),
  ].join(' · ')

  return (
    <Screen scroll contentStyle={{ gap: space.xl, paddingBottom: space.xxl }}>
      <Text variant="kicker" tone="accent">
        {t('settings.kicker')}
      </Text>
      <Text variant="display">{t('settings.title')}</Text>
      <Text variant="small" tone="muted" style={{ lineHeight: 21, maxWidth: 380 }}>
        {t('settings.note')}
      </Text>

      <Section label={t('settings.group.preferences')}>
        <SettingsCard>
          <HubRow
            icon={<Play color={theme.accent} size={17} />}
            title={t('settings.playback')}
            body={t('settings.hub.playback')}
            onPress={() => navigation.navigate('SettingsPlayback')}
          />
          <RowDivider />
          <HubRow
            icon={<Palette color={theme.accent} size={17} />}
            title={t('settings.appearance')}
            body={appearance}
            onPress={() => navigation.navigate('SettingsAppearance')}
          />
        </SettingsCard>
      </Section>

      <InterfaceLink />
      <Section label={t('settings.group.application')}>
        <SettingsCard>
          <HubRow
            icon={<Server color={theme.accent} size={17} />}
            title={t('settings.server')}
            body={
              connection
                ? `${connection.user.username} · ${connection.baseUrl}`
                : t('settings.notConnected')
            }
            onPress={() => navigation.navigate('SettingsServer')}
          />
          <RowDivider />
          <HubRow
            icon={<Info color={theme.accent} size={17} />}
            title={t('settings.about')}
            body={`LocalReel for Android ${version}`}
            onPress={() => navigation.navigate('SettingsAbout')}
          />
          <RowDivider />
          <HubRow
            icon={<Layers color={theme.accent} size={17} />}
            title={prefs.language === 'zh' ? '工作空间' : 'Workspace'}
            body={
              prefs.language === 'zh'
                ? '预览并应用另一台设备的布局快照'
                : 'Preview and apply a layout snapshot from another device'
            }
            onPress={() => navigation.navigate('SettingsWorkspace')}
          />
          <RowDivider />
          <HubRow
            icon={<ShieldAlert color={theme.danger} size={17} />}
            title={t('settings.advanced')}
            body={t('settings.hub.advanced')}
            onPress={() => navigation.navigate('SettingsAdvanced')}
          />
        </SettingsCard>
      </Section>
    </Screen>
  )
}

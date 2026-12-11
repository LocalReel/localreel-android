import { View } from 'react-native'

import { useApp } from '../../AppContext'
import { SettingsCard, ToggleRow } from '../../components/ToggleRow'
import { t } from '../../i18n'
import { space } from '../../theme'
import { SettingsPage } from './SettingsPage'
import { RowDivider } from './parts'

/**
 * Everything that changes how a video plays on this phone.
 *
 * It lives on its own page so the next playback toggle is one row here, not
 * another card on a page that already scrolls past two screens.
 */
export function PlaybackSettings() {
  const { prefs, updatePrefs } = useApp()

  return (
    <SettingsPage
      kicker={t('settings.kicker')}
      title={t('settings.playback')}
      note={t('settings.playbackNote')}
    >
      <View style={{ gap: space.sm }}>
        <SettingsCard>
          <ToggleRow
            label={t('settings.muteFlow')}
            body={t('settings.muteFlowBody')}
            value={prefs.feedMuted}
            onValueChange={value => updatePrefs({ feedMuted: value })}
          />
          <RowDivider />
          <ToggleRow
            label={t('settings.openMuted')}
            body={t('settings.openMutedBody')}
            value={prefs.watchMuted}
            onValueChange={value => updatePrefs({ watchMuted: value })}
          />
          <RowDivider />
          <ToggleRow
            label={t('settings.autoNext')}
            body={t('settings.autoNextBody')}
            value={prefs.autoNext}
            onValueChange={value => updatePrefs({ autoNext: value })}
          />
          <RowDivider />
          <ToggleRow
            label={t('settings.keepAwake')}
            body={t('settings.keepAwakeBody')}
            value={prefs.keepAwake}
            onValueChange={value => updatePrefs({ keepAwake: value })}
          />
          <RowDivider />
          <ToggleRow
            label={t('settings.compatible')}
            body={t('settings.compatibleBody')}
            value={prefs.compatible}
            onValueChange={value => updatePrefs({ compatible: value })}
          />
        </SettingsCard>
      </View>
    </SettingsPage>
  )
}

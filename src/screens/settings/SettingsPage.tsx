import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { ChevronLeft } from 'lucide-react-native'

import { useApp } from '../../AppContext'
import { Screen } from '../../components/Screen'
import { Text } from '../../components/Text'
import { t } from '../../i18n'
import type { RootStackParamList } from '../../navigation'
import { space } from '../../theme'

/**
 * The frame every settings page shares: a way back, a heading, and a note.
 *
 * These pages are pushed on the root stack rather than drawn as panes, so the
 * hardware back button, the swipe gesture and `goBack` all mean the same thing.
 */
export function SettingsPage({
  kicker,
  title,
  note,
  children,
}: {
  kicker: string
  title: string
  note?: string
  children: ReactNode
}) {
  const { theme } = useApp()
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()

  return (
    <Screen scroll contentStyle={{ gap: space.xl, paddingBottom: space.xxl }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.back')}
        onPress={() => navigation.goBack()}
        style={({ pressed }) => [styles.back, pressed ? styles.pressed : null]}
      >
        <ChevronLeft color={theme.muted} size={19} />
        <Text variant="caption" tone="muted">
          {t('common.back')}
        </Text>
      </Pressable>

      <View style={styles.head}>
        <Text variant="kicker" tone="accent">
          {kicker}
        </Text>
        <Text variant="display">{title}</Text>
        {note ? (
          <Text variant="small" tone="muted" style={styles.note}>
            {note}
          </Text>
        ) : null}
      </View>

      {children}
    </Screen>
  )
}

const styles = StyleSheet.create({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingVertical: space.sm,
    marginLeft: -6,
    paddingHorizontal: 6,
  },
  pressed: { opacity: 0.7 },
  head: { gap: space.sm },
  note: { lineHeight: 21, maxWidth: 380 },
})

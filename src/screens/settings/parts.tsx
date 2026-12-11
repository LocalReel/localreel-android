import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'

import { useApp } from '../../AppContext'
import { Text } from '../../components/Text'
import { space } from '../../theme'

/**
 * Small pieces the settings hub and its pages share.
 *
 * They exist so a new settings group is a row plus a screen: the row supplies
 * icon, label and one line of live state, the page supplies its own controls.
 * Nothing here knows what a setting is.
 */

/** A titled group on the hub. */
export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text variant="kicker" tone="muted" style={styles.sectionLabel}>
        {label}
      </Text>
      {children}
    </View>
  )
}

/** One line of the hub: an icon, what the page is called, and its live state. */
export function HubRow({
  icon,
  title,
  body,
  onPress,
}: {
  icon: ReactNode
  title: string
  body?: string
  onPress: () => void
}) {
  const { theme } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={body ? `${title}. ${body}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.hubRow, pressed ? styles.pressed : null]}
    >
      <View style={[styles.hubIcon, { backgroundColor: theme.accentSoft }]}>{icon}</View>
      <View style={styles.hubCopy}>
        <Text variant="body" style={styles.hubTitle}>
          {title}
        </Text>
        {body ? (
          <Text variant="caption" tone="muted" numberOfLines={1} style={styles.hubBody}>
            {body}
          </Text>
        ) : null}
      </View>
      <ChevronRight color={theme.faint} size={17} />
    </Pressable>
  )
}

/** A one-line separator inside a `SettingsCard`. */
export function RowDivider() {
  const { theme } = useApp()
  return <View style={[styles.divider, { backgroundColor: theme.line }]} />
}

/** A label/value line that is not a control (addresses, versions, account). */
export function InfoRow({
  label,
  value,
  tone = 'fg',
}: {
  label: string
  value: string
  tone?: 'fg' | 'muted'
}) {
  const { theme } = useApp()
  return (
    <View style={styles.infoRow}>
      <Text variant="caption" tone="muted" style={styles.infoLabel}>
        {label}
      </Text>
      <Text
        variant="small"
        tone={tone}
        style={[styles.infoValue, { color: tone === 'fg' ? theme.fg : theme.muted }]}
        numberOfLines={2}
      >
        {value}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  sectionLabel: { marginLeft: 2 },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  pressed: { opacity: 0.72 },
  hubIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
  hubCopy: { flex: 1, gap: 2 },
  hubTitle: { fontWeight: '600' },
  hubBody: { lineHeight: 16 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space.lg },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  infoLabel: { width: 76, paddingTop: 1 },
  infoValue: { flex: 1, lineHeight: 19 },
})

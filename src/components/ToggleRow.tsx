import type { ReactNode } from 'react'
import { StyleSheet, Switch, View } from 'react-native'

import { useApp } from '../AppContext'
import { radius, space } from '../theme'
import { Text } from './Text'

export function ToggleRow({
  label,
  body,
  value,
  onValueChange,
}: {
  label: string
  body?: string
  value: boolean
  onValueChange: (value: boolean) => void
}) {
  const { theme } = useApp()
  return (
    <View style={styles.row}>
      <View style={styles.copy}>
        <Text variant="body" style={styles.label}>
          {label}
        </Text>
        {body ? (
          <Text variant="caption" tone="muted" style={styles.body}>
            {body}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: theme.lineStrong, true: theme.accent }}
        thumbColor={value ? theme.accentInk : theme.muted}
      />
    </View>
  )
}

export function SettingsCard({ children }: { children: ReactNode }) {
  const { theme } = useApp()
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.raised, borderColor: theme.line },
      ]}
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    padding: space.lg,
  },
  copy: { flex: 1, gap: 3 },
  label: { fontWeight: '600' },
  body: { lineHeight: 17 },
  card: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
})

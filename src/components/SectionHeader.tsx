import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { space } from '../theme'
import { Text } from './Text'

export function SectionHeader({
  kicker,
  title,
  action,
}: {
  kicker?: string
  title: string
  action?: ReactNode
}) {
  return (
    <View style={styles.head}>
      <View style={styles.copy}>
        {kicker ? (
          <Text variant="kicker" tone="accent">
            {kicker}
          </Text>
        ) : null}
        <Text variant="title" style={styles.title}>
          {title}
        </Text>
      </View>
      {action}
    </View>
  )
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.md,
    marginBottom: space.md,
  },
  copy: { flex: 1, gap: space.xs },
  title: { marginTop: 2 },
})

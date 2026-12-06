import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Inbox } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { space } from '../theme'
import { Text } from './Text'

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string
  body?: string
  action?: ReactNode
}) {
  const { theme } = useApp()
  return (
    <View style={styles.wrap}>
      <View style={[styles.icon, { backgroundColor: theme.raised }]}>
        <Inbox color={theme.faint} size={26} />
      </View>
      <Text variant="title" style={styles.title}>
        {title}
      </Text>
      {body ? (
        <Text variant="small" tone="muted" style={styles.body}>
          {body}
        </Text>
      ) : null}
      {action}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: space.md, paddingVertical: 56 },
  icon: {
    width: 62,
    height: 62,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 31,
  },
  title: { textAlign: 'center' },
  body: { maxWidth: 280, textAlign: 'center', lineHeight: 21 },
})

import type { ReactNode } from 'react'
import { ScrollView, StyleSheet, View, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useApp } from '../AppContext'
import { space } from '../theme'

export function Screen({
  children,
  scroll = false,
  padded = true,
  edges = true,
  style,
  contentStyle,
}: {
  children: ReactNode
  scroll?: boolean
  padded?: boolean
  edges?: boolean
  style?: ViewStyle
  contentStyle?: ViewStyle
}) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  const paddingTop = edges ? insets.top : 0
  const content = (
    <View
      style={[
        padded ? { paddingHorizontal: space.xl } : null,
        contentStyle,
      ]}
    >
      {children}
    </View>
  )
  return (
    <View style={[styles.root, { backgroundColor: theme.bg, paddingTop }, style]}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[
            styles.scroll,
            padded ? { paddingHorizontal: space.xl } : null,
            contentStyle,
          ]}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        content
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { paddingBottom: space.xxl },
})

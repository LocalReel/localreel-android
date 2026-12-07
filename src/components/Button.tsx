import type { ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'

import { useApp } from '../AppContext'
import { radius, space, media } from '../theme'
import { Text } from './Text'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

interface ButtonProps {
  title: string
  onPress: () => void
  variant?: Variant
  loading?: boolean
  disabled?: boolean
  icon?: ReactNode
  full?: boolean
  style?: StyleProp<ViewStyle>
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  full = true,
  style,
}: ButtonProps) {
  const { theme } = useApp()
  const background =
    variant === 'primary'
      ? theme.accent
      : variant === 'danger'
        ? theme.danger
        : variant === 'secondary'
          ? theme.raised
          : 'transparent'
  const foreground =
    variant === 'primary'
      ? theme.accentInk
      : variant === 'danger'
        ? media.white
        : variant === 'secondary'
          ? theme.fg
          : theme.accent
  const border = variant === 'secondary' ? theme.lineStrong : 'transparent'

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: background,
          borderColor: border,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
        full ? styles.full : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={foreground} size="small" />
      ) : (
        <View style={styles.row}>
          {icon}
          <Text variant="small" style={{ color: foreground, fontWeight: '700', fontSize: 14 }}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  full: { width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 9 },
})

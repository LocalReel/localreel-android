import { forwardRef } from 'react'
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native'

import { useApp } from '../AppContext'
import { radius, space, type } from '../theme'
import { Text } from './Text'

interface FieldProps extends TextInputProps {
  label: string
  hint?: string
  error?: string
}

export const Field = forwardRef<TextInput, FieldProps>(function Field(
  { label, hint, error, style, ...rest },
  ref,
) {
  const { theme } = useApp()
  return (
    <View style={styles.wrap}>
      <Text variant="kicker" tone="faint">
        {label}
      </Text>
      <TextInput
        ref={ref}
        placeholderTextColor={theme.faint}
        selectionColor={theme.accent}
        style={[
          styles.input,
          {
            backgroundColor: theme.bg,
            borderColor: error ? theme.danger : theme.line,
            color: theme.fg,
          },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="faint">
          {hint}
        </Text>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  input: {
    minHeight: 52,
    paddingHorizontal: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    fontSize: type.body,
  },
})

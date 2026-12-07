import { Text as RNText, type TextProps, type TextStyle } from 'react-native'

import { useApp } from '../AppContext'
import { fonts, type, media } from '../theme'

type Variant =
  | 'display'
  | 'title'
  | 'heading'
  | 'body'
  | 'reading'
  | 'small'
  | 'caption'
  | 'kicker'
  | 'mono'

type Tone = 'fg' | 'muted' | 'faint' | 'accent' | 'white' | 'liked' | 'success' | 'danger'

const VARIANTS: Record<Variant, TextStyle> = {
  display: {
    fontFamily: fonts.display,
    fontSize: type.display,
    lineHeight: type.display + 4,
    letterSpacing: -1.2,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: type.heading,
    lineHeight: type.heading + 4,
    letterSpacing: -0.4,
  },
  heading: { fontSize: type.title, fontWeight: '700', lineHeight: 26 },
  body: { fontSize: type.body, lineHeight: 21 },
  reading: { fontSize: type.reading, lineHeight: 24 },
  small: { fontSize: type.small, lineHeight: 19 },
  caption: { fontSize: type.caption, lineHeight: 17 },
  kicker: {
    fontSize: type.micro,
    lineHeight: 14,
    fontWeight: '700',
    letterSpacing: 1.7,
    textTransform: 'uppercase',
  },
  mono: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17 },
}

export function Text({
  variant = 'body',
  tone = 'fg',
  style,
  ...rest
}: TextProps & { variant?: Variant; tone?: Tone }) {
  const { theme } = useApp()
  const colour =
    tone === 'accent'
      ? theme.accent
      : tone === 'white'
        ? media.white
        : theme[tone as 'fg' | 'muted' | 'faint' | 'liked' | 'success' | 'danger']
  return <RNText {...rest} style={[VARIANTS[variant], { color: colour }, style]} />
}

import { media, radius, space, type, type Theme } from '../theme'
import type { Style } from './schema.ts'

/**
 * Style tokens, resolved once.
 *
 * A package names `gap: 'md'` or `tone: 'accent'`; it never names a pixel or a
 * colour. This is the only place those names become numbers and strings, so the
 * approved visual system stays the one the design repository defined.
 */

const SPACING: Record<string, number> = {
  none: 0,
  xs: space.xs,
  sm: space.sm,
  md: space.md,
  lg: space.lg,
  xl: space.xl,
  xxl: space.xxl,
  hero: space.hero,
}

const SIZES: Record<string, number> = {
  micro: type.micro,
  tiny: type.tiny,
  caption: type.caption,
  small: type.small,
  body: type.body,
  reading: type.reading,
  title: type.title,
  heading: type.heading,
  display: type.display,
}

const RADII: Record<string, number> = {
  none: 0,
  sm: radius.sm,
  md: radius.md,
  lg: radius.lg,
  sheet: 26,
  pill: radius.pill,
}

export function spaceOf(token: string | undefined, fallback = 0): number {
  return token ? SPACING[token] ?? fallback : fallback
}

export function sizeOf(token: string | undefined, fallback = type.body): number {
  return token ? SIZES[token] ?? fallback : fallback
}

export function radiusOf(token: string | undefined, fallback = radius.md): number {
  return token ? RADII[token] ?? fallback : fallback
}

export function toneOf(theme: Theme, token: string | undefined): string {
  switch (token) {
    case 'muted':
      return theme.muted
    case 'faint':
      return theme.faint
    case 'accent':
      return theme.accent
    case 'accentInk':
      return theme.accentInk
    case 'white':
      return media.white
    case 'liked':
      return theme.liked
    case 'danger':
      return theme.danger
    case 'success':
      return theme.success
    case 'fg':
    default:
      return theme.fg
  }
}

export function alignOf(token: string | undefined): 'flex-start' | 'center' | 'flex-end' | 'stretch' {
  switch (token) {
    case 'center':
      return 'center'
    case 'end':
      return 'flex-end'
    case 'space-between':
      // RN puts space-between on justifyContent; a container that asks for it
      // still wants its children spread, which the row's justifyContent does.
      return 'stretch'
    case 'stretch':
      return 'stretch'
    default:
      // A container's children fill its width by default. With lex-start a
      // child that asks for width: '100%' resolves against a parent width that
      // is itself only as wide as the widest child: a package page then laid out
      // every grid row at the width of one card.
      return 'stretch'
  }
}

/** The padding/margin a node's style asks for. */
export function boxOf(style: Style | undefined) {
  if (!style) return {}
  return {
    gap: spaceOf(style.gap),
    padding: spaceOf(style.padding),
    paddingHorizontal: spaceOf(style.padding_x),
    paddingVertical: spaceOf(style.padding_y),
    margin: spaceOf(style.margin),
  }
}

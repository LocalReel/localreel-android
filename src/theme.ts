import { Platform } from 'react-native'

import {
  ACCENT_NAMES as GENERATED_ACCENT_NAMES,
  DEFAULT_ACCENT,
  DEFAULT_THEME,
  THEME_NAMES as GENERATED_THEME_NAMES,
  accents,
  media,
  themes,
} from '../vendor/design/native/tokens.ts'

/**
 * LocalReel's visual language, on native.
 *
 * The colours are **not declared here**. They come from `localreel-design` — the
 * same DTCG sources the web app and the desktop shell read — so a palette change
 * is one edit in one repository and all three surfaces follow. This file is the
 * mapping from the design package's flat token names to the shape the screens
 * already use, plus the two scales (space, type) that are native-specific.
 *
 * Two names differ on purpose: the design package calls the light theme
 * `daylight`, which is what the web has always called it. The phone used to call
 * it `paper` with its own values; that name and those values are gone, and
 * `preferences.ts` migrates a stored `paper` on read.
 */
export type ThemeName = (typeof GENERATED_THEME_NAMES)[number]
export type AccentName = (typeof GENERATED_ACCENT_NAMES)[number]

export const THEME_NAMES: ThemeName[] = [...GENERATED_THEME_NAMES]
export const ACCENT_NAMES: AccentName[] = [...GENERATED_ACCENT_NAMES]

export { DEFAULT_ACCENT, DEFAULT_THEME }

/**
 * On the picture, not on the page: video chrome is light-on-dark whatever the
 * theme is doing, so these never move with it. The design package names them
 * `media-veil` and so on; the prefix is dropped here because they are already
 * reached as `media.veil`.
 */
export { media }

export interface Theme {
  name: ThemeName
  bg: string
  raised: string
  /** The backdrop behind full-bleed video. Darker than any theme. */
  stage: string
  sunken: string
  fg: string
  muted: string
  faint: string
  line: string
  lineStrong: string
  accent: string
  accentInk: string
  accentSoft: string
  liked: string
  danger: string
  success: string
  scrim: string
  overlay: string
  isDark: boolean
}

function theme(name: ThemeName): Theme {
  const source = themes[name]
  return {
    name,
    bg: source.bg,
    raised: source.bgRaised,
    stage: media.stage,
    sunken: source.bgSunken,
    fg: source.fg,
    muted: source.fgMuted,
    faint: source.fgFaint,
    line: source.line,
    lineStrong: source.lineStrong,
    accent: source.accent,
    accentInk: source.accentInk,
    accentSoft: source.accentSoft,
    liked: source.liked,
    danger: source.danger,
    success: source.success,
    scrim: source.scrim,
    overlay: source.overlay,
    isDark: source.colorScheme === 'dark',
  }
}

export const THEMES: Record<ThemeName, Theme> = {
  cinema: theme('cinema'),
  daylight: theme('daylight'),
}

/** Apply the chosen accent over the theme's base colours. */
export function themeWithAccent(name: ThemeName, accent: AccentName): Theme {
  const base = THEMES[name]
  const colours = accents[name][accent]
  return {
    ...base,
    accent: colours.accent,
    accentInk: colours.accentInk,
    accentSoft: colours.accentSoft,
  }
}

/**
 * Family names, not sizes: the faces themselves ship from the design package and
 * are loaded by `expo-font` at start-up. The fallbacks are what Android and iOS
 * give us if a face is missing.
 */
export const fonts = {
  display: Platform.OS === 'ios' ? 'Georgia' : 'serif',
  body: Platform.OS === 'ios' ? 'System' : 'sans-serif',
  mono: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
}

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 30,
  hero: 42,
}

export const radius = {
  sm: 8,
  md: 14,
  lg: 22,
  sheet: 26,
  pill: 999,
}

export const type = {
  micro: 10,
  tiny: 11,
  caption: 12,
  small: 13,
  body: 15,
  reading: 16,
  title: 20,
  heading: 26,
  display: 38,
}

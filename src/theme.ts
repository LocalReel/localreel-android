import { Platform } from 'react-native'

/**
 * LocalReel's visual language, on native.
 *
 * Two themes: `cinema` is the dark screening room shipped by the web UI;
 * `paper` is a warm, high-contrast reading theme inspired by TikLocal's
 * LumaFold. Both share the same semantic names, so every component reads from
 * the theme instead of carrying a colour of its own.
 */
export type ThemeName = 'cinema' | 'paper'
export type AccentName = 'tungsten' | 'mint' | 'rose' | 'steel'

export const THEME_NAMES: ThemeName[] = ['cinema', 'paper']
export const ACCENT_NAMES: AccentName[] = ['tungsten', 'mint', 'rose', 'steel']

export interface Theme {
  name: ThemeName
  bg: string
  raised: string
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
  white: string
  scrim: string
  overlay: string
  isDark: boolean
}

const cinema: Theme = {
  name: 'cinema',
  bg: '#0a0a0b',
  raised: '#121214',
  sunken: '#060607',
  fg: '#f4f1ea',
  muted: '#a9a29a',
  faint: '#847d75',
  line: 'rgba(255,255,255,0.08)',
  lineStrong: 'rgba(255,255,255,0.16)',
  accent: '#f2a33c',
  accentInk: '#1a1206',
  accentSoft: 'rgba(242,163,60,0.14)',
  liked: '#ff7a5c',
  danger: '#ff7364',
  success: '#79d99a',
  white: '#fffdf8',
  scrim: 'rgba(6,6,7,0.72)',
  overlay: 'rgba(0,0,0,0.44)',
  isDark: true,
}

const paper: Theme = {
  name: 'paper',
  bg: '#f1ebdd',
  raised: '#faf6ec',
  sunken: '#e7dfce',
  fg: '#17231d',
  muted: '#5f6a62',
  faint: '#7d837b',
  line: 'rgba(23,35,29,0.12)',
  lineStrong: 'rgba(23,35,29,0.22)',
  accent: '#d9633b',
  accentInk: '#fffdf8',
  accentSoft: 'rgba(217,99,59,0.12)',
  liked: '#b02a1c',
  danger: '#b02a1c',
  success: '#1f6b3a',
  white: '#fffdf8',
  scrim: 'rgba(23,35,29,0.62)',
  overlay: 'rgba(0,0,0,0.28)',
  isDark: false,
}

export const THEMES: Record<ThemeName, Theme> = { cinema, paper }

interface AccentColors {
  accent: string
  accentInk: string
  accentSoft: string
}

const CINEMA_ACCENTS: Record<AccentName, AccentColors> = {
  tungsten: { accent: '#f2a33c', accentInk: '#1a1206', accentSoft: 'rgba(242,163,60,0.14)' },
  mint: { accent: '#5fd6a4', accentInk: '#04140d', accentSoft: 'rgba(95,214,164,0.14)' },
  rose: { accent: '#f28ba8', accentInk: '#1d050c', accentSoft: 'rgba(242,139,168,0.14)' },
  steel: { accent: '#8ab4f8', accentInk: '#05101f', accentSoft: 'rgba(138,180,248,0.14)' },
}

const PAPER_ACCENTS: Record<AccentName, AccentColors> = {
  tungsten: { accent: '#b4532e', accentInk: '#fff8ef', accentSoft: 'rgba(180,83,46,0.12)' },
  mint: { accent: '#0f6b4a', accentInk: '#f6fffb', accentSoft: 'rgba(15,107,74,0.12)' },
  rose: { accent: '#9c2f4d', accentInk: '#fff5f7', accentSoft: 'rgba(156,47,77,0.12)' },
  steel: { accent: '#1f4f9c', accentInk: '#f5f9ff', accentSoft: 'rgba(31,79,156,0.12)' },
}

/** Apply the chosen accent over the theme's base colours. */
export function themeWithAccent(name: ThemeName, accent: AccentName): Theme {
  const base = THEMES[name]
  const colours = (name === 'cinema' ? CINEMA_ACCENTS : PAPER_ACCENTS)[accent]
  return { ...base, ...colours }
}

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

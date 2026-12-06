/** Display helpers shared by the screens. */

// The `.ts` suffix keeps the Node --experimental-strip-types tests able to
// resolve it; Metro handles an explicit extension too.
import { t } from './i18n.ts'

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '—'
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`
}

export function formatPercent(position: number, duration: number): string {
  if (!duration || duration <= 0) return ''
  return `${Math.min(99, Math.round((position / duration) * 100))}%`
}

export function greeting(date = new Date()): string {
  const hour = date.getHours()
  if (hour < 5) return t('greeting.late')
  if (hour < 12) return t('greeting.morning')
  if (hour < 18) return t('greeting.afternoon')
  return t('greeting.evening')
}

import { Image, Pressable, StyleSheet, View } from 'react-native'
import { Film, Play } from 'lucide-react-native'

import type { Connection } from '../api'
import { useApp } from '../AppContext'
import { useThumbnail } from '../useThumbnail'
import { media, radius, space } from '../theme'
import { Text } from './Text'

export interface PosterItem {
  id: number
  title: string | null
  filename: string
  duration: number | null
  thumbnail_path: string | null
  series_title?: string | null
  episode?: number | null
  position?: number
  finished?: boolean
}

function clock(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return ''
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  return `${minutes}:${String(total % 60).padStart(2, '0')}`
}

export function MediaCard({
  connection,
  item,
  onPress,
  width,
}: {
  connection: Connection
  item: PosterItem
  onPress: () => void
  width?: number
}) {
  const { theme } = useApp()
  const poster = useThumbnail(connection, item.thumbnail_path)
  const subtitle =
    item.series_title && item.episode != null
      ? `${item.series_title} · E${item.episode}`
      : clock(item.duration) || item.filename
  const progress =
    item.position && item.duration && item.duration > 0
      ? Math.min(1, item.position / item.duration)
      : 0

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.title ?? item.filename}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        width != null ? { width } : null,
        { opacity: pressed ? 0.82 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] },
      ]}
    >
      <View
        style={[
          styles.poster,
          { backgroundColor: theme.sunken, borderColor: theme.line },
        ]}
      >
        {poster ? (
          <Image source={{ uri: poster }} style={styles.image} resizeMode="cover" />
        ) : (
          <View style={styles.placeholder}>
            <Film color={theme.faint} size={28} />
          </View>
        )}
        <View style={[styles.playChip, { backgroundColor: theme.scrim }]}>
          <Play color={media.white} size={12} fill={media.white} />
        </View>
        {progress > 0 ? (
          <View style={[styles.track, { backgroundColor: media.controlHover }]}>
            <View style={[styles.fill, { width: `${progress * 100}%`, backgroundColor: theme.accent }]} />
          </View>
        ) : null}
      </View>
      <View style={styles.copy}>
        <Text numberOfLines={1} variant="small" style={styles.title}>
          {item.title ?? item.filename}
        </Text>
        <Text numberOfLines={1} variant="caption" tone="faint">
          {subtitle}
        </Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { gap: space.sm },
  poster: {
    aspectRatio: 16 / 9,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  image: { width: '100%', height: '100%' },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  playChip: {
    position: 'absolute',
    right: space.sm,
    bottom: space.sm,
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
  },
  track: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    height: 3,
  },
  fill: { height: '100%' },
  copy: { gap: 2 },
  title: { fontWeight: '600' },
})

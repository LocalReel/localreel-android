import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronRight, X } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { Text } from './Text'
import { t } from '../i18n'
import { media, radius, space } from '../theme'
import type { Media } from '../types'

/**
 * The episode sheet: a bottom drawer over whatever is playing.
 *
 * It never owns playback state. Selecting an episode reports the media id; the
 * player decides whether that means "seek within this file" or "replace the
 * source", and the drawer only reflects the current episode it was handed.
 */
export function EpisodeSheet({
  visible,
  seriesTitle,
  episodes,
  currentId,
  endPolicy,
  onSelect,
  onEndPolicy,
  onClose,
}: {
  visible: boolean
  seriesTitle: string
  episodes: Media[]
  currentId: number | null
  endPolicy: string
  onSelect: (media: Media) => void
  onEndPolicy: () => void
  onClose: () => void
}) {
  const { theme } = useApp()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const currentIndex = episodes.findIndex(item => item.id === currentId)
  const current = currentIndex >= 0 ? episodes[currentIndex] : undefined
  const columns = 5
  const cell = Math.floor((width - space.xl * 2 - space.sm * (columns - 1)) / columns)

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: media.veilSoft }]}
        />
        <View
          style={[
            styles.sheet,
            { paddingBottom: insets.bottom + 12, backgroundColor: media.stageRaised },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text variant="title" tone="white" numberOfLines={1} style={{ flex: 1 }}>
              {seriesTitle}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              onPress={onClose}
              style={styles.close}
            >
              <X color={media.fgMuted} size={20} />
            </Pressable>
          </View>
          {/* A single file is not a series: saying "0 episodes · now episode 0"
              about the thing that is playing is worse than saying nothing. */}
          {episodes.length > 0 ? (
            <Text variant="caption" tone="muted" style={styles.subtitle}>
              {t('episodes.total', {
                count: episodes.length,
                current: currentIndex >= 0 ? currentIndex + 1 : 0,
              })}
            </Text>
          ) : null}

          <ScrollView
            style={styles.list}
            contentContainerStyle={styles.grid}
            showsVerticalScrollIndicator={false}
          >
            {episodes.map((episode, index) => {
              const active = episode.id === currentId
              return (
                <Pressable
                  key={episode.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={t('library.episode', { number: episode.episode ?? index + 1 })}
                  onPress={() => onSelect(episode)}
                  style={[
                    styles.cell,
                    {
                      width: cell,
                      backgroundColor: active ? 'transparent' : media.control,
                      borderColor: active ? theme.accent : 'transparent',
                    },
                  ]}
                >
                  <Text
                    variant="body"
                    style={{ color: active ? theme.accent : media.pure, fontWeight: active ? '700' : '500' }}
                  >
                    {String(episode.episode ?? index + 1).padStart(2, '0')}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('episodes.endPolicy')}
            onPress={onEndPolicy}
            style={styles.policy}
          >
            <View style={{ flex: 1 }}>
              <Text variant="caption" tone="muted">
                {t('episodes.endPolicy')}
              </Text>
              <Text variant="small" tone="white">
                {endLabel(endPolicy)}
              </Text>
            </View>
            <ChevronRight color={media.fgMuted} size={18} />
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

export function endLabel(value: string): string {
  switch (value) {
    case 'nextWork':
      return t('episodes.nextWork')
    case 'loop':
      return t('episodes.loop')
    case 'pause':
      return t('episodes.pause')
    default:
      return t('episodes.nextEpisode')
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '82%',
    paddingHorizontal: space.xl,
    paddingTop: 8,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: media.controlStrong,
    marginBottom: 10,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  subtitle: { marginTop: 4 },
  list: { marginTop: space.md, maxHeight: 320 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingBottom: space.sm },
  cell: {
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderRadius: radius.md,
  },
  policy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginTop: space.md,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: media.control,
  },
})

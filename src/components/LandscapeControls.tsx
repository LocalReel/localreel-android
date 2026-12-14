import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { VideoPlayer } from 'expo-video'
import { AudioLines, Captions, ChevronLeft, ListVideo, Minimize, Pause, Play, SkipForward, Volume2, VolumeX } from 'lucide-react-native'
import { useApp } from '../AppContext'
import type { Work } from '../api'
import { formatDuration } from '../format'
import { t } from '../i18n'
import { media } from '../theme'
import { Text } from './Text'

interface Props {
  player: VideoPlayer
  work: Work
  position: number
  duration: number
  rate: number
  paused: boolean
  ended: boolean
  muted: boolean
  onToggle: () => void
  onExit: () => void
  onMute: () => void
  onEpisodes?: () => void
  onNext?: () => void
  onSeek: (ratio: number) => void
  onRate: (rate: number) => void
}

const speeds = [0.5, 1, 1.25, 1.5, 2]

export function LandscapeControls(props: Props) {
  const { player, work, rate, position, duration, paused, ended, onExit, onEpisodes, onNext } = props
  const { theme, prefs } = useApp()
  const insets = useSafeAreaInsets()
  const [visible, setVisible] = useState(true)
  const [interaction, setInteraction] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [width, setWidth] = useState(1)
  useEffect(() => {
    if (paused || ended || !visible || dragging) return
    const timer = setTimeout(() => setVisible(false), 3500)
    return () => clearTimeout(timer)
  }, [visible, paused, ended, dragging, interaction])
  const button = (label: string, action: () => void, icon: ReactNode) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.button}
      onPress={() => { setInteraction(n => n + 1); action() }}>
      {icon}
    </Pressable>
  )
  const icon = { color: media.white, size: 22 }
  const audio = player.availableAudioTracks
  const subtitles = player.availableSubtitleTracks
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setVisible(value => !value)}
        accessibilityLabel={t('player.fullscreen')} accessibilityRole="button" />
      {(visible || ended) && (
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.layout, {
          paddingLeft: Math.max(12, insets.left), paddingRight: Math.max(12, insets.right),
          paddingTop: insets.top, paddingBottom: Math.max(6, insets.bottom),
        }]}>
          <View style={styles.row}>
            {button(t('watch.back'), onExit, <ChevronLeft {...icon} />)}
            <Text tone="white" numberOfLines={1} style={styles.grow}>
              {work.series_title ?? work.title ?? work.filename}
              {work.episode != null ? ` · ${t('library.episode', { number: work.episode })}` : ''}
            </Text>
            {audio.length > 1 && button(t('player.audio'), () => {
              player.audioTrack = audio[(audio.findIndex(a => a.id === player.audioTrack?.id) + 1) % audio.length] ?? null
            }, <AudioLines {...icon} />)}
            {subtitles.length > 0 && button(prefs.language === 'zh' ? '切换字幕' : 'Subtitles', () => {
              const index = subtitles.findIndex(s => s.id === player.subtitleTrack?.id)
              player.subtitleTrack = subtitles[index + 1] ?? null
            }, <Captions {...icon} color={player.subtitleTrack ? theme.accent : media.white} />)}
          </View>
          <View style={styles.panel}>
            <View style={styles.time}>
              <Text variant="caption" tone="white">{formatDuration(position)}</Text>
              <View style={styles.seek} onLayout={e => setWidth(Math.max(1, e.nativeEvent.layout.width))}
                onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
                onResponderGrant={e => { setDragging(true); props.onSeek(e.nativeEvent.locationX / width) }}
                onResponderMove={e => props.onSeek(e.nativeEvent.locationX / width)}
                onResponderRelease={() => setDragging(false)} onResponderTerminate={() => setDragging(false)}>
                <View pointerEvents="none" style={styles.track}>
                  <View style={{ height: 3, width: `${duration ? Math.min(100, position * 100 / duration) : 0}%`, backgroundColor: theme.accent }} />
                </View>
              </View>
              <Text variant="caption" tone="white">{formatDuration(duration)}</Text>
            </View>
            <View style={styles.actions}>
              {button(ended ? t('watch.playAgain') : paused ? t('watch.play') : t('watch.pause'), props.onToggle,
                paused || ended ? <Play {...icon} /> : <Pause {...icon} />)}
              {onNext && button(t('player.next'), onNext, <SkipForward {...icon} />)}
              <View style={styles.grow} />
              {button(t('player.speed'), () => props.onRate(speeds[(speeds.indexOf(rate) + 1) % speeds.length] ?? 1),
                <Text tone="white">{rate}×</Text>)}
              {onEpisodes && button(t('player.episodes'), onEpisodes, <ListVideo {...icon} />)}
              {button(props.muted ? t('watch.unmute') : t('watch.mute'), props.onMute,
                props.muted ? <VolumeX {...icon} /> : <Volume2 {...icon} />)}
              {button(t('player.exitFullscreen'), onExit, <Minimize {...icon} />)}
            </View>
          </View>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  layout: { justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: media.veilSoft, borderRadius: 12 },
  panel: { backgroundColor: media.veilSoft, borderRadius: 12 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  time: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 12 },
  grow: { flex: 1 },
  seek: { height: 44, flex: 1, justifyContent: 'center' },
  track: { height: 3, backgroundColor: media.veilHeavy },
  button: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center' },
})

import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, StyleSheet, View } from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useVideoPlayer, VideoView } from 'expo-video'
import {
  ChevronLeft,
  ChevronRight,
  Maximize,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react-native'

import {
  authHeaders,
  fetchMediaDetail,
  fetchSeriesDetail,
  fetchState,
  saveState,
  type Connection,
} from '../api'
import { useApp } from '../AppContext'
import { Button } from '../components/Button'
import { Text } from '../components/Text'
import { formatDuration } from '../format'
import { usePlayback, playbackUri } from '../playback'
import { t } from '../i18n'
import { media, radius, space } from '../theme'
import type { Media, MediaDetail, MediaState } from '../types'
import type { RootStackParamList } from '../navigation'

type Props = NativeStackScreenProps<RootStackParamList, 'Watch'>

export function WatchScreen({ route, navigation }: Props) {
  const { connection, prefs, theme, updatePrefs } = useApp()
  const id = route.params.id
  const [compatible, setCompatible] = useState(prefs.compatible)
  const playback = usePlayback(connection, id, compatible)
  const [detail, setDetail] = useState<MediaDetail | null>(null)
  const [state, setState] = useState<MediaState | null>(null)
  const [episodes, setEpisodes] = useState<Media[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (!connection) return
    let active = true
    setLoadError(null)
    void Promise.all([fetchMediaDetail(connection, id), fetchState(connection, id).catch(() => null)])
      .then(([nextDetail, nextState]) => {
        if (!active) return
        setDetail(nextDetail)
        setState(nextState)
      })
      .catch(cause => {
        if (active) setLoadError(cause instanceof Error ? cause.message : t('watch.loadError'))
      })
    return () => {
      active = false
    }
  }, [connection, id])

  useEffect(() => {
    if (!connection || !detail?.series_id) {
      setEpisodes([])
      return
    }
    let active = true
    fetchSeriesDetail(connection, detail.series_id)
      .then(next => {
        if (!active) return
        setEpisodes(next.episodes)
      })
      .catch(() => {
        if (!active) return
        setEpisodes([])
      })
    return () => {
      active = false
    }
  }, [connection, detail?.series_id])

  useEffect(() => {
    if (!prefs.keepAwake) return
    void activateKeepAwakeAsync().catch(() => {})
    return () => {
      void deactivateKeepAwake().catch(() => {})
    }
  }, [prefs.keepAwake])

  if (!connection) return null

  const uri = playbackUri(connection, playback.playback)
  const currentIndex = episodes.findIndex(item => item.id === id)
  const next = currentIndex >= 0 ? episodes[currentIndex + 1] : undefined
  const title =
    detail?.metadata?.title ??
    (detail?.series_title && detail.episode != null
      ? `${detail.series_title} · E${detail.episode}`
      : detail?.title ?? detail?.filename ?? t('watch.loading'))

  const saveProgress = useCallback(
    (position: number, duration: number) => {
      void saveState(connection, id, { position, duration }).catch(() => {})
    },
    [connection, id],
  )
  const goNext = useCallback(() => {
    if (next) navigation.replace('Watch', { id: next.id })
  }, [navigation, next])
  const goBack = useCallback(() => navigation.goBack(), [navigation])

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {uri ? (
        <WatchPlayer
          key={uri}
          connection={connection}
          uri={uri}
          title={title}
          accent={theme.accent}
          startAt={state?.position ?? 0}
          initialMuted={prefs.watchMuted}
          initialVolume={prefs.watchVolume}
          onVolumeChange={value => updatePrefs({ watchVolume: value })}
          autoNext={prefs.autoNext}
          nextId={next?.id ?? null}
          onSave={saveProgress}
          onNext={goNext}
          onBack={goBack}
        />
      ) : (
        <View style={styles.status}>
          <Pressable onPress={() => navigation.goBack()} style={styles.back}>
            <ChevronLeft color={media.white} size={20} />
            <Text variant="small" tone="white">
              {t('watch.back')}
            </Text>
          </Pressable>
          <View style={styles.statusBody}>
            <Text variant="title" tone="white" style={styles.centerText}>
              {playback.status === 'failed'
                ? t('watch.failed')
                : t('watch.preparing')}
            </Text>
            {playback.error ? (
              <Text variant="small" tone="muted" style={styles.centerText}>
                {playback.error}
              </Text>
            ) : null}
            {loadError ? (
              <Text variant="small" tone="danger" style={styles.centerText}>
                {loadError}
              </Text>
            ) : null}
            {playback.status === 'failed' ? (
              <View style={styles.statusActions}>
                <Button
                  title={t('common.retry')}
                  variant="secondary"
                  full={false}
                  onPress={playback.retry}
                />
                {!compatible ? (
                  <Button
                    title={t('watch.tryCompatible')}
                    variant="ghost"
                    full={false}
                    onPress={() => setCompatible(true)}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        </View>
      )}
    </View>
  )
}

function WatchPlayer({
  connection,
  uri,
  title,
  accent,
  startAt,
  initialMuted,
  initialVolume,
  onVolumeChange,
  autoNext,
  nextId,
  onSave,
  onNext,
  onBack,
}: {
  connection: Connection
  uri: string
  title: string
  accent: string
  startAt: number
  initialMuted: boolean
  initialVolume: number
  onVolumeChange: (value: number) => void
  autoNext: boolean
  nextId: number | null
  onSave: (position: number, duration: number) => void
  onNext: () => void
  onBack: () => void
}) {
  const insets = useSafeAreaInsets()
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(initialMuted)
  const [volume, setVolume] = useState(initialVolume)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [ended, setEnded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [barWidth, setBarWidth] = useState(1)
  const videoRef = useRef<VideoView | null>(null)
  const appliedStart = useRef(false)
  const lastPosition = useRef(0)
  const lastDuration = useRef(0)
  const lastSavedAt = useRef(0)
  const endedRef = useRef(false)
  const player = useVideoPlayer({ uri, headers: authHeaders(connection) }, created => {
    created.loop = false
    created.muted = initialMuted
  })

  useEffect(() => {
    player.muted = muted
  }, [muted, player])

  // Mute is a switch, not the level: unmuting restores what the slider said.
  useEffect(() => {
    player.volume = Math.min(1, Math.max(0, volume))
  }, [player, volume])

  useEffect(() => {
    if (paused) player.pause()
    else player.play()
  }, [paused, player])

  useEffect(() => {
    const timer = setInterval(() => {
      const nextPosition = player.currentTime ?? 0
      const nextDuration = player.duration ?? 0
      setPosition(nextPosition)
      lastPosition.current = nextPosition
      if (nextDuration > 0) {
        setDuration(nextDuration)
        lastDuration.current = nextDuration
      }
      if (
        nextDuration > 0 &&
        Math.abs(nextPosition - lastSavedAt.current) >= 5
      ) {
        lastSavedAt.current = nextPosition
        onSave(nextPosition, nextDuration)
      }
      if (player.status === 'error') setFailed(true)
      if (
        !endedRef.current &&
        nextDuration > 0 &&
        nextPosition >= nextDuration - 0.35
      ) {
        endedRef.current = true
        setEnded(true)
        if (nextId && autoNext) onNext()
      }
    }, 500)
    return () => clearInterval(timer)
  }, [autoNext, nextId, onNext, onSave, player])

  // Resume exactly once, after the decoder knows the duration.
  useEffect(() => {
    if (appliedStart.current || startAt <= 0 || duration <= 0) return
    const target = Math.min(startAt, Math.max(0, duration - 5))
    player.currentTime = target
    appliedStart.current = true
  }, [duration, player, startAt])

  useEffect(
    () => () => {
      // Do not call `player.pause()` here: the player is released by
      // `useVideoPlayer` during unmount and a late native call rejects with
      // "VideoPlayer.pause". Saving is the only work this cleanup owns.
      if (lastPosition.current > 0) onSave(lastPosition.current, lastDuration.current)
    },
    [onSave],
  )

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') return
      setPaused(true)
      if (lastPosition.current > 0) {
        onSave(lastPosition.current, lastDuration.current)
      }
    })
    return () => subscription.remove()
  }, [onSave])

  const seek = (ratio: number) => {
    if (duration <= 0) return
    const next = Math.max(0, Math.min(1, ratio)) * duration
    player.currentTime = next
    setPosition(next)
    endedRef.current = false
    setEnded(false)
  }

  return (
    <View style={styles.root}>
      <VideoView
        ref={videoRef}
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
        fullscreenOptions={{ enable: true }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused ? t('watch.play') : t('watch.pause')}
        onPress={() => setPaused(value => !value)}
        style={StyleSheet.absoluteFill}
      />

      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('watch.back')}
          onPress={onBack}
          style={[styles.round, { backgroundColor: media.veil }]}
        >
          <ChevronLeft color={media.white} size={20} />
        </Pressable>
        <Text variant="small" tone="white" numberOfLines={1} style={styles.topTitle}>
          {title}
        </Text>
        {nextId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('watch.next')}
            onPress={onNext}
            style={[styles.round, { backgroundColor: media.veil }]}
          >
            <ChevronRight color={media.white} size={20} />
          </Pressable>
        ) : (
          <View style={styles.round} />
        )}
      </View>

      {paused && !ended ? (
        <View style={styles.centerIcon} pointerEvents="none">
          <Play color={media.white} size={58} fill={media.veilSoft} />
        </View>
      ) : null}

      {ended ? (
        <View style={styles.ended}>
          <Text variant="title" tone="white">
            {t('watch.finished')}
          </Text>
          <View style={styles.statusActions}>
            <Button title={t('watch.playAgain')} variant="secondary" full={false} onPress={() => seek(0)} />
            {nextId ? <Button title={t('watch.next')} full={false} onPress={onNext} /> : null}
          </View>
        </View>
      ) : null}

      {failed ? (
        <View style={styles.ended}>
          <Text variant="title" tone="white">
            {t('watch.decoderFailed')}
          </Text>
          <Text variant="small" tone="muted">
            {t('watch.decoderHint')}
          </Text>
        </View>
      ) : null}

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 14 }]}>
        <View
          onLayout={event => setBarWidth(Math.max(1, event.nativeEvent.layout.width))}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={event => seek(event.nativeEvent.locationX / barWidth)}
          onResponderMove={event => seek(event.nativeEvent.locationX / barWidth)}
          style={styles.seekHit}
        >
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                {
                  width: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%`,
                  backgroundColor: accent,
                },
              ]}
            />
          </View>
        </View>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={paused ? t('watch.play') : t('watch.pause')}
            onPress={() => setPaused(value => !value)}
            style={styles.control}
          >
            {paused ? (
              <Play color={media.white} size={24} fill={media.white} />
            ) : (
              <Pause color={media.white} size={24} fill={media.white} />
            )}
          </Pressable>
          <Text variant="caption" tone="white" style={styles.time}>
            {formatDuration(position)} / {formatDuration(duration)}
          </Text>
          <View style={styles.grow} />
          <View style={styles.volumeGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={muted ? t('watch.unmute') : t('watch.mute')}
              onPress={() => setMuted(value => !value)}
              style={styles.control}
            >
              {muted || volume === 0 ? (
                <VolumeX color={media.white} size={21} />
              ) : (
                <Volume2 color={media.white} size={21} />
              )}
            </Pressable>
            <View
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={t('watch.volume')}
              accessibilityValue={{ min: 0, max: 100, now: Math.round(volume * 100) }}
              style={styles.volumeTrack}
              onStartShouldSetResponder={() => true}
              onMoveShouldSetResponder={() => true}
              onResponderGrant={event => {
                const next = Math.min(1, Math.max(0, event.nativeEvent.locationX / 84))
                setVolume(next)
                if (next > 0 && muted) setMuted(false)
                onVolumeChange(next)
              }}
              onResponderMove={event => {
                const next = Math.min(1, Math.max(0, event.nativeEvent.locationX / 84))
                setVolume(next)
                if (next > 0 && muted) setMuted(false)
                onVolumeChange(next)
              }}
            >
              <View
                style={[
                  styles.volumeFill,
                  { width: `${(muted ? 0 : volume) * 100}%`, backgroundColor: accent },
                ]}
              />
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('watch.fullscreen')}
            onPress={() => void videoRef.current?.enterFullscreen()}
            style={styles.control}
          >
            <Maximize color={media.white} size={20} />
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: media.void },
  status: { flex: 1, paddingHorizontal: space.xl },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: space.md, paddingTop: 48 },
  statusBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md },
  statusActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  centerText: { textAlign: 'center' },
  volumeGroup: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  volumeTrack: {
    width: 84,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: media.controlStrong,
  },
  volumeFill: { height: '100%', borderRadius: 2 },
  centerIcon: {
    position: 'absolute',
    top: '44%',
    right: 0,
    left: 0,
    alignItems: 'center',
  },
  top: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
  },
  round: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
  },
  topTitle: { flex: 1, textAlign: 'center', fontWeight: '600' },
  bottom: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
  },
  seekHit: { paddingVertical: 10 },
  track: {
    height: 4,
    overflow: 'hidden',
    borderRadius: 2,
    backgroundColor: media.controlStrong,
  },
  fill: { height: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  control: { minWidth: 36, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  time: { fontVariant: ['tabular-nums'] },
  grow: { flex: 1 },
  ended: {
    position: 'absolute',
    top: '35%',
    right: space.xl,
    left: space.xl,
    alignItems: 'center',
    gap: space.md,
  },
})


import { useOptionalInterface } from '../extensions/InterfaceHost'
import type { FlowControl, FlowTarget } from '../../vendor/experiences/flow'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useVideoPlayer, VideoView } from 'expo-video'
import {
  ChevronLeft,
  Gauge,
  ListVideo,
  Maximize,
  Minimize,
  MoreHorizontal,
  Pause,
  Play,
  SkipForward,
  AudioLines,
  Volume2,
  VolumeX,
} from 'lucide-react-native'

import {
  authHeaders,
  fetchMediaDetail,
  fetchSeriesDetail,
  fetchState,
  saveState,
} from '../api'
import { useApp } from '../AppContext'
import { Button } from '../components/Button'
import { EpisodeSheet, endLabel } from '../components/EpisodeSheet'
import { Text } from '../components/Text'
import { useExtensions } from '../extensions/context'
import { formatDuration } from '../format'
import { decideOnEnd, type EndPolicy } from '../flow'
import { playbackUri, usePlayback } from '../playback'
import { t } from '../i18n'
import { lockLandscape, lockPortrait } from '../orientation'
import { useHistoryRecorder } from '../extensions/history'
import { media, radius, space, type } from '../theme'
import type { Media, MediaDetail, MediaState } from '../types'
import type { RootStackParamList } from '../navigation'

type Props = NativeStackScreenProps<RootStackParamList, 'Watch'>

const SPEEDS = [1, 1.25, 1.5, 2] as const

/**
 * One media, one player.
 *
 * The preview and the fullscreen controls are two layouts over the same
 * `VideoView`: entering fullscreen locks the orientation and swaps the overlay,
 * it does not navigate, so the decoder is not recreated, the position does not
 * reset, and there is never a second active player.
 */
export function WatchScreen({ route, navigation }: Props) {
  const { connection, prefs, theme, updatePrefs } = useApp()
  const { account, nav, setPreference, safeBoot } = useExtensions()
  const ui = useOptionalInterface()
  const flowPlayer = safeBoot ? undefined : ui?.view.flow?.watch
  const leave = useCallback((target: FlowTarget) => {
    if (!navigation.isFocused()) return
    if (target === 'start') navigation.popToTop()
    else navigation.goBack()
  }, [navigation])
  const finish = useCallback(() => {
    if (flowPlayer) leave(flowPlayer.ended)
  }, [flowPlayer, leave])
  const [currentId, setCurrentId] = useState(route.params.id)
  const [queue] = useState<number[] | undefined>(route.params.queue)
  const [episodes, setEpisodes] = useState<Media[]>([])
  const [detail, setDetail] = useState<MediaDetail | null>(null)
  const [state, setState] = useState<MediaState | null>(null)
  // Which media the fetched state belongs to. Without this, switching episodes
  // could hand the previous episode's position to the new player as startAt.
  const [stateForId, setStateForId] = useState<number | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [compatible, setCompatible] = useState(prefs.compatible)
  const [fullscreen, setFullscreen] = useState(route.params.fullscreen === true)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [retryToken, setRetryToken] = useState(0)

  const playback = usePlayback(connection, currentId, compatible)
  const [queueIndex, setQueueIndex] = useState(0)
  const { onFirstFrame } = useHistoryRecorder(connection, detail?.id === currentId ? detail : null, detail?.series_id ?? null, queueIndex)
  const episodesEnabled = !flowPlayer && Object.values(account.installed).some(item => item.capabilities?.includes('series.read') && item.document.endPolicy)
  const startedAt = useRef(route.params.startAt ?? 0)

  useEffect(() => {
    if (!connection) return
    let active = true
    setLoadError(null)
    void Promise.all([fetchMediaDetail(connection, currentId), fetchState(connection, currentId).catch(() => null)])
      .then(([nextDetail, nextState]) => {
        if (!active) return
        setDetail(nextDetail)
        setState(nextState)
        setStateForId(currentId)
      })
      .catch(cause => {
        if (active) setLoadError(cause instanceof Error ? cause.message : t('watch.loadError'))
      })
    return () => {
      active = false
    }
  }, [connection, currentId])

  useEffect(() => {
    if (!connection || !episodesEnabled || queue || !detail?.series_id) {
      setEpisodes([])
      return
    }
    let active = true
    fetchSeriesDetail(connection, detail.series_id)
      .then(next => {
        if (active) setEpisodes(next.episodes)
      })
      .catch(() => {
        if (active) setEpisodes([])
      })
    return () => {
      active = false
    }
  }, [connection, detail?.series_id, episodesEnabled, queue])

  useEffect(() => {
    if (!prefs.keepAwake) return
    void activateKeepAwakeAsync().catch(() => {})
    return () => {
      void deactivateKeepAwake().catch(() => {})
    }
  }, [prefs.keepAwake])

  useEffect(() => {
    if (fullscreen) void lockLandscape()
    else void lockPortrait()
  }, [fullscreen])
  // Hardware back has to unwrap the player the way the contract orders it:
  // sheet first, then full screen, and only then the screen itself. Without
  // this the system pops the whole screen and full screen disappears with it.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sheetOpen) {
        setSheetOpen(false)
        return true
      }
      if (flowPlayer) {
        leave(flowPlayer.back)
        return true
      }
      if (fullscreen) {
        void lockPortrait()
        setFullscreen(false)
        return true
      }
      return false
    })
    return () => subscription.remove()
  }, [fullscreen, sheetOpen, flowPlayer, leave])

  useEffect(() => () => {
    void lockPortrait()
  }, [])

  const currentIndex = episodes.findIndex(item => item.id === currentId)
  const nextId = queue ? queue[queueIndex + 1] ?? null : currentIndex >= 0 ? episodes[currentIndex + 1]?.id ?? null : null
  const policy = queue ? 'nextEpisode' : account.endPolicy ?? nav.endPolicy?.default ?? (prefs.autoNext ? 'nextEpisode' : 'pause')

  const title =
    detail?.series_title ??
    detail?.metadata?.title ??
    detail?.title ??
    detail?.filename ??
    t('watch.loading')
  const subtitle =
    currentIndex >= 0
      ? `${t('library.episode', { number: episodes[currentIndex]?.episode ?? currentIndex + 1 })} · ${episodes.length}`
      : undefined

  const uri =
    playback.forId === currentId ? playbackUri(connection!, playback.playback) : null

  const saveProgress = useCallback(
    (mediaId: number, position: number, duration: number) => {
      if (!connection) return
      void saveState(connection, mediaId, { position, duration }).catch(() => {})
    },
    [connection],
  )

  const goNext = useCallback(() => {
    if (!nextId) return
    startedAt.current = 0
    if (queue) setQueueIndex(index => index + 1)
    setCurrentId(nextId)
  }, [nextId, queue])

  const openEpisode = useCallback((episode: Media) => {
    startedAt.current = 0
    setCurrentId(episode.id)
    setSheetOpen(false)
    // The sheet is shown in portrait; after choosing, the fullscreen player
    // returns to landscape.
    if (fullscreen) void lockLandscape()
  }, [fullscreen])

  if (!connection) return null

  return (
    <View style={styles.root}>
      <StatusBar style="light" hidden={fullscreen} />
      {uri && stateForId === currentId ? (
        <WatchPlayer
          key={`${uri}#${queueIndex}#${retryToken}`}
          connection={connection}
          mediaId={currentId}
          uri={uri}
          title={title}
          subtitle={subtitle}
          theme={theme}
          accent={theme.accent}
          startAt={
            startedAt.current ||
            (queue ? 0 : stateForId === currentId && state && !(state.duration > 0 && state.position >= state.duration * 0.92) ? state.position : 0) ||
            0
          }
          initialMuted={prefs.watchMuted}
          initialVolume={prefs.watchVolume}
          onVolumeChange={value => updatePrefs({ watchVolume: value })}
          onMutedChange={value => updatePrefs({ watchMuted: value })}
          policy={policy}
          nextId={nextId}
          hasEpisodes={episodes.length > 0}
          fullscreen={fullscreen}
          onToggleFullscreen={() => {
            if (fullscreen) void lockPortrait()
            setFullscreen(value => !value)
          }}
          onSave={saveProgress}
          onFirstFrame={onFirstFrame}
          onNext={goNext}
          onOpenEpisodes={() => {
            setSheetOpen(true)
          }}
          onEndedCycle={endLabel(policy)}
          onRetry={() => {
            playback.retry()
            setRetryToken(value => value + 1)
          }}
          flowControls={flowPlayer?.controls}
          onFlowEnd={flowPlayer ? finish : undefined}
          onBack={() => {
            if (flowPlayer) return leave(flowPlayer.back)
            if (fullscreen) {
              void lockPortrait()
              setFullscreen(false)
              return
            }
            navigation.goBack()
          }}
        />
      ) : (
        <View style={styles.status}>
          <Pressable onPress={() => flowPlayer ? leave(flowPlayer.back) : navigation.goBack()} style={styles.back}>
            <ChevronLeft color={media.white} size={20} />
            <Text variant="small" tone="white">
              {t('watch.back')}
            </Text>
          </Pressable>
          <View style={styles.statusBody}>
            {playback.status === 'failed' ? (
              <Text variant="title" tone="white" style={styles.centerText}>
                {t('watch.failed')}
              </Text>
            ) : (
              <ActivityIndicator color={theme.accent} />
            )}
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
            {playback.needsAuthorization ? (
              <Text variant="small" tone="muted" style={styles.centerText}>
                {t('player.authorizeOriginalHint')}
              </Text>
            ) : null}
            {playback.status === 'failed' ? (
              <View style={styles.statusActions}>
                {playback.needsAuthorization ? (
                  <Button
                    title={t('player.authorizeOriginal')}
                    variant="secondary"
                    full={false}
                    onPress={playback.authorizeOriginal}
                  />
                ) : null}
                <Button title={t('common.retry')} variant="secondary" full={false} onPress={playback.retry} />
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

      <EpisodeSheet
        visible={sheetOpen}
        seriesTitle={detail?.series_title ?? title}
        episodes={episodes}
        currentId={currentId}
        endPolicy={policy}
        onSelect={openEpisode}
        onEndPolicy={() => {
          const order = ['nextEpisode', 'nextWork', 'loop', 'pause']
          const index = order.indexOf(policy)
          const next = order[(index + 1) % order.length] as string
          void setPreference({ endPolicy: next })
        }}
        onClose={() => {
          setSheetOpen(false)
          if (fullscreen) void lockLandscape()
        }}
      />
    </View>
  )
}

function WatchPlayer({
  connection,
  mediaId,
  uri,
  title,
  subtitle,
  theme,
  accent,
  startAt,
  initialMuted,
  initialVolume,
  onVolumeChange,
  onMutedChange,
  policy,
  nextId,
  hasEpisodes,
  fullscreen,
  onToggleFullscreen,
  onSave,
  onFirstFrame,
  onNext,
  onOpenEpisodes,
  onEndedCycle,
  flowControls,
  onFlowEnd,
  onBack,
  onRetry,
}: {
  connection: Parameters<typeof authHeaders>[0]
  mediaId: number
  uri: string
  title: string
  subtitle?: string
  theme: ReturnType<typeof useApp>['theme']
  accent: string
  startAt: number
  initialMuted: boolean
  initialVolume: number
  onVolumeChange: (value: number) => void
  onMutedChange: (value: boolean) => void
  policy: string
  nextId: number | null
  hasEpisodes: boolean
  fullscreen: boolean
  onToggleFullscreen: () => void
  onSave: (mediaId: number, position: number, duration: number) => void
  onFirstFrame: (position: number) => void
  onNext: () => void
  onOpenEpisodes: () => void
  onEndedCycle: string
  flowControls?: FlowControl[]
  onFlowEnd?: () => void
  onBack: () => void
  onRetry: () => void
}) {
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(initialMuted)
  const [volume, setVolume] = useState(initialVolume)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [failed, setFailed] = useState(false)
  const [ended, setEnded] = useState(false)
  const [controls, setControls] = useState(true)
  const [audioTracks, setAudioTracks] = useState<{ id: string; label: string }[]>([])
  const [audioLabel, setAudioLabel] = useState('')
  const [audioIndex, setAudioIndex] = useState(0)
  const trackCount = useRef(0)
  const [barWidth, setBarWidth] = useState(1)
  const [dragging, setDragging] = useState(false)
  const appliedStart = useRef(false)
  const lastPosition = useRef(0)
  const lastDuration = useRef(0)
  const lastSavedAt = useRef(0)
  const endedRef = useRef(false)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const player = useVideoPlayer({ uri, headers: authHeaders(connection) }, created => {
    created.loop = false
    created.muted = initialMuted
  })

  const poke = useCallback(() => {
    setControls(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      if (!dragging) setControls(false)
    }, 3200)
  }, [dragging])

  useEffect(() => {
    poke()
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
    }
  }, [poke])

  useEffect(() => {
    player.muted = muted
  }, [muted, player])
  useEffect(() => {
    player.volume = Math.min(1, Math.max(0, volume))
  }, [player, volume])
  useEffect(() => {
    player.playbackRate = speed
  }, [player, speed])
  useEffect(() => {
    if (paused) player.pause()
    else player.play()
  }, [paused, player])

  useEffect(() => {
    const timer = setInterval(() => {
      if (dragging) return
      const nextPosition = player.currentTime ?? 0
      const nextDuration = player.duration ?? 0
      setPosition(nextPosition)
      lastPosition.current = nextPosition
      if (nextDuration > 0) {
        setDuration(nextDuration)
        lastDuration.current = nextDuration
      }
      if (nextDuration > 0 && Math.abs(nextPosition - lastSavedAt.current) >= 5) {
        lastSavedAt.current = nextPosition
        onSave(mediaId, nextPosition, nextDuration)
      }
      if (player.status === 'error') setFailed(true)
      // Audio tracks only show up after the file is open, so the label and the
      // button are refreshed from the same tick that drives the progress bar.
      const tracks = player.availableAudioTracks
      if (tracks.length !== trackCount.current) {
        trackCount.current = tracks.length
        setAudioTracks(tracks.map((track, position) => ({ id: String(position), label: trackLabel(track) })))
        const current = player.audioTrack
        const index = current ? tracks.findIndex(track => track.id === current.id) : 0
        const safe = index >= 0 ? index : 0
        setAudioIndex(safe)
        setAudioLabel(trackLabel(tracks[safe] ?? tracks[0]))
      }
    }, 400)
    return () => clearInterval(timer)
  }, [dragging, mediaId, nextId, onFirstFrame, onNext, onSave, player, policy])

  useEffect(() => {
    const listener = player.addListener('playToEnd', () => {
      if (endedRef.current) return
      lastPosition.current = player.duration
      lastDuration.current = player.duration
      onSave(mediaId, player.duration, player.duration)
        endedRef.current = true
        setEnded(true)
        if (onFlowEnd) {
          onFlowEnd()
          return
        }
        // One table for both players: next episode is only "next" inside a
        // show; the classic player has no next-work target, so nextWork ends
        // on the finished card instead of silently advancing an episode.
        const action = decideOnEnd(policy as EndPolicy, {
          hasNextEpisode: nextId != null,
          hasNextWork: false,
        })
        if (action === 'loop') {
          player.currentTime = 0
          setPosition(0)
          endedRef.current = false
          setEnded(false)
          player.play()
        } else if (action === 'nextEpisode') {
          onNext()
        } else {
          setPaused(true)
        }
    })
    return () => listener.remove()
  }, [mediaId, player, policy, nextId, onNext, onSave, onFlowEnd])

  useEffect(() => {
    if (appliedStart.current || startAt <= 0 || duration <= 0) return
    const target = Math.min(startAt, Math.max(0, duration - 5))
    player.currentTime = target
    setPosition(target)
    appliedStart.current = true
  }, [duration, player, startAt])

  useEffect(
    () => () => {
      if (lastPosition.current > 0) onSave(mediaId, lastPosition.current, lastDuration.current)
    },
    [mediaId, onSave],
  )

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') return
      setPaused(true)
      if (lastPosition.current > 0) onSave(mediaId, lastPosition.current, lastDuration.current)
    })
    return () => subscription.remove()
  }, [mediaId, onSave])

  const seek = (ratio: number) => {
    if (duration <= 0) return
    const next = Math.max(0, Math.min(1, ratio)) * duration
    appliedStart.current = true
    lastPosition.current = next
    player.currentTime = next
    setPosition(next)
    endedRef.current = false
    setEnded(false)
  }

  const togglePause = () => {
    setPaused(value => !value)
    poke()
  }

  return (
    <View style={styles.root}>
      <VideoView
        player={player}
        onFirstFrameRender={() => onFirstFrame(player.currentTime)}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused ? t('watch.play') : t('watch.pause')}
        onPress={() => {
          if (fullscreen && controls) setControls(false)
          else if (!controls) poke()
          else togglePause()
        }}
        style={StyleSheet.absoluteFill}
      />

      {failed ? (
        <View style={styles.centerCard}>
          <Text variant="title" tone="white">
            {t('watch.decoderFailed')}
          </Text>
          <Text variant="small" tone="muted">
            {t('watch.decoderHint')}
          </Text>
          {/* A dead stream used to be a dead end: the only way out was to leave
              the player and come back. Ask the server for the plan again and
              rebuild the view instead. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.retry')}
            onPress={onRetry}
            style={[styles.retry, { backgroundColor: theme.accent }]}
          >
            <Text variant="small" tone="white">
              {t('common.retry')}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {controls || paused ? (
        <>
          <View style={[styles.top, { paddingTop: (fullscreen ? 10 : insets.top) + 8 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('watch.back')}
              onPress={onBack}
              style={styles.round}
            >
              <ChevronLeft color={media.white} size={20} />
            </Pressable>
            <View style={styles.titleBlock}>
              <Text variant="small" tone="white" numberOfLines={1} style={styles.topTitle}>
                {title}
              </Text>
              {subtitle ? (
                <Text variant="caption" tone="muted" numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {/* This used to be a dead control: it rendered a "more" glyph and did
                nothing, and TalkBack announced a bare "button". It opens the
                episode sheet, which is the only menu this player has. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('player.episodes')}
              onPress={onOpenEpisodes}
              hitSlop={6}
              style={styles.round}
            >
              <MoreHorizontal color={media.white} size={20} />
            </Pressable>
          </View>

          {paused && !ended && !failed ? (
            <View style={styles.centerIcon} pointerEvents="none">
              <Play color={media.white} size={54} fill={media.veilSoft} />
            </View>
          ) : null}

          {ended ? (
            <View style={styles.centerCard}>
              <Text variant="title" tone="white">
                {t('watch.finished')}
              </Text>
              <View style={styles.statusActions}>
                <Button title={t('watch.playAgain')} variant="secondary" full={false} onPress={() => { seek(0); setPaused(false); player.play() }} />
                {nextId ? <Button title={t('watch.next')} full={false} onPress={onNext} /> : null}
              </View>
            </View>
          ) : null}

          <View
            style={[
              styles.bottom,
              fullscreen
                ? { paddingBottom: 14, paddingHorizontal: 26 }
                : { paddingBottom: insets.bottom + 14 },
            ]}
          >
            <View style={styles.timeRow}>
              <Text variant="caption" tone="white" style={styles.time}>
                {formatDuration(position)}
              </Text>
              <View
                onLayout={event => setBarWidth(Math.max(1, event.nativeEvent.layout.width))}
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderGrant={event => {
                  setDragging(true)
                  poke()
                  seek(event.nativeEvent.locationX / barWidth)
                }}
                onResponderMove={event => seek(event.nativeEvent.locationX / barWidth)}
                onResponderRelease={() => {
                  setDragging(false)
                  poke()
                }}
                onResponderTerminate={() => setDragging(false)}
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
              <Text variant="caption" tone="white" style={styles.time}>
                {formatDuration(duration)}
              </Text>
            </View>

            <View style={styles.row}>
              {(flowControls ?? ['toggle']).map(control => control === 'toggle' ? (
              <Control key={control}
                label={paused ? t('watch.play') : t('watch.pause')}
                onPress={togglePause}
              >
                {paused ? (
                  <Play color={media.white} size={24} fill={media.white} />
                ) : (
                  <Pause color={media.white} size={24} fill={media.white} />
                )}
              </Control>
              ) : (
                <Control key={control} label={control === 'rewind' ? '−10 s' : '+10 s'}
                  onPress={() => { if (duration > 0) seek((position + (control === 'rewind' ? -10 : 10)) / duration) }}>
                  <Text tone="white">{control === 'rewind' ? '−10' : '+10'}</Text>
                </Control>
              ))}
              {nextId ? (
                <Control label={t('player.next')} onPress={onNext}>
                  <SkipForward color={media.white} size={23} fill={media.white} />
                </Control>
              ) : null}
              <View style={styles.grow} />
              {audioTracks.length > 1 ? (
                <Control
                  label={t('player.audio')}
                  onPress={() => {
                    const tracks = player.availableAudioTracks
                    if (tracks.length < 2) return
                    const nextIndex = (audioIndex + 1) % tracks.length
                    const next = tracks[nextIndex]
                    if (!next) return
                    setAudioIndex(nextIndex)
                    player.audioTrack = next
                    setAudioLabel(trackLabel(next))
                    poke()
                  }}
                >
                  <AudioLines color={media.white} size={20} />
                  <Text variant="caption" tone="white" style={styles.speedLabel}>
                    {audioLabel}
                  </Text>
                </Control>
              ) : null}
              {fullscreen ? (
                <>
                  <Control
                    label={t('player.speed')}
                    onPress={() => {
                      const index = SPEEDS.indexOf(speed as (typeof SPEEDS)[number])
                      setSpeed(SPEEDS[(index + 1) % SPEEDS.length] as number)
                      poke()
                    }}
                  >
                    <Gauge color={media.white} size={20} />
                    <Text variant="caption" tone="white" style={styles.speedLabel}>
                      {speed}×
                    </Text>
                  </Control>
                  {hasEpisodes ? (
                    <Control label={t('player.episodes')} onPress={onOpenEpisodes}>
                      <ListVideo color={media.white} size={22} />
                      <Text variant="caption" tone="white" style={styles.speedLabel}>
                        {t('player.episodes')}
                      </Text>
                    </Control>
                  ) : null}
                </>
              ) : null}
              <View style={styles.volumeGroup}>
                <Control
                  label={muted ? t('watch.unmute') : t('watch.mute')}
                  onPress={() => {
                    setMuted(value => {
                      onMutedChange(!value)
                      return !value
                    })
                  }}
                >
                  {muted || volume === 0 ? (
                    <VolumeX color={media.white} size={21} />
                  ) : (
                    <Volume2 color={media.white} size={21} />
                  )}
                </Control>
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
                    poke()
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
              <Control
                label={fullscreen ? t('player.exitFullscreen') : t('watch.fullscreen')}
                onPress={onToggleFullscreen}
              >
                {fullscreen ? (
                  <Minimize color={media.white} size={20} />
                ) : (
                  <Maximize color={media.white} size={20} />
                )}
              </Control>
            </View>
            {!fullscreen ? (
              <Text variant="caption" tone="faint" style={styles.policyHint}>
                {onEndedCycle}
              </Text>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  )
}

/**
 * Short label for an audio track: the file's own title, else its language tag,
 * else the stream index. Kept to five characters so the transport row keeps its
 * rhythm (the speed chip uses the same slot).
 */
function trackLabel(track: { title?: string | null; language?: string | null } | null | undefined): string {
  if (!track) return '—'
  const raw = track.title?.trim() || track.language?.trim() || ''
  if (!raw) return '—'
  return raw.length > 6 ? raw.slice(0, 6) : raw.toUpperCase()
}
function Control({
  label,
  onPress,
  children,
}: {
  label: string
  onPress: () => void
  children: React.ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.control}
    >
      {children}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: media.void },
  status: { flex: 1, paddingHorizontal: space.xl },
  back: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: space.md, paddingTop: 48 },
  statusBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md },
  statusActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm },
  centerText: { textAlign: 'center' },
  centerCard: {
    position: 'absolute',
    top: '38%',
    right: space.xl,
    left: space.xl,
    alignItems: 'center',
    gap: space.md,
  },
  centerIcon: { position: 'absolute', top: '44%', right: 0, left: 0, alignItems: 'center' },
  retry: {
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    minHeight: 44,
    justifyContent: 'center',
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
  titleBlock: { flex: 1, gap: 1 },
  topTitle: { fontWeight: '600' },
  round: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: media.veil,
  },
  bottom: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
  },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  seekHit: { flex: 1, paddingVertical: 10 },
  track: { height: 3, overflow: 'hidden', borderRadius: 2, backgroundColor: media.controlStrong },
  fill: { height: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  control: {
    minWidth: 40,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  speedLabel: { fontWeight: '600' },
  time: { fontVariant: ['tabular-nums'] },
  grow: { flex: 1 },
  volumeGroup: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  volumeTrack: {
    width: 84,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: media.controlStrong,
  },
  volumeFill: { height: '100%', borderRadius: 2 },
  policyHint: { alignSelf: 'flex-end', fontSize: type.tiny },
})

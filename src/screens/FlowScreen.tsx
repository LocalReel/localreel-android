import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Animated,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { LinearGradient } from 'expo-linear-gradient'
import { useVideoPlayer, VideoView } from 'expo-video'
import {
  Bookmark,
  Heart,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react-native'

import { authHeaders, fetchFeed, saveState, thumbnailUrl, type Connection } from '../api'
import { useApp } from '../AppContext'
import { pageIndexAt } from '../flow'
import { prefetchPlayback, usePlayback, playbackUri } from '../playback'
import { Text } from '../components/Text'
import { formatDuration } from '../format'
import { t } from '../i18n'
import { media, radius, space, type Theme } from '../theme'
import type { FeedItem } from '../types'

/**
 * The full-screen feed.
 *
 * One card per slide; only the active slide and its immediate neighbours mount
 * a player. Swipe up/down, tap to pause, double-tap to like, hold the right
 * third for 2×, drag the bottom bar to seek. The gestures follow TikLocal's
 * Flow; the visual language is LocalReel's.
 */
const PAGE = 60

export function FlowScreen() {
  const { connection, prefs, theme, updatePrefs } = useApp()
  const insets = useSafeAreaInsets()
  const focused = useIsFocused()
  const { height: windowHeight } = useWindowDimensions()
  const [items, setItems] = useState<FeedItem[]>([])
  const [active, setActive] = useState(0)
  const [height, setHeight] = useState(windowHeight)
  const [loading, setLoading] = useState(true)
  // What the server says the library holds, so the counter can show it.
  const [total, setTotal] = useState(0)
  const paging = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [muted, setMuted] = useState(prefs.feedMuted)
  const [states, setStates] = useState<
    Record<number, { liked: boolean; favorite: boolean }>
  >({})

  // Read by the stable callbacks below, so a re-render does not hand every card
  // a new function and force it to paint again mid-swipe.
  const itemsRef = useRef(items)
  itemsRef.current = items
  const statesRef = useRef(states)
  statesRef.current = states
  const heightRef = useRef(height)
  heightRef.current = height

  useEffect(() => {
    if (!focused) return
    void activateKeepAwakeAsync().catch(() => {})
    return () => {
      void deactivateKeepAwake().catch(() => {})
    }
  }, [focused])

  const load = useCallback(async () => {
    if (!connection) return
    setLoading(true)
    try {
      const page = await fetchFeed(connection, PAGE, 0)
      setItems(page.items)
      setTotal(page.total)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('flow.playError'))
    } finally {
      setLoading(false)
    }
  }, [connection])

  const loadMore = useCallback(async () => {
    if (!connection || paging.current) return
    if (items.length >= total) return
    paging.current = true
    try {
      const page = await fetchFeed(connection, PAGE, items.length)
      setItems(current => {
        const seen = new Set(current.map(item => item.id))
        return [...current, ...page.items.filter(item => !seen.has(item.id))]
      })
      setTotal(page.total)
    } catch {
      // A page that fails is not worth interrupting playback for; the next
      // swipe tries again.
    } finally {
      paging.current = false
    }
  }, [connection, items.length, total])

  // A few clips of runway, so the end of the list is never reached.
  useEffect(() => {
    if (items.length > 0 && active >= items.length - 3) void loadMore()
  }, [active, items.length, loadMore])

  useEffect(() => {
    void load()
  }, [load])

  const toggle = useCallback(
    (id: number, key: 'liked' | 'favorite') => {
      if (!connection) return
      const item = itemsRef.current.find(entry => entry.id === id)
      if (!item) return
      const current = statesRef.current[id] ?? {
        liked: item.liked,
        favorite: item.favorite,
      }
      const next = { ...current, [key]: !current[key] }
      setStates(all => ({ ...all, [id]: next }))
      void saveState(connection, id, { [key]: next[key] }).catch(() => {
        setStates(all => ({ ...all, [id]: current }))
      })
    },
    [connection],
  )

  // One function for every card's heart and one for every bookmark; the card
  // passes its own id. New closures per card would defeat the memo and re-render
  // the whole window whenever one thing is liked.
  const like = useCallback((id: number) => toggle(id, 'liked'), [toggle])
  const saveFavorite = useCallback((id: number) => toggle(id, 'favorite'), [toggle])

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.height)
    if (next > 0 && next !== height) setHeight(next)
  }

  // A card becomes the active one when the scroll has settled, never while a
  // finger is still on the glass: mounting a player, asking the server how to
  // play, and re-rendering the window all in the middle of the gesture is what
  // made the feed feel sticky.
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clearSettleTimer = useCallback(() => {
    if (settleTimer.current) {
      clearTimeout(settleTimer.current)
      settleTimer.current = null
    }
  }, [])

  const settleAt = useCallback((offsetY: number) => {
    const next = pageIndexAt(offsetY, heightRef.current)
    setActive(current => (current === next ? current : next))
  }, [])

  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      clearSettleTimer()
      settleAt(event.nativeEvent.contentOffset.y)
    },
    [clearSettleTimer, settleAt],
  )

  // A release with no momentum (a slow drag that ends on the page) still has to
  // become active; the pager snaps to the nearest page either way, so the offset
  // at release already names the card.
  const onScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      clearSettleTimer()
      const offsetY = event.nativeEvent.contentOffset.y
      settleTimer.current = setTimeout(() => {
        settleTimer.current = null
        settleAt(offsetY)
      }, 260)
    },
    [clearSettleTimer, settleAt],
  )

  const onMomentumScrollBegin = useCallback(() => {
    clearSettleTimer()
  }, [clearSettleTimer])

  useEffect(() => clearSettleTimer, [clearSettleTimer])

  // The next clip's playback answer is fetched while the current one plays, so
  // the card that becomes active has nothing to wait for.
  useEffect(() => {
    if (!connection) return
    const next = items[active + 1]
    if (next) prefetchPlayback(connection, next.id, prefs.compatible)
  }, [active, connection, items, prefs.compatible])

  if (!connection) return null

  return (
    <View style={styles.root} onLayout={onLayout}>
      {focused ? <StatusBar style={theme.isDark ? 'light' : 'dark'} /> : null}
      <FlatList
        data={items}
        keyExtractor={item => String(item.id)}
        pagingEnabled
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_data, index) => ({
          index,
          length: height,
          offset: height * index,
        })}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        updateCellsBatchingPeriod={50}
        removeClippedSubviews
        windowSize={3}
        onMomentumScrollBegin={onMomentumScrollBegin}
        onMomentumScrollEnd={onMomentumScrollEnd}
        onScrollEndDrag={onScrollEndDrag}
        renderItem={({ item, index }) => (
          <FlowCard
            connection={connection}
            item={item}
            active={index === active && focused}
            height={height}
            muted={muted}
            theme={theme}
            compatible={prefs.compatible}
            liked={states[item.id]?.liked ?? item.liked}
            favorite={states[item.id]?.favorite ?? item.favorite}
            onLike={like}
            onFavorite={saveFavorite}
          />
        )}
      />

      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <View style={styles.brand}>
          <View style={[styles.brandBar, { backgroundColor: theme.accent }]} />
          <Text variant="kicker" tone="white">
            FLOW
          </Text>
        </View>
        <View style={styles.topRight}>
          <Text variant="caption" tone="white" style={styles.counter}>
            {items.length > 0 ? `${active + 1} / ${total || items.length}` : '—'}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={muted ? t('flow.unmuteFeed') : t('flow.muteFeed')}
            onPress={() => {
              const next = !muted
              setMuted(next)
              updatePrefs({ feedMuted: next })
            }}
            style={[styles.roundButton, { backgroundColor: theme.scrim }]}
          >
            {muted ? (
              <VolumeX color={media.white} size={17} />
            ) : (
              <Volume2 color={media.white} size={17} />
            )}
          </Pressable>
        </View>
      </View>

      {!loading && items.length === 0 ? (
        <View style={styles.empty}>
          <Text variant="title" tone="white">
            Flow is empty
          </Text>
          <Text variant="small" tone="muted" style={styles.emptyBody}>
            {error ?? t('flow.emptyBody')}
          </Text>
          <Pressable onPress={() => void load()} style={[styles.retry, { borderColor: theme.accent }]}>
            <Text variant="caption" tone="accent">
              Try again
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

const FlowCard = memo(function FlowCard({
  connection,
  item,
  active,
  height,
  muted,
  theme,
  compatible,
  liked,
  favorite,
  onLike,
  onFavorite,
}: {
  connection: Connection
  item: FeedItem
  active: boolean
  height: number
  muted: boolean
  theme: Theme
  compatible: boolean
  liked: boolean
  favorite: boolean
  onLike: (id: number) => void
  onFavorite: (id: number) => void
}) {
  const poster = thumbnailUrl(connection, item.thumbnail_path)

  return (
    <View style={{ height, backgroundColor: media.void }}>
      {poster ? (
        <Image
          source={{ uri: poster, headers: authHeaders(connection) }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          blurRadius={22}
          // Android fades a decoded bitmap in over 300 ms by default, which reads
          // as the swipe stalling when a card's poster arrives late.
          fadeDuration={0}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: media.veilSoft }]} />

      {active ? (
        <ActiveFlow
          connection={connection}
          item={item}
          muted={muted}
          poster={poster}
          theme={theme}
          compatible={compatible}
          liked={liked}
          favorite={favorite}
          onLike={onLike}
          onFavorite={onFavorite}
        />
      ) : (
        <FlowPoster poster={poster} connection={connection} />
      )}
    </View>
  )
})

/**
 * Only the visible card asks the server how to play and mounts a player.
 *
 * Preparing all sixty slides at once would queue a transcode for every file in
 * the feed the moment the tab opens; a neighbour is a nicety, not worth that.
 */
function ActiveFlow({
  connection,
  item,
  muted,
  poster,
  theme,
  compatible,
  liked,
  favorite,
  onLike,
  onFavorite,
}: {
  connection: Connection
  item: FeedItem
  muted: boolean
  poster: string | null
  theme: Theme
  compatible: boolean
  liked: boolean
  favorite: boolean
  onLike: (id: number) => void
  onFavorite: (id: number) => void
}) {
  const playback = usePlayback(connection, item.id, compatible)
  const uri = playback.forId === item.id ? playbackUri(connection, playback.playback) : null
  if (!uri) {
    return (
      <Pressable style={styles.loading} onPress={playback.retry}>
        <Text variant="caption" tone="white" style={styles.retryText}>
          {playback.error
            ? t('flow.cannotReach', { address: connection.baseUrl })
            : t('flow.preparing')}
        </Text>
        {playback.error ? (
          // Kept, small, for us: a person cannot act on it, but it is the only
          // clue when the address is right and something else is wrong.
          <Text variant="caption" tone="faint">
            {playback.error}
          </Text>
        ) : null}
        <Text variant="caption" tone="accent" style={styles.retryText}>
          {t('flow.retry')}
        </Text>
      </Pressable>
    )
  }
  return (
    <FlowVideo
      key={uri}
      uri={uri}
      headers={authHeaders(connection)}
      muted={muted}
      poster={poster}
      item={item}
      theme={theme}
      liked={liked}
      favorite={favorite}
      onLike={onLike}
      onFavorite={onFavorite}
    />
  )
}

function FlowPoster({
  poster,
  connection,
}: {
  poster: string | null
  connection: Connection
}) {
  if (!poster) return null
  return (
    <Image
      source={{ uri: poster, headers: authHeaders(connection) }}
      style={[StyleSheet.absoluteFill, { opacity: 0.55 }]}
      resizeMode="contain"
      fadeDuration={0}
    />
  )
}

function FlowVideo({
  uri,
  headers,
  muted,
  poster,
  item,
  theme,
  liked,
  favorite,
  onLike,
  onFavorite,
}: {
  uri: string
  headers: Record<string, string>
  muted: boolean
  poster: string | null
  item: FeedItem
  theme: Theme
  liked: boolean
  favorite: boolean
  onLike: (id: number) => void
  onFavorite: (id: number) => void
}) {
  const [paused, setPaused] = useState(false)
  const [rate, setRate] = useState(1)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(item.duration)
  const [burst, setBurst] = useState(0)
  const [failed, setFailed] = useState(false)
  const [barWidth, setBarWidth] = useState(1)
  const lastTap = useRef(0)
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const player = useVideoPlayer({ uri, headers }, created => {
    created.loop = true
    created.muted = muted
  })

  useEffect(() => {
    player.muted = muted
  }, [muted, player])

  useEffect(() => {
    player.playbackRate = rate
  }, [player, rate])

  useEffect(() => {
    if (paused) player.pause()
    else player.play()
  }, [paused, player])

  useEffect(() => {
    const timer = setInterval(() => {
      setPosition(player.currentTime ?? 0)
      const nextDuration = player.duration ?? 0
      if (nextDuration > 0) setDuration(nextDuration)
      if (player.status === 'error') setFailed(true)
    }, 500)
    return () => clearInterval(timer)
  }, [player])

  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current)
  }, [])

  const togglePause = () => {
    const now = Date.now()
    if (now - lastTap.current < 300) {
      lastTap.current = 0
      if (tapTimer.current) clearTimeout(tapTimer.current)
      onLike(item.id)
      setBurst(value => value + 1)
      return
    }
    lastTap.current = now
    tapTimer.current = setTimeout(() => {
      tapTimer.current = null
      if (lastTap.current === now) setPaused(value => !value)
    }, 260)
  }

  const seek = (ratio: number) => {
    const next = Math.max(0, Math.min(1, ratio)) * (duration || item.duration)
    player.currentTime = next
    setPosition(next)
  }

  // On a landscape/tablet window there is no tall right edge to hang a rail on:
  // bottom-aligning two 56pt actions with a three-line caption pushed the heart
  // to the top of the screen. Wide windows put the same two actions in a row
  // under the caption instead, where they stay beside what they act on.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions()
  const wide = windowWidth > windowHeight

  const actions = (
    <>
      <RailAction
        selected={liked}
        onPress={() => onLike(item.id)}
        label={t(liked ? 'flow.liked' : 'flow.like')}
        chip={wide}
      >
        <Heart
          color={liked ? theme.liked : media.white}
          size={27}
          fill={liked ? theme.liked : 'transparent'}
        />
      </RailAction>
      <RailAction
        selected={favorite}
        onPress={() => onFavorite(item.id)}
        label={t(favorite ? 'flow.saved' : 'flow.save')}
        chip={wide}
      >
        <Bookmark
          color={favorite ? theme.accent : media.white}
          size={25}
          fill={favorite ? theme.accent : 'transparent'}
        />
      </RailAction>
    </>
  )

  return (
    <View style={StyleSheet.absoluteFill}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused ? t('flow.play') : t('flow.pause')}
        onPress={togglePause}
        onLongPress={() => setRate(2)}
        onPressOut={() => setRate(1)}
        delayLongPress={420}
        style={StyleSheet.absoluteFill}
      />

      <LinearGradient
        colors={[media.veilHeavy, 'transparent', media.veilStrong]}
        locations={[0, 0.35, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {paused ? (
        <View style={styles.centerIcon} pointerEvents="none">
          <Play color={media.white} size={54} fill={media.veilSoft} />
        </View>
      ) : null}
      {rate > 1 ? (
        <View style={styles.rateBadge}>
          <Text variant="caption" tone="white" style={styles.rateText}>
            {t('flow.rate', { rate })}
          </Text>
        </View>
      ) : null}
      {failed ? (
        <View style={styles.loading}>
          <Text variant="caption" tone="white">
            {t('watch.decoderFailed')}
          </Text>
        </View>
      ) : null}
      {burst > 0 ? <HeartBurst key={burst} theme={theme} /> : null}

      <View style={[styles.bottom, { paddingBottom: 14 }]}>
        <View style={styles.info}>
          <Text variant="kicker" tone="accent">
            {item.series_title ? t('flow.episode') : t('flow.fromLibrary')}
          </Text>
          <Text variant="title" tone="white" numberOfLines={2} style={styles.title}>
            {item.series_title ?? item.title ?? item.filename}
          </Text>
          <Text variant="caption" tone="muted">
            {item.series_title && item.episode != null ? `${t('flow.episode')} ${item.episode} · ` : ''}
            {formatDuration(duration || item.duration)}
          </Text>
          {wide ? <View style={styles.actionRow}>{actions}</View> : null}
        </View>
        {wide ? null : <View style={styles.rail}>{actions}</View>}
      </View>

      <View style={styles.seekRow}>
        <Text variant="caption" tone="white" style={styles.time}>
          {formatDuration(position)}
        </Text>
        <View
          onLayout={event => setBarWidth(Math.max(1, event.nativeEvent.layout.width))}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={event => seek(event.nativeEvent.locationX / barWidth)}
          onResponderMove={event => seek(event.nativeEvent.locationX / barWidth)}
          style={styles.seekHit}
        >
          <View style={styles.seekTrack}>
            <View
              style={[
                styles.seekFill,
                {
                  width: `${Math.min(100, (position / Math.max(1, duration || item.duration)) * 100)}%`,
                  backgroundColor: theme.accent,
                },
              ]}
            />
          </View>
        </View>
        <Text variant="caption" tone="white" style={styles.time}>
          {formatDuration(duration || item.duration)}
        </Text>
      </View>
    </View>
  )
}

/**
 * One action in the rail on the right of a clip.
 *
 * No caption. The icon is the label, the fill says whether it is on, and the
 * press gives back a spring — that is the whole vocabulary, which is what the
 * short-video apps settled on. Text like "liked" used to sit under the heart,
 * so the block changed size when it was tapped and the icon jumped.
 */
function RailAction({
  selected,
  onPress,
  label,
  chip = false,
  children,
}: {
  selected: boolean
  onPress: () => void
  label: string
  chip?: boolean
  children: ReactNode
}) {
  const scale = useRef(new Animated.Value(1)).current

  const press = () => {
    scale.setValue(0.82)
    Animated.spring(scale, {
      toValue: 1,
      friction: 3,
      tension: 140,
      useNativeDriver: true,
    }).start()
    onPress()
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={press}
      style={[styles.action, chip ? styles.actionChip : null]}
    >
      <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>
    </Pressable>
  )
}

function HeartBurst({ theme }: { theme: Theme }) {
  const scale = useRef(new Animated.Value(0.4)).current
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1.15, useNativeDriver: true, friction: 4 }),
      Animated.timing(opacity, { toValue: 0, duration: 700, delay: 260, useNativeDriver: true }),
    ]).start()
  }, [opacity, scale])
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.burst, { opacity, transform: [{ scale }] }]}
    >
      <Heart color={theme.liked} size={96} fill={theme.liked} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: media.void },
  topBar: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandBar: { width: 4, height: 15, borderRadius: 2 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  counter: { fontVariant: ['tabular-nums'] },
  roundButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
  loading: {
    position: 'absolute',
    top: '45%',
    right: 0,
    left: 0,
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.xl,
  },
  retryText: { marginTop: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  emptyBody: { textAlign: 'center', maxWidth: 300, lineHeight: 20 },
  retry: { paddingHorizontal: space.lg, paddingVertical: 8, borderWidth: 1, borderRadius: radius.pill },
  centerIcon: { position: 'absolute', top: '44%', right: 0, left: 0, alignItems: 'center' },
  rateBadge: {
    position: 'absolute',
    top: 92,
    alignSelf: 'center',
    paddingHorizontal: space.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: media.veil,
  },
  rateText: { fontWeight: '700' },
  burst: { position: 'absolute', top: '38%', alignSelf: 'center' },
  bottom: {
    position: 'absolute',
    right: space.lg,
    bottom: 54,
    left: space.lg,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.lg,
  },
  info: { flex: 1, gap: 4 },
  title: { color: media.white },
  rail: { alignItems: 'center', gap: space.lg },
  /* The same two actions, laid out under the caption on a wide window. */
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm },
  action: { alignItems: 'center', justifyContent: 'center', width: 56, height: 56 },
  /* A wide window is short: the row uses 44pt chips so the caption stays clear
     of the top bar. */
  actionChip: { width: 44, height: 44, borderRadius: 22, backgroundColor: media.veil },
  seekRow: {
    position: 'absolute',
    right: space.lg,
    bottom: 16,
    left: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  seekHit: { flex: 1, paddingVertical: 10 },
  seekTrack: {
    height: 3,
    overflow: 'hidden',
    borderRadius: 2,
    backgroundColor: media.controlStrong,
  },
  seekFill: { height: '100%' },
  time: { fontVariant: ['tabular-nums'], minWidth: 38 },
})

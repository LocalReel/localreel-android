import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  BackHandler,
  Animated,
  FlatList,
  Image,
  Modal,
  ScrollView,
  PanResponder,
  Pressable,
  AppState,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useFocusEffect, useNavigation } from '@react-navigation/native'
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { StatusBar } from 'expo-status-bar'
import { LinearGradient } from 'expo-linear-gradient'
import { useVideoPlayer, VideoView } from 'expo-video'
import { lockLandscape, lockPortrait } from '../orientation'
import { LandscapeControls } from '../components/LandscapeControls'
import {
  Bookmark,
  Heart,
  Maximize,
  Menu,
  MoreHorizontal,
  Pause,
  Play,
  Search,
} from 'lucide-react-native'

import {
  authHeaders,
  fetchDiscovery,
  fetchFolders,
  fetchMedia,
  fetchState,
  fetchWorkEpisodes,
  fetchContinuePage,
  saveState,
  thumbnailUrl,
  type Connection,
  type LibraryFolder,
  type Work,
} from '../api'
import { useApp } from '../AppContext'
import { EpisodeSheet } from '../components/EpisodeSheet'
import { Text } from '../components/Text'
import { playbackFeatures } from '../extensions/navigation'
import { useExtensions } from '../extensions/context'
import { folderLabel } from '../extensions/data'
import { useHistoryRecorder } from '../extensions/history'
import { decideOnEnd, pageIndexAt, type EndPolicy } from '../flow'
import { formatDuration } from '../format'
import { playbackUri, prefetchPlayback, usePlayback } from '../playback'
import { t } from '../i18n'
import { useThumbnail } from '../useThumbnail'
import { media, radius, space, type } from '../theme'
import type { Media } from '../types'
import type { RootStackParamList } from '../navigation'

type Nav = NativeStackNavigationProp<RootStackParamList>

const PAGE = 12

/**
 * The immersive stage: one work per page.
 *
 * A landscape clip is shown whole, over a blurred copy of its own poster, with a
 * fullscreen entry under it; a portrait clip fills the screen. Swiping up moves
 * to the next work, down returns to the previous one, left and right change
 * episode inside the work.
 */
export function ImmersiveScreen({ initialMode = 'recommended' }: { initialMode?: 'recommended' | 'continue' }) {
  const { connection, prefs, theme, updatePrefs } = useApp()
  const { nav, account, setPreference } = useExtensions()
  const navigation = useNavigation<Nav>()
  const insets = useSafeAreaInsets()
  const { height: windowHeight, width: windowWidth } = useWindowDimensions()
  // The two tab labels are much longer in English; on a narrow phone with the
  // system font enlarged they used to run into the menu and the search icon.
  const compactHeader = windowWidth < 460
  // "Start page: Continue watching" opens this feed on the second segment.
  const [mode, setMode] = useState<'recommended' | 'continue'>(initialMode)
  const [items, setItems] = useState<Work[]>([])
  const [active, setActive] = useState(0)
  // The page height is the viewport height, and it has to come from the window
  // rather than from this view's own layout: measuring the root fed the list's
  // content height back into the page height, so after a rotation the pages were
  // laid out with the height the list had just produced (a few hundred px), and
  // the action rail and titles ended up pinned to the top of the screen.
  const [pageHeight, setPageHeight] = useState(windowHeight)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [episodes, setEpisodes] = useState<Media[]>([])
  // A left/right swipe on the stage changes episode without leaving the feed.
  // The feed page still represents one work, so the chosen episode is kept here
  // per work id and folded into the work the stage plays.
  const [episodeChoice, setEpisodeChoice] = useState<Record<string, number>>({})
  // The per-episode progress of a hand-picked episode. The work row only
  // carries the representative episode's state, so reusing that for a chosen
  // episode would open it at the previous episode's second and finish it
  // almost immediately.
  const [episodeStates, setEpisodeStates] = useState<
    Record<number, { position: number; finished: boolean }>
  >({})
  const [sheetOpen, setSheetOpen] = useState(false)
  // Fullscreen keeps the focused stage mounted. Navigating away releases it.
  const [feedFocused, setFeedFocused] = useState(true)
  const tabs = useNavigation<BottomTabNavigationProp<Record<string, undefined>>>()
  const [fullscreen, setFullscreen] = useState(false)
  const [selectedMedia, setSelectedMedia] = useState<Record<string, Media>>({})
  const positions = useRef(new Map<number, number>())
  const requestEpoch = useRef(0)
  const cursor = useRef<string | number | null>(null)
  const { docs } = useExtensions()
  const { shuffle, episodes: episodesEnabled, horizontal } = playbackFeatures(docs)
  useFocusEffect(useCallback(() => {
    setFeedFocused(true)
    return () => { setFeedFocused(false); setFullscreen(false) }
  }, []))
  useEffect(() => {
    if (!fullscreen) return
    tabs.setOptions({ tabBarStyle: { display: 'none' } })
    void lockLandscape()
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setFullscreen(false)
      return true
    })
    return () => {
      back.remove()
      tabs.setOptions({ tabBarStyle: undefined })
      void lockPortrait()
    }
  }, [fullscreen, tabs])
  // The folder scope ("全部" = undefined) and the two header sheets that pick it
  // or search the library. They used to be Pressables with no handler at all.
  const [scope, setScope] = useState<string | undefined>(undefined)
  const [scopeOpen, setScopeOpen] = useState(false)
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Media[]>([])
  const seed = useRef(Math.floor(Math.random() * 2 ** 31))
  const paging = useRef(false)
  const exhausted = useRef(false)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const heightRef = useRef(pageHeight)
  heightRef.current = pageHeight
  const listRef = useRef<FlatList<Work>>(null)

  // A resize (rotation, a different display size, a font-driven relayout) changes
  // the page height while the scroll offset stays where it was, so the list ends
  // up showing the middle of a page: the action rail and the title drift to the
  // top. Re-anchor to the page the user is on whenever the height changes.
  const activeRef = useRef(active)
  activeRef.current = active
  const anchorPage = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: activeRef.current * heightRef.current, animated: false })
  }, [])
  const resizing = useRef(false)
  useEffect(() => {
    // Android can clamp a scroll command to the *old* content height until the
    // layout transaction finishes. Re-anchor after the final native resize.
    resizing.current = true
    const frame = requestAnimationFrame(anchorPage)
    const timer = setTimeout(() => { anchorPage(); resizing.current = false }, 240)
    return () => { cancelAnimationFrame(frame); clearTimeout(timer) }
  }, [pageHeight, fullscreen, anchorPage])

  const readPage = useCallback((after: string | number | null) => {
    if (!connection) throw new Error('Disconnected')
    return mode === 'continue'
      ? fetchContinuePage(connection, { grouped: episodesEnabled, folder: scope, limit: PAGE, cursor: typeof after === 'string' ? after : undefined })
      : fetchDiscovery(connection, { grouped: episodesEnabled, shuffle, seed: seed.current, folder: scope, limit: PAGE, offset: typeof after === 'number' ? after : 0 })
  }, [connection, mode, scope, episodesEnabled, shuffle])

  const load = useCallback(async () => {
    const epoch = ++requestEpoch.current
    paging.current = true
    cursor.current = null
    exhausted.current = false
    setItems([])
    setActive(0)
    setLoading(true)
    setError(null)
    listRef.current?.scrollToOffset({ offset: 0, animated: false })
    try {
      const page = await readPage(null)
      if (epoch !== requestEpoch.current) return
      cursor.current = page.next_cursor
      exhausted.current = page.exhausted
      setItems(page.items)
    } catch (cause) {
      if (epoch === requestEpoch.current) setError(cause instanceof Error ? cause.message : t('flow.playError'))
    } finally {
      if (epoch === requestEpoch.current) { paging.current = false; setLoading(false) }
    }
  }, [readPage])
  useEffect(() => {
    void load()
    return () => { requestEpoch.current++ }
  }, [load])
  useEffect(() => {
    positions.current.clear()
    setSelectedMedia({})
    setEpisodeChoice({})
    setEpisodeStates({})
  }, [connection])

  const loadMore = useCallback(async () => {
    if (paging.current || exhausted.current || cursor.current === null) return
    const epoch = requestEpoch.current
    paging.current = true
    try {
      const page = await readPage(cursor.current)
      if (epoch !== requestEpoch.current) return
      cursor.current = page.next_cursor
      exhausted.current = page.exhausted
      setError(null)
      setItems(current => {
        const seen = new Set(current.map(work => work.work_id))
        return [...current, ...page.items.filter(work => !seen.has(work.work_id))]
      })
    } catch {
      if (epoch === requestEpoch.current) setError(t('flow.playError'))
    } finally {
      if (epoch === requestEpoch.current) paging.current = false
    }
  }, [readPage])
  useEffect(() => {
    if (items.length > 0 && active >= items.length - 3) void loadMore()
  }, [active, items.length, loadMore])

  const activeWork = items[active]
  const chooseEpisode = (workId: string, episode: Media) => {
    setSelectedMedia(current => ({ ...current, [workId]: episode }))
    setEpisodeChoice(current => ({ ...current, [workId]: episode.id }))
  }
  const withChosenEpisode = (work: Work): Work => {
    const chosen = episodeChoice[work.work_id]
    if (!chosen || chosen === work.media_id) return work
    const episode = selectedMedia[work.work_id]
    if (!episode) return work
    return {
      ...work,
      media_id: episode.id,
      width: episode.width,
      height: episode.height,
      duration: episode.duration ?? work.duration,
      episode: episode.episode ?? work.episode,
      title: episode.title ?? work.title,
      thumbnail_path: episode.thumbnail_path ?? work.thumbnail_path,
    }
  }

  useEffect(() => {
    if (!connection || !activeWork) {
      setEpisodes([])
      return
    }
    if (!episodesEnabled || activeWork.episode_count <= 1) {
      setEpisodes([])
      return
    }
    let cancelled = false
    setEpisodes([])
    fetchWorkEpisodes(connection, activeWork.work_id)
      .then(result => {
        if (!cancelled) setEpisodes(result.items)
      })
      .catch(() => {
        if (!cancelled) setEpisodes([])
      })
    return () => {
      cancelled = true
    }
  }, [activeWork, connection, episodesEnabled])

  const chosenEpisodeId = activeWork ? withChosenEpisode(activeWork).media_id : null
  useEffect(() => {
    if (!connection || !activeWork || chosenEpisodeId === null) return
    if (chosenEpisodeId === activeWork.media_id) return
    if (episodeStates[chosenEpisodeId]) return
    let cancelled = false
    fetchState(connection, chosenEpisodeId)
      .then(result => {
        if (cancelled) return
        setEpisodeStates(current => ({
          ...current,
          [chosenEpisodeId]: {
            position: result.position,
            finished: result.duration > 0 && result.position >= result.duration * 0.92,
          },
        }))
      })
      .catch(() => {
        if (cancelled) return
        setEpisodeStates(current => ({
          ...current,
          [chosenEpisodeId]: { position: 0, finished: false },
        }))
      })
    return () => {
      cancelled = true
    }
  }, [activeWork, chosenEpisodeId, connection, episodeStates])

  useEffect(() => {
    if (!connection) return
    const next = items[active + 1]
    if (next) prefetchPlayback(connection, next.media_id, prefs.compatible)
  }, [active, connection, items, prefs.compatible])

  const settleAt = useCallback((offsetY: number) => {
    if (resizing.current) return
    const next = pageIndexAt(offsetY, heightRef.current)
    setActive(current => (current === next ? current : next))
  }, [])

  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (settleTimer.current) clearTimeout(settleTimer.current)
      settleAt(event.nativeEvent.contentOffset.y)
    },
    [settleAt],
  )

  const onScrollEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (settleTimer.current) clearTimeout(settleTimer.current)
      const offsetY = event.nativeEvent.contentOffset.y
      settleTimer.current = setTimeout(() => settleAt(offsetY), 240)
    },
    [settleAt],
  )

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current)
    },
    [],
  )

  // The scope sheet asks the server which folders this library actually has.
  useEffect(() => {
    if (!scopeOpen || !connection) return
    let active = true
    fetchFolders(connection)
      .then(result => {
        if (active) setFolders(result.folders)
      })
      .catch(() => {
        if (active) setFolders([])
      })
    return () => {
      active = false
    }
  }, [connection, scopeOpen])

  // Search uses the server's own search (same media query as the library), so
  // the phone never has to hold the whole catalogue to match a title.
  useEffect(() => {
    if (!searchOpen || !connection) return
    const text = query.trim()
    if (!text) {
      setResults([])
      return
    }
    let active = true
    const timer = setTimeout(() => {
      fetchMedia(connection, { q: text, limit: 30 })
        .then(page => {
          if (active) setResults(page.items)
        })
        .catch(() => {
          if (active) setResults([])
        })
    }, 300)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [connection, query, searchOpen])

  if (!connection) return null

  const policy =
    account.endPolicy ?? nav.endPolicy?.default ?? (prefs.autoNext ? 'nextEpisode' : 'pause')
  const cyclePolicy = () => {
    const order = ['nextEpisode', 'nextWork', 'loop', 'pause']
    const next = order[(order.indexOf(policy) + 1) % order.length] as string
    void setPreference({ endPolicy: next })
  }
  const chooseScope = (next: string | undefined) => {
    setScopeOpen(false)
    if (next !== scope) setScope(next)
  }
  const openResult = (item: Media) => {
    setSearchOpen(false)
    setQuery('')
    setResults([])
    navigation.navigate('Watch', { id: item.id })
  }
  // Episodes are a contributed capability: the package that declares an end
  // policy is the one that makes a work a show. Without it a work stays a
  // single clip (no episode swipe, no sheet).
  const handleEnded = (endedPolicy: string) => {
    if (!activeWork) return
    const currentId = withChosenEpisode(activeWork).media_id
    const currentIndex = episodes.findIndex(episode => episode.id === currentId)
    const target = currentIndex >= 0 ? episodes[currentIndex + 1] : undefined
    const action = decideOnEnd(endedPolicy as EndPolicy, {
      hasNextEpisode: Boolean(target),
      hasNextWork: Boolean(items[active + 1]),
    })
    if (action === 'nextEpisode' && target) {
      chooseEpisode(activeWork.work_id, target)
      return
    }
    if (action === 'nextWork') {
      const nextIndex = active + 1
      listRef.current?.scrollToOffset({ offset: nextIndex * pageHeight, animated: true })
      setActive(nextIndex)
      return
    }
    // 'ended' (or a next policy with no successor): the stage keeps its
    // finished card; 'loop' was already handled inside the stage.
  }

  return (
    <View style={styles.root}>
      <StatusBar hidden={fullscreen} style={theme.isDark ? 'light' : 'dark'} />
      {/*
       * The page height is the height of the list's own box, not the window: the
       * list sits above the tab bar, so a window-height page does not match the
       * viewport the pager snaps by (it snapped 841px while the layout assumed
       * 914dp, and every page drifted a little further out of place).
       */}
      <View
        style={styles.list}
        onLayout={event => {
          const next = event.nativeEvent.layout.height
          if (next > 0 && next !== pageHeight) setPageHeight(next)
        }}
      >
      <FlatList
        ref={listRef}
        onContentSizeChange={() => { if (resizing.current) anchorPage() }}
        onScrollBeginDrag={() => { if (settleTimer.current) clearTimeout(settleTimer.current) }}
        data={items}
        keyExtractor={item => item.work_id}
        scrollEnabled={!fullscreen}
        pagingEnabled
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_data, index) => ({ index, length: pageHeight, offset: pageHeight * index })}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={3}
        removeClippedSubviews={false}
        onMomentumScrollBegin={() => { if (settleTimer.current) clearTimeout(settleTimer.current) }}
        onMomentumScrollEnd={onMomentumScrollEnd}
        onScrollEndDrag={onScrollEndDrag}
        renderItem={({ item, index }) => {
          const chosen = withChosenEpisode(item)
          const override = chosen.media_id === item.media_id ? null : episodeStates[chosen.media_id]
          const resolved =
            chosen.media_id === item.media_id
              ? chosen
              : { ...chosen, position: override?.position ?? 0, finished: override?.finished ?? false }
          const local = positions.current.get(chosen.media_id)
          const stageWork = local === undefined ? resolved : {
            ...resolved, position: local, finished: resolved.duration > 0 && local >= resolved.duration * 0.92,
          }
          const awaitingState = chosen.media_id !== item.media_id && !override && local === undefined
          return (
          <WorkPage
            connection={connection}
            work={stageWork}
            active={index === active && !awaitingState && feedFocused}
            stageActive={index === active && feedFocused}
            height={pageHeight}
            muted={prefs.feedMuted}
            compatible={prefs.compatible}
            episodes={index === active ? episodes : []}
            policy={policy}
            onEnded={handleEnded}
            canSwipeEpisodes={horizontal && episodes.length > 1}
            fullscreen={fullscreen}
            onProgress={position => positions.current.set(stageWork.media_id, position)}
            onOpenEpisodes={() => setSheetOpen(true)}
            onFullscreen={() => setFullscreen(value => !value)}
            onSwipeEpisode={direction => {
              if (!episodesEnabled || episodes.length === 0) return
              const currentId = stageWork.media_id
              const currentIndex = episodes.findIndex(episode => episode.id === currentId)
              const target = episodes[currentIndex + direction]
              if (!target) return
              // Stay on the feed: the stage swaps to the neighbouring episode,
              // which is what the design asks the portrait feed to do.
              chooseEpisode(item.work_id, target)
            }}
            onToggleMute={() => updatePrefs({ feedMuted: !prefs.feedMuted })}
          />
          )
        }}
        ListEmptyComponent={
          loading ? (
            <View style={[styles.empty, { height: pageHeight }]}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : (
            <View style={[styles.empty, { height: pageHeight }]}>
              <Text variant="title" tone="white">
                {error ? t('flow.offlineTitle') : t('library.empty')}
              </Text>
              <Text variant="small" tone="muted" style={styles.emptyBody}>
                {error
                  ? `${t('flow.cannotReach', { address: connection?.baseUrl ?? '' })} ${error}`
                  : t('flow.emptyBody')}
              </Text>
              {error ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void load()}
                  style={[styles.retry, { borderColor: theme.accent }]}
                >
                  <Text variant="caption" tone="accent">
                    {t('flow.retry')}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )
        }
      />
      </View>

      {!fullscreen && <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 36) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('immersive.more')}
          accessibilityValue={scope !== undefined ? { text: folderLabel(scope) || t('library.rootFolder') } : undefined}
          onPress={() => setScopeOpen(true)}
          hitSlop={6}
          style={styles.headerIcon}
        >
          <Menu color={media.white} size={22} />
        </Pressable>
        <View style={styles.tabs}>
          {(['recommended', 'continue'] as const).map(value => {
            const selected = mode === value
            return (
              <Pressable
                key={value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setMode(value)}
                style={styles.tab}
              >
                <Text
                  variant="body"
                  numberOfLines={1}
                  style={{
                    color: selected ? media.white : media.fgMuted,
                    fontSize: compactHeader ? 16 : 20,
                    fontWeight: configuredWeight(selected),
                    // On a narrow screen with the system font enlarged the two
                    // labels used to run into the menu and the search icon. They
                    // have to give way instead of overlapping.
                    flexShrink: 1,
                  }}
                >
                  {value === 'recommended' ? t('immersive.recommended') : t('immersive.continue')}
                </Text>
                {selected ? <View style={[styles.tabUnderline, { backgroundColor: theme.accent }]} /> : null}
              </Pressable>
            )
          })}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('immersive.search')}
          onPress={() => setSearchOpen(true)}
          hitSlop={6}
          style={styles.headerIcon}
        >
          <Search color={media.white} size={21} />
        </Pressable>
      </View>}
      {!!error && items.length > 0 && <Pressable onPress={() => void loadMore()} style={styles.centerIcon}><Text tone="white">{t('common.retry')}</Text></Pressable>}

      <EpisodeSheet
        visible={sheetOpen}
        seriesTitle={activeWork?.series_title ?? activeWork?.title ?? ''}
        episodes={episodes}
        currentId={activeWork ? withChosenEpisode(activeWork).media_id : null}
        endPolicy={policy}
        onSelect={episode => {
          setSheetOpen(false)
          if (activeWork) {
            chooseEpisode(activeWork.work_id, episode)
          }
        }}
        onEndPolicy={cyclePolicy}
        onClose={() => setSheetOpen(false)}
      />

      <Modal visible={scopeOpen} transparent animationType="fade" onRequestClose={() => setScopeOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setScopeOpen(false)} />
          <View style={[styles.sheetCard, { backgroundColor: theme.stage }]}>
            <Text variant="title" tone="white">
              {t('immersive.more')}
            </Text>
            <Pressable accessibilityRole="button" onPress={() => chooseScope(undefined)} style={styles.scopeRow}>
              <Text variant="body" tone={scope === undefined ? 'accent' : 'white'}>
                {t('immersive.recommended')} · {t('common.all')}
              </Text>
            </Pressable>
            <ScrollView>
            {folders.map(folder => (
              <Pressable
                key={folder.path}
                accessibilityRole="button"
                onPress={() => chooseScope(folder.path)}
                style={styles.scopeRow}
              >
                <Text variant="body" tone={scope === folder.path ? 'accent' : 'white'}>
                  {folderLabel(folder.path) || t('library.rootFolder')}
                </Text>
                <Text variant="caption" tone="faint">
                  {folder.count}
                </Text>
              </Pressable>
            ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={searchOpen} transparent animationType="fade" onRequestClose={() => setSearchOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSearchOpen(false)} />
          <View style={[styles.sheetCard, { backgroundColor: theme.stage }]}>
            <TextInput
              autoFocus
              value={query}
              onChangeText={setQuery}
              placeholder={t('library.search')}
              placeholderTextColor={theme.faint}
              accessibilityLabel={t('immersive.search')}
              style={[styles.searchInput, { backgroundColor: theme.bg, color: theme.fg, borderColor: theme.line }]}
            />
            <ScrollView keyboardShouldPersistTaps="handled">
            {results.map(item => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.title ?? item.series_title ?? item.filename}
                onPress={() => openResult(item)}
                style={styles.scopeRow}
              >
                <Text variant="body" tone="white" numberOfLines={1}>
                  {item.title ?? item.series_title ?? item.filename}
                </Text>
              </Pressable>
            ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  )
}

function configuredWeight(selected: boolean): '600' | '700' {
  return selected ? '700' : '600'
}

function WorkPage({
  connection,
  work,
  active,
  stageActive,
  fullscreen,
  onProgress,
  height,
  muted,
  compatible,
  episodes,
  policy,
  onEnded,
  canSwipeEpisodes,
  onOpenEpisodes,
  onFullscreen,
  onSwipeEpisode,
  onToggleMute,
}: {
  connection: Connection
  work: Work
  active: boolean
  /** Active page on the focused screen; a background page must not play. */
  stageActive: boolean
  /** Where to start once, when the fullscreen player handed this work back. */
  fullscreen: boolean
  onProgress: (position: number) => void
  height: number
  muted: boolean
  compatible: boolean
  episodes: Media[]
  policy: string
  onEnded: (policy: string) => void
  canSwipeEpisodes: boolean
  onOpenEpisodes: () => void
  onFullscreen: () => void
  onSwipeEpisode: (direction: 1 | -1) => void
  onToggleMute: () => void
}) {
  const [posterFailed, setPosterFailed] = useState(false)
  // Blurred backdrop: downloaded with the device token, not through
  // `<Image headers>` (which Android does not send reliably).
  const poster = useThumbnail(connection, work.thumbnail_path)
  // Recording belongs to the page that actually plays, so both the immersive
  // stage and the classic player write the same event.
  const { onFirstFrame } = useHistoryRecorder(
    connection,
    active ? { id: work.media_id, duration: work.duration, episode: work.episode } : null,
    work.work_id,
  )
  const landscape = (work.width ?? 0) > (work.height ?? 0) && (work.width ?? 0) > 0

  return (
    <View style={{ height, backgroundColor: media.void }}>
      {poster && !posterFailed ? (
        <Image
          source={{ uri: poster }}
          style={[StyleSheet.absoluteFill, landscape ? styles.backdrop : null]}
          resizeMode="cover"
          blurRadius={landscape ? 26 : 0}
          fadeDuration={0}
          onError={() => setPosterFailed(true)}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: landscape ? media.veil : 'transparent' }]} />

      {active ? (
        <ActiveStage
          connection={connection}
          work={work}
          landscape={landscape}
          muted={muted}
          compatible={compatible}
          episodes={episodes}
          policy={policy}
          onEnded={onEnded}
          canSwipeEpisodes={canSwipeEpisodes}
          stageActive={stageActive}
          fullscreen={fullscreen}
          onProgress={onProgress}
          onOpenEpisodes={onOpenEpisodes}
          onFirstFrame={onFirstFrame}
          onFullscreen={onFullscreen}
          onSwipeEpisode={onSwipeEpisode}
          onToggleMute={onToggleMute}
        />
      ) : (
        <View style={styles.inactive}>
          {landscape ? null : <View style={styles.posterContain} />}
        </View>
      )}
    </View>
  )
}

function ActiveStage({
  connection,
  work,
  landscape,
  muted,
  compatible,
  episodes,
  policy,
  onEnded,
  canSwipeEpisodes,
  stageActive,
  fullscreen,
  onProgress,
  onOpenEpisodes,
  onFirstFrame,
  onFullscreen,
  onSwipeEpisode,
  onToggleMute,
}: {
  connection: Connection
  work: Work
  landscape: boolean
  muted: boolean
  compatible: boolean
  episodes: Media[]
  policy: string
  onEnded: (policy: string) => void
  canSwipeEpisodes: boolean
  stageActive: boolean
  fullscreen: boolean
  onProgress: (position: number) => void
  onOpenEpisodes: () => void
  onFirstFrame: (position: number) => void
  onFullscreen: () => void
  onSwipeEpisode: (direction: 1 | -1) => void
  onToggleMute: () => void
}) {
  const { theme } = useApp()
  const playback = usePlayback(connection, work.media_id, compatible)
  const uri =
    playback.forId === work.media_id ? playbackUri(connection, playback.playback) : null
  if (!uri) {
    return (
      <View style={styles.loading}>
        {playback.status === 'failed' ? (
          <Text variant="small" tone="white" style={styles.centerText}>
            {t('flow.cannotReach', { address: connection.baseUrl })}
          </Text>
        ) : (
          <ActivityIndicator color={theme.accent} />
        )}
        <Pressable onPress={playback.retry} style={[styles.retry, { borderColor: theme.accent }]}>
          <Text variant="caption" tone="accent">
            {t('flow.retry')}
          </Text>
        </Pressable>
      </View>
    )
  }
  return (
    <Stage
      key={uri}
      connection={connection}
      uri={uri}
      headers={authHeaders(connection)}
      work={work}
      landscape={landscape}
      muted={muted}
      episodes={episodes}
      policy={policy}
      onEnded={onEnded}
      canSwipeEpisodes={canSwipeEpisodes}
      stageActive={stageActive}
      fullscreen={fullscreen}
      onProgress={onProgress}
      onOpenEpisodes={onOpenEpisodes}
      onFirstFrame={onFirstFrame}
      onFullscreen={onFullscreen}
      onSwipeEpisode={onSwipeEpisode}
      onToggleMute={onToggleMute}
      onSave={(position, duration) => {
        onProgress(position)
        void saveState(connection, work.media_id, { position, duration }).catch(() => {})
      }}
    />
  )
}

function useMediaFlags(connection: Connection, id: number, likes: boolean, favorites: boolean) {
  const [flags, setFlags] = useState({ liked: false, favorite: false })
  const [failed, setFailed] = useState(false)
  const confirmed = useRef({ liked: false, favorite: false })
  const revision = useRef({ liked: 0, favorite: 0 })
  const writes = useRef(Promise.resolve())
  const permitted = useRef({ liked: likes, favorite: favorites })
  permitted.current = { liked: likes, favorite: favorites }
  useEffect(() => {
    if (!likes && !favorites) return
    let live = true
    const refresh = async () => {
      await writes.current
      if (!live) return
      const before = { ...revision.current }
      try {
        const state = await fetchState(connection, id)
        if (!live) return
        for (const key of ['liked', 'favorite'] as const) {
          if (before[key] !== revision.current[key]) continue
          confirmed.current[key] = state[key]
          setFlags(prev => ({ ...prev, [key]: state[key] }))
        }
        setFailed(false)
      } catch { if (live) setFailed(true) }
    }
    void refresh()
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refresh() })
    return () => { live = false; sub.remove() }
  }, [connection, id, likes, favorites])
  const change = (key: 'liked' | 'favorite', value: boolean) => {
    if (!permitted.current[key]) return
    const version = ++revision.current[key]
    setFlags(prev => ({ ...prev, [key]: value }))
    writes.current = writes.current.then(async () => {
      if (!permitted.current[key]) return
      try {
        const result = await saveState(connection, id, { [key]: value })
        confirmed.current[key] = result[key]
        if (version === revision.current[key]) setFailed(false)
      } catch {
        if (version !== revision.current[key]) return
        const previous = confirmed.current[key]
        setFlags(prev => ({ ...prev, [key]: previous }))
        setFailed(true)
      }
    })
  }
  return { liked: flags.liked, saved: flags.favorite, failed, change }
}

function Stage({
  connection,
  uri,
  headers,
  work,
  landscape,
  muted,
  episodes,
  policy,
  onEnded,
  canSwipeEpisodes,
  stageActive,
  fullscreen,
  onProgress,
  onSave,
  onOpenEpisodes,
  onFirstFrame,
  onFullscreen,
  onSwipeEpisode,
  onToggleMute,
}: {
  connection: Connection
  uri: string
  headers: Record<string, string>
  work: Work
  landscape: boolean
  muted: boolean
  episodes: Media[]
  policy: string
  onEnded: (policy: string) => void
  canSwipeEpisodes: boolean
  stageActive: boolean
  fullscreen: boolean
  onProgress: (position: number) => void
  onSave: (position: number, duration: number) => void
  onOpenEpisodes: () => void
  onFirstFrame: (position: number) => void
  onFullscreen: () => void
  onSwipeEpisode: (direction: 1 | -1) => void
  onToggleMute: () => void
}) {
  const { theme } = useApp()
  const { nav, docs } = useExtensions()
  const { likes, favorites, doubleTap } = playbackFeatures(docs)
  const navigation = useNavigation<Nav>()
  const [paused, setPaused] = useState(false)
  const [rate, setRate] = useState(1)
  const [position, setPosition] = useState(work.position)
  const [duration, setDuration] = useState(work.duration)
  const { liked, saved, change, failed } = useMediaFlags(connection, work.media_id, likes, favorites)
  const [burst, setBurst] = useState(0)
  // Reaching the end is handled once per playthrough, like the classic player:
  // loop restarts, nextEpisode/nextWork hand over to the feed, anything else
  // leaves a finished card the person can replay.
  const [ended, setEnded] = useState(false)
  const endedRef = useRef(false)
  const [barWidth, setBarWidth] = useState(1)
  const lastSavedAt = useRef(work.position)
  const lastPosition = useRef(work.position)
  const lastDuration = useRef(work.duration)
  const heldRate = useRef<number | null>(null)
  const lastTap = useRef(0)
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const player = useVideoPlayer({ uri, headers }, created => {
    created.loop = false
    created.muted = muted
  })

  const replay = () => {
    endedRef.current = false
    setEnded(false)
    player.currentTime = 0
    setPosition(0)
    setPaused(false)
    void player.play()
  }

  useEffect(() => {
    player.muted = muted
  }, [muted, player])
  useEffect(() => {
    player.playbackRate = rate
  }, [player, rate])
  const pendingStart = useRef<number | null>(work.finished ? 0 : work.position)
  const saveRef = useRef(onSave)
  saveRef.current = onSave
  const endRef = useRef(onEnded)
  endRef.current = onEnded
  const readyRef = useRef(false)
  const [ready, setReady] = useState(false)
  // Keep the decoder output at a fixed size. Resizing an Android surface while
  // paused can discard its last buffer, with no new frame arriving to replace it.
  // The clipping viewport follows the page, the texture only moves and scales.
  const window = useWindowDimensions()
  const textureWidth = useRef(Math.max(window.width, window.height)).current
  const textureHeight = textureWidth * (work.height || 9) / (work.width || 16)
  const [viewport, setViewport] = useState({ width: window.width, height: window.width * 9 / 16 })
  const textureScale = Math.min(viewport.width / textureWidth, viewport.height / textureHeight)
  useEffect(() => {
    // Seek before the first play. Playing at zero and seeking half a second
    // later can leave a paused decoder showing the old frame after a swipe.
    const prepare = (duration: number) => {
      if (readyRef.current || !(duration > 0)) return
      const target = pendingStart.current
      pendingStart.current = null
      if (target !== null) {
        const start = Math.min(target, Math.max(0, duration - 0.1))
        if (start > 0) player.currentTime = start
        lastSavedAt.current = lastPosition.current = start
        setPosition(start)
      }
      lastDuration.current = duration
      readyRef.current = true
      setReady(true)
    }
    const sub = player.addListener('sourceLoad', event => prepare(event.duration))
    const status = player.addListener('statusChange', event => {
      if (event.status === 'readyToPlay') prepare(player.duration)
    })
    prepare(player.duration)
    return () => { sub.remove(); status.remove() }
  }, [player])
  useEffect(() => {
    if (!ready || paused || !stageActive) player.pause()
    else player.play()
  }, [paused, player, ready, stageActive])

  useEffect(() => {
    const listener = player.addListener('playToEnd', () => {
      if (endedRef.current || !stageActive) return
      endedRef.current = true
      lastPosition.current = player.duration
      saveRef.current(player.duration, player.duration)
      if (policy === 'loop') {
        player.currentTime = 0
        lastPosition.current = 0
        player.play()
        return
      }
      setEnded(true)
      setPaused(true)
      endRef.current(policy)
    })
    return () => listener.remove()
  }, [player, policy, stageActive])
  useEffect(() => {
    const timer = setInterval(() => {
      const current = player.currentTime ?? 0
      const next = player.duration ?? 0
      if (next > 0) {
        setDuration(next)
        lastDuration.current = next
      }
      if (!readyRef.current) return
      setPosition(current)
      lastPosition.current = current
      if (policy === 'loop' && current < next / 2) endedRef.current = false
      if (next > 0 && Math.abs(current - lastSavedAt.current) >= 5) {
        lastSavedAt.current = current
        saveRef.current(current, next)
      }
    }, 500)
    return () => clearInterval(timer)
  }, [player, policy])

  // Leaving the page, opening the fullscreen player or sending the app to the
  // background is a final save: the feed and the classic player must agree on
  // where this episode stopped.
  useEffect(() => () => {
    if (readyRef.current && lastPosition.current >= 0) {
      saveRef.current(lastPosition.current, lastDuration.current)
    }
  }, [])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' && readyRef.current && lastPosition.current >= 0) {
        saveRef.current(lastPosition.current, lastDuration.current)
      }
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => () => {
    if (tapTimer.current) clearTimeout(tapTimer.current)
  }, [])

  // Horizontal swipe changes episode; vertical is the list's own paging, so the
  // responder only claims a gesture that is clearly horizontal.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          canSwipeEpisodes &&
          Math.abs(gesture.dx) > 28 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dx <= -56) onSwipeEpisode(1)
          else if (gesture.dx >= 56) onSwipeEpisode(-1)
        },
      }),
    [canSwipeEpisodes, onSwipeEpisode],
  )

  const onTap = () => {
    const now = Date.now()
    if (doubleTap && now - lastTap.current < 300) {
      lastTap.current = 0
      if (tapTimer.current) clearTimeout(tapTimer.current)
      // A double tap means "like". It never takes a like back; the row's heart
      // is the way to un-like.
      if (!liked) {
        change('liked', true)
      }
      setBurst(value => value + 1)
      return
    }
    lastTap.current = now
    if (tapTimer.current) clearTimeout(tapTimer.current)
    tapTimer.current = setTimeout(() => {
      tapTimer.current = null
      if (lastTap.current === now) {
        if (endedRef.current) replay()
        else setPaused(value => !value)
      }
    }, doubleTap ? 300 : 0)
  }

  const seek = (ratio: number) => {
    if (duration <= 0) return
    const next = Math.max(0, Math.min(1, ratio)) * duration
    pendingStart.current = null
    player.currentTime = next
    onProgress(next)
    lastPosition.current = next
    setEnded(false)
    endedRef.current = false
    setPosition(next)
  }

  const videoStyle = !fullscreen && landscape
    ? styles.landscapeVideo
    : StyleSheet.absoluteFill

  return (
    <View collapsable={false} style={StyleSheet.absoluteFill} {...(fullscreen ? {} : pan.panHandlers)}>
      <View
        collapsable={false}
        pointerEvents="none"
        style={[videoStyle, { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }]}
        onLayout={({ nativeEvent: { layout } }) => {
          if (landscape && layout.width > 0 && layout.height > 0) {
            setViewport({ width: layout.width, height: layout.height })
          }
        }}
      >
        <VideoView
          player={player}
          surfaceType={landscape ? 'textureView' : 'surfaceView'}
          useExoShutter
          style={landscape ? {
            width: textureWidth, height: textureHeight, transform: [{ scale: textureScale }],
          } : StyleSheet.absoluteFill}
          onFirstFrameRender={() => { if (stageActive) onFirstFrame(player.currentTime) }}
          contentFit={fullscreen || landscape || !work.width || !work.height || work.width === work.height ? 'contain' : 'cover'}
          nativeControls={false}
          fullscreenOptions={{ enable: false }}
        />
      </View>
      {fullscreen ? (
        <LandscapeControls player={player} work={work} position={position} duration={duration}
          paused={paused} rate={rate} muted={muted} ended={ended}
          onToggle={() => ended ? replay() : setPaused(value => !value)} onSeek={seek}
          onRate={setRate} onMute={onToggleMute} onExit={onFullscreen}
          onEpisodes={episodes.length ? onOpenEpisodes : undefined}
          onNext={episodes.some((item, index) => item.id === work.media_id && !!episodes[index + 1]) ? () => onSwipeEpisode(1) : undefined} />
      ) : <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused ? t('watch.play') : t('watch.pause')}
        onPress={onTap}
        onLongPress={nav.gestures?.longPress === 'rate2' ? () => { heldRate.current = rate; setRate(2) } : undefined}
        onPressOut={() => { if (heldRate.current !== null) setRate(heldRate.current); heldRate.current = null }}
        delayLongPress={420}
        style={StyleSheet.absoluteFill}
      />

      <LinearGradient
        colors={[media.veilHeavy, 'transparent', media.veilStrong]}
        locations={[0, 0.42, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {ended ? (
        <View style={styles.endedCard}>
          <Text variant="title" tone="white">
            {t('watch.finished')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('watch.playAgain')}
            onPress={replay}
            style={[styles.replayButton, { borderColor: theme.accent }]}
          >
            <Text variant="caption" tone="accent">
              {t('watch.playAgain')}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {paused && !ended ? (
        <View style={styles.centerIcon} pointerEvents="none">
          <Play color={media.white} size={54} fill={media.veilSoft} />
        </View>
      ) : null}
      {rate > 1 ? (
        <View style={styles.rateBadge}>
          <Text variant="caption" tone="white" style={{ fontWeight: '700' }}>
            {rate}×
          </Text>
        </View>
      ) : null}
      {burst > 0 ? <HeartBurst key={burst} /> : null}

      {landscape ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('player.watchFullscreen')}
          onPress={() => onFullscreen()}
          style={styles.fullscreenPill}
        >
          <Maximize color={media.white} size={15} />
          <Text variant="caption" tone="white">
            {t('player.watchFullscreen')}
          </Text>
        </Pressable>
      ) : null}

      {failed && <View pointerEvents="none" style={styles.centerIcon}><Text tone="white">{t('immersive.syncFailed')}</Text></View>}
      <View style={styles.rail}>
        {likes && <RailAction
          selected={liked}
          label={liked ? t('immersive.liked') : t('immersive.like')}
          onPress={() => {
            const next = !liked
            change('liked', next)
          }}
        >
          <Heart color={liked ? theme.liked : media.white} size={30} fill={liked ? theme.liked : 'transparent'} />
        </RailAction>}
        {favorites && <RailAction
          selected={saved}
          label={saved ? t('immersive.saved') : t('immersive.save')}
          onPress={() => {
            const next = !saved
            change('favorite', next)
          }}
        >
          <Bookmark color={saved ? theme.accent : media.white} size={27} fill={saved ? theme.accent : 'transparent'} />
        </RailAction>}
        <RailAction
          selected={false}
          label={t('immersive.more')}
          onPress={() => navigation.navigate('SettingsPlayback')}
        >
          <MoreHorizontal color={media.white} size={26} />
        </RailAction>
      </View>

      <View style={styles.bottom}>
        <Text variant="kicker" tone="accent">
          {work.series_title ? t('immersive.fromLibrary') : t('immersive.fromLibrary')}
        </Text>
        <Text variant="heading" tone="white" numberOfLines={2} style={styles.title}>
          {work.series_title ?? work.title ?? work.filename}
        </Text>
        {episodes.length > 1 ? (
          <Pressable onPress={onOpenEpisodes} style={styles.episodeRow} accessibilityRole="button">
            <Text variant="caption" tone="muted">
              {t('player.episodeOf', {
                current: work.episode ?? 1,
                count: work.episode_count,
              })}{' '}
              · {t('player.episodes')}
            </Text>
            <View style={styles.chevron}>
              <Text variant="caption" tone="muted">
                ›
              </Text>
            </View>
          </Pressable>
        ) : null}

        <View style={styles.timeRow}>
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
            <View pointerEvents="none" style={styles.track}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${duration > 0 ? Math.min(100, (position / duration) * 100) : 0}%`,
                    backgroundColor: theme.accent,
                  },
                ]}
              />
            </View>
          </View>
          <Text variant="caption" tone="white" style={styles.time}>
            {formatDuration(duration)}
          </Text>
        </View>
      </View>
      </>}
    </View>
  )
}

function RailAction({
  selected,
  label,
  onPress,
  children,
}: {
  selected: boolean
  label: string
  onPress: () => void
  children: React.ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.railAction}
    >
      {children}
      <Text variant="caption" tone={selected ? 'accent' : 'muted'} style={styles.railLabel}>
        {label}
      </Text>
    </Pressable>
  )
}

function HeartBurst() {
  const scale = useRef(new Animated.Value(0.4)).current
  const opacity = useRef(new Animated.Value(1)).current
  const { theme } = useApp()
  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1.15, useNativeDriver: true, friction: 4 }),
      Animated.timing(opacity, { toValue: 0, duration: 700, delay: 260, useNativeDriver: true }),
    ]).start()
  }, [opacity, scale])
  return (
    <Animated.View pointerEvents="none" style={[styles.burst, { opacity, transform: [{ scale }] }]}>
      <Heart color={theme.liked} size={96} fill={theme.liked} />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: media.void },
  list: { flex: 1 },
  header: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    gap: space.sm,
  },
  headerIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  // `flexShrink` keeps the tab strip inside the header: without it the labels
  // overflow on a narrow screen instead of shrinking.
  tabs: { flex: 1, flexShrink: 1, flexDirection: 'row', justifyContent: 'center', gap: space.md },
  tab: { alignItems: 'center', gap: 5, paddingHorizontal: 4 },
  tabUnderline: { width: 18, height: 2, borderRadius: 1 },
  backdrop: { opacity: 0.55 },
  inactive: { flex: 1 },
  posterContain: { flex: 1 },
  landscapeVideo: {
    position: 'absolute',
    top: '28%',
    left: 0,
    right: 0,
    aspectRatio: 16 / 9,
  },
  fullscreenPill: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: '34%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: media.veil,
  },
  loading: {
    position: 'absolute',
    top: '45%',
    right: 0,
    left: 0,
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: space.xl,
  },
  centerText: { textAlign: 'center' },
  retry: {
    paddingHorizontal: space.lg,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: radius.pill,
  },
  centerIcon: { position: 'absolute', top: '44%', right: 0, left: 0, alignItems: 'center' },
  endedCard: {
    position: 'absolute',
    top: '38%',
    right: 0,
    left: 0,
    alignItems: 'center',
    gap: space.md,
  },
  replayButton: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    paddingVertical: 8,
  },
  rateBadge: {
    position: 'absolute',
    top: 92,
    alignSelf: 'center',
    paddingHorizontal: space.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: media.veil,
  },
  burst: { position: 'absolute', top: '38%', alignSelf: 'center' },
  rail: {
    position: 'absolute',
    right: space.md,
    bottom: 128,
    alignItems: 'center',
    gap: space.lg,
  },
  railAction: { alignItems: 'center', gap: 3, minWidth: 56, minHeight: 56, justifyContent: 'center' },
  railLabel: { fontSize: type.tiny },
  bottom: { position: 'absolute', right: 84, bottom: 74, left: space.xl, gap: 5 },
  title: { fontWeight: '700' },
  episodeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 26 },
  chevron: { transform: [{ translateY: -1 }] },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 6 },
  seekHit: { flex: 1, paddingVertical: 10 },
  track: { height: 3, overflow: 'hidden', borderRadius: 2, backgroundColor: media.controlStrong },
  fill: { height: '100%' },
  time: { fontVariant: ['tabular-nums'], minWidth: 38 },
  empty: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xl },
  emptyBody: { textAlign: 'center', maxWidth: 300, lineHeight: 20 },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: media.veilHeavy },
  sheetCard: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: space.xl,
    gap: space.sm,
    maxHeight: '75%',
  },
  scopeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    gap: space.md,
  },
  searchInput: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    fontSize: type.body,
  },
})

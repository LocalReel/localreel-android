import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowLeft, Check, Clock3, Search, Trash2 } from 'lucide-react-native'

import {
  fetchHistory,
  fetchHistoryReplay,
  removeHistoryEvents,
  type HistoryEntry,
} from '../api'
import { useExtensions } from '../extensions/context'
import { useApp } from '../AppContext'
import { Text } from '../components/Text'
import { formatDuration } from '../format'
import { t, type MessageKey } from '../i18n'
import { useThumbnail } from '../useThumbnail'
import { media, radius, space, type } from '../theme'
import type { RootStackParamList } from '../navigation'

type Nav = NativeStackNavigationProp<RootStackParamList>
type Filter = 'all' | 'today' | 'yesterday' | 'earlier'

const FILTERS: Array<{ value: Filter; label: MessageKey }> = [
  { value: 'all', label: 'history.all' },
  { value: 'today', label: 'history.today' },
  { value: 'yesterday', label: 'history.yesterday' },
  { value: 'earlier', label: 'history.earlier' },
]

const PAGE_SIZE = 60

/** Local midnight, in seconds. The server stores UTC; grouping happens here. */
function startOfLocalDay(offsetDays = 0, now = new Date()): number {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetDays)
  return Math.floor(date.getTime() / 1000)
}

export function rangeFor(filter: Filter): { from?: number; to?: number } {
  switch (filter) {
    case 'today':
      return { from: startOfLocalDay(0) }
    case 'yesterday':
      return { from: startOfLocalDay(1), to: startOfLocalDay(0) }
    case 'earlier':
      return { to: startOfLocalDay(1) }
    default:
      return {}
  }
}

/**
 * Watch history: what was played, grouped by the day it was played.
 *
 * Deleting a row removes the record, never the file, the favourite or the
 * progress. That separation is the whole point of keeping history in its own
 * table.
 */
/**
 * The history surface.
 *
 * It is both a stack screen (opened from "Me") and the body of the history
 * package's page (`historyList`). `embedded` drops the screen's own header and
 * top inset, because the host page around it already draws them.
 */
export function HistoryScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const { account } = useExtensions()
  const allowed = Object.values(account.installed).some(entry => entry.capabilities?.includes('history.read') && entry.grants?.includes('history.record'))
  if (!allowed) return <HistoryUnavailable />
  return <HistoryBody embedded={embedded} />
}

function HistoryUnavailable() {
  const navigation = useNavigation<Nav>()
  return <Pressable style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onPress={() => navigation.navigate('Extensions')}><Text>{t('extensions.title')}</Text></Pressable>
}

function HistoryBody({ embedded }: { embedded: boolean }) {
  const { connection, theme } = useApp()
  const navigation = useNavigation<Nav>()
  const route = useRoute<RouteProp<RootStackParamList, 'History'>>()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const [filter, setFilter] = useState<Filter>(route.params?.filter ?? 'all')
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  const [items, setItems] = useState<HistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [more, setMore] = useState(false)
  const [cursor, setCursor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [managing, setManaging] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const requestId = useRef(0)
  const replayId = useRef(0)

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 320)
    return () => clearTimeout(timer)
  }, [query])

  const load = useCallback(
    async (mode: 'replace' | 'refresh' | 'more') => {
      if (!connection) return
      const id = ++requestId.current
      if (mode === 'refresh') setRefreshing(true)
      else if (mode === 'replace') setLoading(true)
      try {
        const page = await fetchHistory(connection, {
          ...rangeFor(filter),
          q: term || undefined,
          limit: PAGE_SIZE,
          cursor: mode === 'more' ? cursor ?? undefined : undefined,
        })
        if (requestId.current !== id) return
        setItems(current => (mode === 'more' ? [...current, ...page.items] : page.items))
        setMore(page.more)
        setCursor(page.next_cursor)
        setError(null)
      } catch (cause) {
        if (requestId.current === id) {
          setError(cause instanceof Error ? cause.message : t('history.empty'))
        }
      } finally {
        if (requestId.current === id) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    },
    [connection, cursor, filter, term],
  )

  useEffect(() => {
    setItems([])
    setCursor(null)
    setMore(false)
    setSelected(new Set())
    void load('replace')
    return () => { requestId.current++; replayId.current++ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, filter, term])

  const groups = useMemo(() => groupByDay(items), [items])
  // The list is also drawn inside a package page, which adds its own 16pt gutters
  // on top of these. Budgeting for both keeps three cards on one row in either
  // place; without it the third card wrapped and the grid read as two columns.
  const columnWidth = Math.floor(
    (width - space.xl * 2 - space.lg * 2 - space.sm * 2 - 6) / 3,
  )

  const open = (entry: HistoryEntry) => {
    if (managing) {
      setSelected(current => {
        const next = new Set(current)
        if (next.has(entry.event_id)) next.delete(entry.event_id)
        else next.add(entry.event_id)
        return next
      })
      return
    }
    if (!entry.available) return
    navigation.navigate('Watch', { id: entry.media_id })
  }

  const playDay = async (from: number, to: number) => {
    if (!connection || managing || query.trim() !== term) return
    const id = ++replayId.current
    try {
      const replay = await fetchHistoryReplay(connection, from, to, term)
      if (id !== replayId.current || !navigation.isFocused()) return
      const queue = replay.items.filter(item => item.available).map(item => item.media_id)
      if (queue.length > 0) navigation.navigate('Watch', { id: queue[0] as number, queue })
      else setError(t('history.replayFailed'))
    } catch {
      if (id === replayId.current) setError(t('history.replayFailed'))
    }
  }

  const confirmRemove = async () => {
    if (!connection || selected.size === 0) return
    const id = ++requestId.current
    replayId.current++
    const ids = [...selected]
    setItems(current => current.filter(item => !selected.has(item.event_id)))
    setSelected(new Set())
    setManaging(false)
    let failed = false
    try {
      await removeHistoryEvents(connection, ids)
    } catch {
      failed = true
    }
    if (requestId.current !== id) return
    await load('refresh')
    if (failed && requestId.current === id + 1) setError(t('history.removeFailed'))
  }

  if (!connection) return null

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: embedded ? 0 : insets.top + 6,
          paddingBottom: 24,
          gap: 2,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load('refresh')}
            tintColor={theme.accent}
            colors={[theme.accent]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
      {embedded ? (
        // The host page above already drew the title and the back button, so an
        // embedded list keeps only the manage toggle it needs for deletion.
        <View style={styles.manageRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setManaging(value => !value)
              setSelected(new Set())
            }}
            style={styles.iconButton}
          >
            <Text variant="small" tone={managing ? 'accent' : 'fg'}>
              {managing ? t('history.cancel') : t('history.manage')}
            </Text>
          </Pressable>
        </View>
      ) : (
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          onPress={() => navigation.goBack()}
          style={styles.iconButton}
        >
          <ArrowLeft color={theme.fg} size={22} />
        </Pressable>
        <Text variant="title" style={styles.headerTitle}>
          {managing ? `${selected.size}` : t('history.title')}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setManaging(value => !value)
            setSelected(new Set())
          }}
          style={styles.iconButton}
        >
          <Text variant="small" tone={managing ? 'accent' : 'fg'}>
            {managing ? t('history.cancel') : t('history.manage')}
          </Text>
        </Pressable>
      </View>
      )}

      {!managing ? (
        <>
          <View style={[styles.search, { backgroundColor: theme.raised, borderColor: theme.line }]}>
            <Search color={theme.faint} size={17} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('history.search')}
              placeholderTextColor={theme.faint}
              selectionColor={theme.accent}
              style={[styles.searchInput, { color: theme.fg }]}
              autoCapitalize="none"
              autoCorrect={false}
              numberOfLines={1}
              returnKeyType="search"
            />
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipRow}
            contentContainerStyle={styles.chips}
          >
            {FILTERS.map(option => {
              const active = option.value === filter
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setFilter(option.value)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? theme.accent : theme.raised,
                      borderColor: active ? theme.accent : theme.line,
                    },
                  ]}
                >
                  <Text
                    variant="caption"
                    style={{ color: active ? theme.accentInk : theme.muted, fontWeight: '600' }}
                  >
                    {t(option.label)}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        </>
      ) : null}

      <View style={{ paddingBottom: managing ? 110 : insets.bottom + 80, gap: space.md }}>
        {loading ? <ActivityIndicator color={theme.accent} style={{ paddingVertical: 40 }} /> : null}
        {!loading && items.length === 0 ? (
          <View style={styles.empty}>
            <Clock3 color={theme.faint} size={28} />
            <Text variant="body" tone="muted">
              {term
                ? t('history.noMatch')
                : filter === 'today'
                  ? t('history.emptyToday')
                  : filter === 'yesterday'
                    ? t('history.emptyYesterday')
                    : filter === 'earlier'
                      ? t('history.emptyEarlier')
                      : t('history.empty')}
            </Text>
          </View>
        ) : null}
        {error ? (
          <Text variant="caption" tone="danger" style={{ paddingHorizontal: space.xl }}>
            {error}
          </Text>
        ) : null}

        {groups.map(group => (
          <View key={group.key} style={styles.group}>
            <View style={styles.groupHead}>
              <Text variant="title">{group.label}</Text>
              {!managing && <Pressable
                accessibilityRole="button"
                onPress={() => void playDay(group.from, group.to)}
                style={styles.playOrder}
              >
                <View style={[styles.playDot, { borderColor: theme.accent }]} />
                <Text variant="caption" tone="accent">
                  {t('history.playInOrder')}
                </Text>
              </Pressable>}
            </View>
            <View style={styles.grid}>
              {group.items.map(entry => {
                const active = selected.has(entry.event_id)
                return (
                  <Pressable
                    key={entry.event_id}
                    accessibilityRole="button"
                    accessibilityLabel={entry.series_title ?? entry.title ?? entry.filename}
                    accessibilityState={{ selected: active }}
                    onPress={() => open(entry)}
                    style={({ pressed }) => [
                      { width: columnWidth, gap: 5, opacity: pressed ? 0.85 : entry.available ? 1 : 0.5 },
                    ]}
                  >
                    <View style={[styles.cover, { backgroundColor: theme.sunken }]}>
                      <Thumbnail entry={entry} />
                      {entry.media_duration > 0 ? (
                        <View style={styles.duration}>
                          <Text variant="caption" tone="white" style={styles.durationText}>
                            {formatDuration(entry.media_duration)}
                          </Text>
                        </View>
                      ) : null}
                      {entry.duration > 0 ? (
                        <View style={styles.progressTrack}>
                          <View
                            style={[
                              styles.progressFill,
                              {
                                width: `${Math.min(100, (entry.position / Math.max(1, entry.duration)) * 100)}%`,
                                backgroundColor: theme.accent,
                              },
                            ]}
                          />
                        </View>
                      ) : null}
                      {managing ? (
                        <View
                          style={[
                            styles.check,
                            {
                              backgroundColor: active ? theme.accent : media.veil,
                              borderColor: active ? theme.accent : media.white,
                            },
                          ]}
                        >
                          {active ? <Check color={theme.accentInk} size={13} /> : null}
                        </View>
                      ) : null}
                    </View>
                    <Text variant="caption" numberOfLines={1} style={styles.time}>
                      {timeOf(entry.watched_at)}
                      {(entry.episode ?? 0) > 0
                        ? ` · ${t('library.episode', { number: entry.episode ?? 0 })}`
                        : ''}
                    </Text>
                    <Text variant="small" numberOfLines={1} style={styles.name}>
                      {entry.series_title ?? entry.title ?? entry.filename}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
        ))}

        {more ? (
          <Pressable onPress={() => void load('more')} style={styles.more}>
            <Text variant="caption" tone="accent">
              {t('library.loadingMore')}
            </Text>
          </Pressable>
        ) : null}
      </View>
      </ScrollView>

      {managing ? (
        <View style={[styles.manageBar, { backgroundColor: theme.raised, paddingBottom: insets.bottom + 10 }]}>
          <Pressable
            accessibilityRole="button"
            disabled={selected.size === 0}
            onPress={() => void confirmRemove()}
            style={[
              styles.removeButton,
              { backgroundColor: selected.size > 0 ? theme.danger : theme.sunken },
            ]}
          >
            <Trash2 color={selected.size > 0 ? theme.accentInk : theme.faint} size={16} />
            <Text
              variant="caption"
              style={{ color: selected.size > 0 ? theme.accentInk : theme.faint, fontWeight: '700' }}
            >
              {t('history.removeCount', { count: selected.size })}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

function Thumbnail({ entry }: { entry: HistoryEntry }) {
  const { connection } = useApp()
  const [failed, setFailed] = useState(false)
  const uri = useThumbnail(connection, entry.thumbnail_path)
  if (!uri || failed) {
    return (
      <View style={styles.thumbFallback}>
        <Clock3 color={media.white} size={18} />
      </View>
    )
  }
  return (
    <Image
      source={{ uri }}
      style={StyleSheet.absoluteFill}
      resizeMode="cover"
      onError={() => setFailed(true)}
    />
  )
}

interface Group {
  key: string
  label: string
  from: number
  to: number
  items: HistoryEntry[]
}

function groupByDay(items: HistoryEntry[]): Group[] {
  const today = startOfLocalDay(0)
  const yesterday = startOfLocalDay(1)
  const buckets = new Map<string, Group>()
  for (const item of items) {
    const dayStart = new Date(item.watched_at * 1000)
    dayStart.setHours(0, 0, 0, 0)
    const from = Math.floor(dayStart.getTime() / 1000)
    const to = startOfLocalDay(-1, dayStart)
    const key = String(from)
    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        label:
          from >= today
            ? t('history.today')
            : from >= yesterday
              ? t('history.yesterday')
              : t('history.earlier'),
        from,
        to,
        items: [],
      })
    }
    buckets.get(key)?.items.push(item)
  }
  return [...buckets.values()].sort((a, b) => b.from - a.from)
}

function timeOf(seconds: number): string {
  const date = new Date(seconds * 1000)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  manageRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: space.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    minHeight: 48,
  },
  headerTitle: { flex: 1 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 46,
    marginHorizontal: space.xl,
    marginTop: space.sm,
    paddingHorizontal: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  // Same as the library's search box: the input is the only focusable part of
  // the field, so it needs height of its own instead of relying on the frame.
  searchInput: { flex: 1, fontSize: type.body, paddingVertical: 10 },
  chipRow: { flexGrow: 0 },
  chips: {
    gap: space.sm,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: space.lg,
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
  },
  group: { gap: space.sm, paddingHorizontal: space.xl, marginTop: space.sm },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  playOrder: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  playDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  cover: { aspectRatio: 0.82, borderRadius: radius.sm, overflow: 'hidden', justifyContent: 'flex-end' },
  thumbFallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  duration: {
    position: 'absolute',
    right: 5,
    bottom: 7,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: media.veil,
  },
  durationText: { fontVariant: ['tabular-nums'], fontWeight: '600' },
  progressTrack: {
    height: 2,
    marginHorizontal: 5,
    marginBottom: 3,
    borderRadius: 1,
    backgroundColor: media.controlStrong,
    overflow: 'hidden',
  },
  progressFill: { height: '100%' },
  check: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  time: { color: media.pure, fontVariant: ['tabular-nums'] },
  name: { fontWeight: '600' },
  empty: { alignItems: 'center', gap: space.sm, paddingVertical: 60 },
  more: { alignItems: 'center', paddingVertical: space.lg },
  manageBar: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    paddingTop: 10,
    paddingHorizontal: space.xl,
  },
  removeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: radius.md,
  },
})

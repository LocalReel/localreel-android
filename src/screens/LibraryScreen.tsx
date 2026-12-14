import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, Folder, Settings2, Search } from 'lucide-react-native'

import { useExtensions } from '../extensions/context'
import { folderLabel } from '../extensions/data'

import { fetchFolders, fetchMedia, type Connection, type LibraryFolder } from '../api'
import { useApp } from '../AppContext'
import { EmptyState } from '../components/EmptyState'
import { Text } from '../components/Text'
import { formatDuration } from '../format'
import { t } from '../i18n'
import { useThumbnail } from '../useThumbnail'
import { media, radius, space, type } from '../theme'
import type { Media } from '../types'
import type { RootStackParamList } from '../navigation'

type Nav = NativeStackNavigationProp<RootStackParamList>

const PAGE_SIZE = 30

/**
 * The pure client's library: the folders the person filed things in, then every
 * work in one grid.
 *
 * The folder list is a section rather than a scroller above the grid: a library
 * with three hundred directories must not push the works off the first screen.
 * Selecting a folder narrows the grid; "All folders" opens the full list.
 */
export function LibraryScreen() {
  const { connection, theme } = useApp()
  const { docs } = useExtensions()
  const grouped = docs.some(doc => doc.capabilities?.includes('series.read') && doc.document.endPolicy)
  const navigation = useNavigation<Nav>()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [showAllFolders, setShowAllFolders] = useState(false)
  const [items, setItems] = useState<Media[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requestId = useRef(0)
  const loadingMoreRef = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 320)
    return () => clearTimeout(timer)
  }, [query])

  const loadFolders = useCallback(async () => {
    if (!connection) return
    try {
      const result = await fetchFolders(connection)
      setFolders(result.folders)
    } catch {
      // A library can be browsed without the folder index; the grid still works.
      setFolders([])
    }
  }, [connection])

  const load = useCallback(
    async (mode: 'replace' | 'more' | 'refresh') => {
      if (!connection) return
      if (mode === 'more' && (loadingMoreRef.current || !hasMore)) return
      const request = ++requestId.current
      if (mode === 'replace') { loadingMoreRef.current = true; setLoading(true); setItems([]) }
      if (mode === 'refresh') setRefreshing(true)
      if (mode === 'more') {
        loadingMoreRef.current = true
        setLoadingMore(true)
      }
      try {
        const page = await fetchMedia(connection, {
          q: term || undefined,
          folder: folder ?? undefined,
          limit: PAGE_SIZE,
          offset: mode === 'more' ? items.length : 0,
        })
        if (request !== requestId.current) return
        setTotal(page.total)
        setHasMore(page.items.length === PAGE_SIZE)
        setItems(current => (mode === 'more' ? [...current, ...page.items] : page.items))
        setError(null)
      } catch (cause) {
        if (request === requestId.current) {
          setError(cause instanceof Error ? cause.message : t('library.loadError'))
        }
      } finally {
        if (request === requestId.current) {
          setLoading(false)
          setRefreshing(false)
          setLoadingMore(false)
          loadingMoreRef.current = false
        }
      }
    },
    [connection, folder, hasMore, items.length, term],
  )

  useEffect(() => {
    void load('replace')
    // Re-run on query or folder change only: `load` changes with pagination and
    // running it there would refetch the first page on every scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, folder, term])

  useEffect(() => {
    void loadFolders()
  }, [loadFolders])

  if (!connection) return null

  const gap = space.sm
  const columnWidth = Math.floor((width - space.xl * 2 - gap * 2) / 3)
  const folderName = folder === null ? null : folderLabel(folder) || t('library.rootFolder')
  const headerFolderLimit = showAllFolders ? folders.length : 4

  const openWork = (item: Media) => {
    if (grouped && item.series_id) navigation.navigate('Show', { id: item.series_id })
    else navigation.navigate('Watch', { id: item.id })
  }

  const header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        {folder !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            onPress={() => setFolder(null)}
            style={styles.iconButton}
          >
            <ChevronLeft color={theme.fg} size={22} />
          </Pressable>
        ) : null}
        <Text variant="heading" style={styles.title}>
          {folderName ?? t('library.title')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('settings.title')}
          onPress={() => navigation.navigate('SettingsAbout')}
          style={styles.iconButton}
        >
          <Settings2 color={theme.fg} size={21} />
        </Pressable>
      </View>

      <View style={[styles.search, { backgroundColor: theme.raised, borderColor: theme.line }]}>
        <Search color={theme.faint} size={17} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('library.search')}
          placeholderTextColor={theme.faint}
          selectionColor={theme.accent}
          autoCapitalize="none"
          autoCorrect={false}
          // A search field is one line: at a large system font the placeholder
          // would otherwise wrap and get clipped by the field's fixed height.
          numberOfLines={1}
          style={[styles.searchInput, { color: theme.fg }]}
          returnKeyType="search"
        />
      </View>

      {folder === null && folders.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text variant="title">{t('library.folders')}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowAllFolders(value => !value)}
              hitSlop={12}
            >
              <Text variant="caption" tone="accent">
                {showAllFolders ? t('library.foldersLess') : t('library.foldersAll')}
              </Text>
            </Pressable>
          </View>
          <View style={styles.folderGrid}>
            {folders.slice(0, headerFolderLimit).map(item => (
              <Pressable
                key={item.path}
                accessibilityRole="button"
                // Speak the name the screen shows, plus the count. The raw path
                // was empty for the library root, so TalkBack fell back to reading
                // the children and said "Library root, 1" there but just "Alpha"
                // on the others.
                accessibilityLabel={`${folderLabel(item.path) || t('library.rootFolder')}, ${item.count}`}
                onPress={() => setFolder(item.path)}
                style={({ pressed }) => [
                  styles.folder,
                  {
                    backgroundColor: theme.raised,
                    borderColor: theme.line,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
              >
                <Folder color={theme.accent} size={20} />
                <View style={styles.folderText}>
                  <Text variant="small" numberOfLines={1} style={styles.folderName}>
                    {folderLabel(item.path) || t('library.rootFolder')}
                  </Text>
                  <Text variant="caption" tone="faint">
                    {item.count}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={[styles.section, styles.worksHead]}>
        <Text variant="title">{t('library.allWorks')}</Text>
        <Text variant="caption" tone="faint">
          {total > 0 ? t('library.countMany', { count: total }) : t('library.countEmpty')}
        </Text>
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  )

  return (
    <View style={[styles.root, { backgroundColor: theme.bg, paddingTop: insets.top + 6 }]}>
      {showAllFolders && folder === null ? (
        <ScrollView contentContainerStyle={styles.allFolders} showsVerticalScrollIndicator={false}>
          <View style={styles.titleRow}>
            <Text variant="heading" style={styles.title}>
              {t('library.allFolders')}
            </Text>
            <Pressable onPress={() => setShowAllFolders(false)} style={styles.iconButton}>
              <Text variant="caption" tone="accent">
                {t('common.done')}
              </Text>
            </Pressable>
          </View>
          <View style={styles.folderGrid}>
            {folders.map(item => (
              <Pressable
                key={item.path}
                onPress={() => {
                  setShowAllFolders(false)
                  setFolder(item.path)
                }}
                style={[styles.folder, { backgroundColor: theme.raised, borderColor: theme.line }]}
              >
                <Folder color={theme.accent} size={20} />
                <View style={styles.folderText}>
                  <Text variant="small" numberOfLines={1}>
                    {folderLabel(item.path) || t('library.rootFolder')}
                  </Text>
                  <Text variant="caption" tone="faint">
                    {item.count}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : (
        <FlatList
          data={items}
          keyExtractor={item => String(item.id)}
          numColumns={3}
          columnWrapperStyle={{ gap }}
          contentContainerStyle={{ gap, paddingHorizontal: space.xl, paddingBottom: insets.bottom + 90 }}
          ListHeaderComponent={header}
          ListHeaderComponentStyle={{ marginHorizontal: -space.xl }}
          ListEmptyComponent={
            loading ? (
              <ActivityIndicator color={theme.accent} style={{ paddingVertical: 40 }} />
            ) : (
              <EmptyState
                title={t(term || folder !== null ? 'library.noMatches' : 'library.empty')}
                body={
                  term || folder !== null ? t('library.differentSearch') : t('library.emptyBody')
                }
              />
            )
          }
          renderItem={({ item }) => (
            <WorkTile
              connection={connection}
              item={item}
              width={columnWidth}
              onPress={() => openWork(item)}
            />
          )}
          onEndReached={() => void load('more')}
          onEndReachedThreshold={0.6}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void load('refresh')
                void loadFolders()
              }}
              tintColor={theme.accent}
              colors={[theme.accent]}
            />
          }
          ListFooterComponent={
            loadingMore ? (
              <Text variant="caption" tone="faint" style={styles.footer}>
                {t('library.loadingMore')}
              </Text>
            ) : null
          }
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  )
}

export function WorkTile({
  connection,
  item,
  width,
  onPress,
}: {
  connection: Connection
  item: Media
  width: number
  onPress: () => void
}) {
  const { theme } = useApp()
  // Thumbnails need the device token; `<Image headers>` is not reliable on
  // Android, so the authenticated download is the one path that works.
  const uri = useThumbnail(connection, item.thumbnail_path)
  const title = item.series_title ?? item.title ?? item.filename
  const missing = item.missing_at != null
  // A screen reader hears the card as one string, so it has to carry what the
  // card shows: the episode and the duration, plus the missing state.
  const spoken = [
    title,
    item.series_title && item.episode != null ? t('library.episode', { number: item.episode }) : null,
    item.duration ? formatDuration(item.duration) : null,
    missing ? t('show.missing') : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={onPress}
      style={({ pressed }) => [{ width, gap: 6, opacity: pressed ? 0.85 : 1 }]}
    >
      <View
        style={[styles.cover, { backgroundColor: theme.sunken, opacity: missing ? 0.45 : 1 }]}
      >
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <Text variant="kicker" tone="faint">
            {(item.series_title ?? item.title ?? item.filename).slice(0, 2)}
          </Text>
        )}
        {missing ? (
          <View style={styles.duration}>
            <Text variant="caption" tone="white" style={styles.durationText}>
              {t('show.missing')}
            </Text>
          </View>
        ) : item.duration ? (
          <View style={styles.duration}>
            <Text variant="caption" tone="white" style={styles.durationText}>
              {formatDuration(item.duration)}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="small" numberOfLines={1} style={styles.workTitle}>
        {title}
      </Text>
      {item.series_title && item.episode != null ? (
        <Text variant="caption" tone="faint">
          {t('library.episode', { number: item.episode })}
        </Text>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { gap: space.md, paddingHorizontal: space.xl, paddingBottom: space.sm },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.xl,
  },
  title: { flex: 1 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    // Content-sized instead of a fixed 46: with the system font enlarged the
    // placeholder needs a second line, and a fixed height clipped it.
    minHeight: 46,
    paddingVertical: 12,
    paddingHorizontal: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    marginHorizontal: space.xl,
  },
  // The input is the only focusable part of the search field, so it needs to be
  // tall enough to tap comfortably (the audit flagged it at 20.6dp).
  searchInput: { flex: 1, fontSize: type.body, paddingVertical: 10 },
  section: { gap: space.sm, marginTop: space.lg },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  folderGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  folder: {
    flexGrow: 1,
    flexBasis: '46%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    // The design draws a folder card roughly twice the height of the search
    // field (85px vs 45px in the 395px-wide sheet), which is ~88dp here.
    minHeight: 88,
    paddingHorizontal: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  folderText: { flex: 1, gap: 1 },
  folderName: { fontWeight: '600' },
  worksHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  cover: {
    aspectRatio: 0.78,
    overflow: 'hidden',
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duration: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: media.veil,
  },
  durationText: { fontVariant: ['tabular-nums'], fontWeight: '600' },
  workTitle: { fontWeight: '600' },
  footer: { paddingVertical: space.lg, textAlign: 'center' },
  allFolders: { gap: space.md, paddingHorizontal: space.xl, paddingBottom: space.xxl },
})

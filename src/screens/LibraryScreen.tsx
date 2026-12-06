import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { Search } from 'lucide-react-native'

import { fetchMedia } from '../api'
import { useApp } from '../AppContext'
import { EmptyState } from '../components/EmptyState'
import { MediaCard } from '../components/MediaCard'
import { Screen } from '../components/Screen'
import { Text } from '../components/Text'
import { t, type MessageKey } from '../i18n'
import { radius, space, type } from '../theme'
import type { Media } from '../types'
import type { RootStackParamList } from '../navigation'

type Nav = NativeStackNavigationProp<RootStackParamList>
type Filter = 'all' | 'favorites' | 'continue'

const FILTERS: Array<{ value: Filter; label: MessageKey }> = [
  { value: 'all', label: 'library.all' },
  { value: 'continue', label: 'library.continuing' },
  { value: 'favorites', label: 'library.saved' },
]

const PAGE_SIZE = 30

export function LibraryScreen() {
  const { connection, theme } = useApp()
  const navigation = useNavigation<Nav>()
  const { width } = useWindowDimensions()
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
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

  const load = useCallback(
    async (mode: 'replace' | 'more' | 'refresh') => {
      if (!connection) return
      if (mode === 'more' && (loadingMoreRef.current || !hasMore)) return
      const request = ++requestId.current
      if (mode === 'replace') setLoading(true)
      if (mode === 'refresh') setRefreshing(true)
      if (mode === 'more') {
        loadingMoreRef.current = true
        setLoadingMore(true)
      }
      try {
        const page = await fetchMedia(connection, {
          q: term || undefined,
          filter: filter === 'all' ? undefined : filter,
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
        }
        loadingMoreRef.current = false
      }
    },
    [connection, filter, hasMore, items.length, term],
  )

  useEffect(() => {
    void load('replace')
    // Re-run only when the query or filter changes; `load` itself changes with
    // pagination, and running it there would refetch the first page on scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection, filter, term])

  const gap = space.md
  const cardWidth = Math.max(140, Math.floor((width - space.xl * 2 - gap) / 2))

  const header = (
    <View style={styles.header}>
      <Text variant="display">{t('library.title')}</Text>
      <Text variant="small" tone="muted">
        {total > 0
          ? t(total === 1 ? 'library.countOne' : 'library.countMany', { count: total })
          : t('library.countEmpty')}
      </Text>
      <View
        style={[
          styles.search,
          { backgroundColor: theme.raised, borderColor: theme.line },
        ]}
      >
        <Search color={theme.faint} size={17} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('library.search')}
          placeholderTextColor={theme.faint}
          selectionColor={theme.accent}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.searchInput, { color: theme.fg }]}
          returnKeyType="search"
        />
      </View>
      <View style={styles.chips}>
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
      </View>
      {error ? (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  )

  return (
    <Screen padded={false} style={{ backgroundColor: theme.bg }}>
      <FlatList
        data={items}
        keyExtractor={item => String(item.id)}
        numColumns={2}
        columnWrapperStyle={{ gap }}
        contentContainerStyle={{
          gap,
          paddingHorizontal: space.xl,
          paddingBottom: space.xxl,
        }}
        ListHeaderComponent={header}
        ListHeaderComponentStyle={{ marginHorizontal: -space.xl }}
        ListEmptyComponent={
          loading ? null : (
            <EmptyState
              title={t(term || filter !== 'all' ? 'library.noMatches' : 'library.empty')}
              body={
                term || filter !== 'all'
                  ? t('library.differentSearch')
                  : t('library.emptyBody')
              }
            />
          )
        }
        renderItem={({ item }) => (
          <MediaCard
            connection={connection!}
            item={item}
            width={cardWidth}
            onPress={() =>
              item.series_id
                ? navigation.navigate('Show', { id: item.series_id })
                : navigation.navigate('Watch', { id: item.id })
            }
          />
        )}
        onEndReached={() => void load('more')}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load('refresh')}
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
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: {
    gap: space.md,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  searchInput: { flex: 1, fontSize: type.body, paddingVertical: 0 },
  chips: { flexDirection: 'row', gap: space.sm },
  chip: {
    paddingHorizontal: space.lg,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
  },
  footer: { paddingVertical: space.lg, textAlign: 'center' },
})

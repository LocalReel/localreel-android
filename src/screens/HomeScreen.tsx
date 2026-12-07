import { useCallback, useEffect, useState } from 'react'
import {
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'

import { fetchFeed, fetchSeries } from '../api'
import { useApp } from '../AppContext'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { MediaCard } from '../components/MediaCard'
import { Screen } from '../components/Screen'
import { SectionHeader } from '../components/SectionHeader'
import { Text } from '../components/Text'
import { formatDuration, greeting } from '../format'
import { t } from '../i18n'
import { media, radius, space } from '../theme'
import type { FeedItem, SeriesSummary } from '../types'
import { useThumbnail } from '../useThumbnail'
import type { RootStackParamList } from '../navigation'

type Nav = NativeStackNavigationProp<RootStackParamList>

export function HomeScreen() {
  const { connection, theme } = useApp()
  const navigation = useNavigation<Nav>()
  const { width } = useWindowDimensions()
  const [feed, setFeed] = useState<FeedItem[]>([])
  const [series, setSeries] = useState<SeriesSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (refresh = false) => {
      if (!connection) return
      if (refresh) setRefreshing(true)
      else setLoading(true)
      try {
        const [nextFeed, nextSeries] = await Promise.all([
          fetchFeed(connection, 48),
          fetchSeries(connection),
        ])
        setFeed(nextFeed.items)
        setSeries(nextSeries.items)
        setError(null)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('home.loadError'))
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [connection],
  )

  useEffect(() => {
    void load()
  }, [load])

  if (!connection) return null

  const continueItems = feed.filter(item => item.position > 0 && !item.finished).slice(0, 10)
  const hero = continueItems[0] ?? feed[0]
  const recent = feed.slice(0, 8)
  const gap = space.md
  const gridWidth = Math.max(140, Math.floor((width - space.xl * 2 - gap) / 2))

  const openWatch = (id: number) => navigation.navigate('Watch', { id })
  const openShow = (id: string) => navigation.navigate('Show', { id })

  return (
    <Screen padded={false} style={{ backgroundColor: theme.bg }}>
      <ScrollView
        contentContainerStyle={{
          gap: space.xxl,
          paddingHorizontal: space.xl,
          paddingBottom: space.xxl,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            tintColor={theme.accent}
            colors={[theme.accent]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.brandRow}>
          <View style={[styles.brandBar, { backgroundColor: theme.accent }]} />
          <Text variant="kicker" tone="fg">
            LOCALREEL
          </Text>
        </View>

        <View>
          <Text variant="display">{greeting()}</Text>
          <Text variant="small" tone="muted" style={styles.intro}>
            {feed.length > 0
              ? t(feed.length === 1 ? 'home.readyOne' : 'home.readyMany', {
                  count: feed.length,
                })
              : t('home.readyEmpty')}
          </Text>
        </View>

        {error ? (
          <View style={[styles.error, { backgroundColor: theme.accentSoft }]}>
            <Text variant="small" tone="danger">
              {error}
            </Text>
            <Button title={t('common.retry')} variant="secondary" full={false} onPress={() => void load()} />
          </View>
        ) : null}

        {hero ? (
          <HeroCard connection={connection} item={hero} onPress={() => openWatch(hero.id)} />
        ) : null}

        {continueItems.length > 1 ? (
          <View style={styles.section}>
            <SectionHeader kicker={t('home.continueKicker')} title={t('home.continueTitle')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.row}>
                {continueItems.map(item => (
                  <MediaCard
                    key={item.id}
                    connection={connection}
                    item={item}
                    width={230}
                    onPress={() => openWatch(item.id)}
                  />
                ))}
              </View>
            </ScrollView>
          </View>
        ) : null}

        {series.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader kicker={t('home.seriesKicker')} title={t('home.seriesTitle')} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.row}>
                {series.slice(0, 12).map(item => (
                  <SeriesCard
                    key={item.id}
                    connection={connection}
                    item={item}
                    onPress={() => openShow(item.id)}
                  />
                ))}
              </View>
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.section}>
          <SectionHeader kicker={t('home.moreKicker')} title={t('home.moreTitle')} />
          {recent.length > 0 ? (
            <View style={styles.grid}>
              {recent.map(item => (
                <MediaCard
                  key={item.id}
                  connection={connection}
                  item={item}
                  width={gridWidth}
                  onPress={() => openWatch(item.id)}
                />
              ))}
            </View>
          ) : !loading ? (
            <EmptyState
              title={t('home.emptyTitle')}
              body={t('home.emptyBody')}
            />
          ) : null}
        </View>
      </ScrollView>
    </Screen>
  )
}

function HeroCard({
  connection,
  item,
  onPress,
}: {
  connection: Parameters<typeof useThumbnail>[0]
  item: FeedItem
  onPress: () => void
}) {
  const { theme } = useApp()
  const poster = useThumbnail(connection, item.thumbnail_path)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('home.continue')} ${item.title ?? item.filename}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.hero,
        { backgroundColor: theme.sunken, opacity: pressed ? 0.9 : 1 },
      ]}
    >
      {poster ? (
        <Image
          source={{ uri: poster }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          blurRadius={12}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]} />
      <View style={styles.heroContent}>
        <Text variant="kicker" tone="accent">
          {item.position > 0 ? t('home.continueWatching') : t('home.startHere')}
        </Text>
        <Text variant="title" numberOfLines={2} style={styles.heroTitle}>
          {item.series_title ?? item.title ?? item.filename}
        </Text>
        <Text variant="caption" tone="muted">
          {item.series_title && item.episode != null
            ? `${t('flow.episode')} ${item.episode} · `
            : ''}
          {formatDuration(item.duration)}
        </Text>
        {item.position > 0 && item.duration > 0 ? (
          <View style={styles.heroTrack}>
            <View
              style={[
                styles.heroFill,
                {
                  width: `${Math.min(100, (item.position / item.duration) * 100)}%`,
                  backgroundColor: theme.accent,
                },
              ]}
            />
          </View>
        ) : null}
        <View style={styles.heroAction}>
          <Button
            title={item.position > 0 ? t('home.continue') : t('home.play')}
            variant="primary"
            full={false}
            onPress={onPress}
          />
        </View>
      </View>
    </Pressable>
  )
}

function SeriesCard({
  connection,
  item,
  onPress,
}: {
  connection: Parameters<typeof useThumbnail>[0]
  item: SeriesSummary
  onPress: () => void
}) {
  const { theme } = useApp()
  const poster = useThumbnail(connection, item.thumbnail_path)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.title}
      onPress={onPress}
      style={({ pressed }) => [styles.seriesCard, { opacity: pressed ? 0.8 : 1 }]}
    >
      <View
        style={[
          styles.seriesPoster,
          { backgroundColor: theme.sunken, borderColor: theme.line },
        ]}
      >
        {poster ? (
          <Image source={{ uri: poster }} style={styles.seriesImage} resizeMode="cover" />
        ) : (
          <Text variant="kicker" tone="faint">
            {item.title.slice(0, 2)}
          </Text>
        )}
      </View>
      <Text numberOfLines={1} variant="small" style={styles.seriesTitle}>
        {item.title}
      </Text>
      <Text variant="caption" tone="faint">
        {t(item.episode_count === 1 ? 'common.episodesOne' : 'common.episodesMany', {
          count: item.episode_count,
        })}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: space.sm },
  brandBar: { width: 5, height: 18, borderRadius: 3 },
  intro: { marginTop: space.sm },
  hero: {
    height: 230,
    overflow: 'hidden',
    borderRadius: radius.lg,
  },
  heroContent: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: space.sm,
    padding: space.lg,
  },
  heroTitle: { color: media.white },
  heroTrack: {
    height: 3,
    overflow: 'hidden',
    borderRadius: 2,
    backgroundColor: media.controlHover,
  },
  heroFill: { height: '100%' },
  heroAction: { flexDirection: 'row', marginTop: space.xs },
  section: { gap: space.sm, marginTop: space.xxl },
  row: { flexDirection: 'row', gap: space.md, paddingRight: space.xl },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  seriesCard: { width: 140, gap: space.sm },
  seriesPoster: {
    aspectRatio: 2 / 3,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  seriesImage: { width: '100%', height: '100%' },
  seriesTitle: { fontWeight: '600' },
  error: { gap: space.md, padding: space.lg, borderRadius: radius.md },
})

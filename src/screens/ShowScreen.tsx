import { useEffect, useState } from 'react'
import {
  Image,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import { ChevronLeft, Play } from 'lucide-react-native'

import { fetchSeriesDetail } from '../api'
import { useApp } from '../AppContext'
import { Button } from '../components/Button'
import { EmptyState } from '../components/EmptyState'
import { Screen } from '../components/Screen'
import { Text } from '../components/Text'
import { radius, space } from '../theme'
import type { SeriesDetail, SeriesSummary } from '../types'
import { useThumbnail } from '../useThumbnail'
import type { RootStackParamList } from '../navigation'

type Props = NativeStackScreenProps<RootStackParamList, 'Show'>

export function ShowScreen({ route, navigation }: Props) {
  const { connection, theme } = useApp()
  const { width } = useWindowDimensions()
  const [data, setData] = useState<SeriesDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!connection) return
    let active = true
    setLoading(true)
    fetchSeriesDetail(connection, route.params.id)
      .then(next => {
        if (active) {
          setData(next)
          setError(null)
        }
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load this show.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [connection, route.params.id])

  if (!connection) return null

  if (!loading && (error || !data)) {
    return (
      <Screen>
        <Pressable onPress={() => navigation.goBack()} style={styles.back}>
          <ChevronLeft color={theme.fg} size={20} />
          <Text variant="small">Back</Text>
        </Pressable>
        <EmptyState title="Show not found" body={error ?? 'This series is no longer in the library.'} />
      </Screen>
    )
  }

  if (!data) {
    return (
      <Screen>
        <Text variant="small" tone="muted">
          Loading…
        </Text>
      </Screen>
    )
  }

  const { series, episodes } = data
  const resume = episodes.find(item => item.id === series.last_media_id) ?? episodes[0]
  const tileWidth = Math.floor((width - space.xl * 2 - space.sm * 3) / 4)
  const watched = series.episode_count > 0 ? series.watched_count / series.episode_count : 0

  return (
    <Screen scroll>
      <Pressable onPress={() => navigation.goBack()} style={styles.back}>
        <ChevronLeft color={theme.fg} size={20} />
        <Text variant="small">Back</Text>
      </Pressable>

      <ShowHero
        connection={connection}
        series={series}
        watched={watched}
        onContinue={resume ? () => navigation.navigate('Watch', { id: resume.id }) : null}
      />

      <View style={styles.wallHead}>
        <Text variant="title">Episodes</Text>
        <Text variant="caption" tone="faint">
          {series.episode_count} in this show
        </Text>
      </View>

      <View style={styles.wall}>
        {episodes.map((episode, index) => {
          const current = resume?.id === episode.id
          return (
            <Pressable
              key={episode.id}
              accessibilityRole="button"
              accessibilityLabel={`Episode ${episode.episode ?? index + 1}`}
              onPress={() => navigation.navigate('Watch', { id: episode.id })}
              style={({ pressed }) => [
                styles.tile,
                {
                  width: tileWidth,
                  backgroundColor: current ? theme.accent : theme.raised,
                  borderColor: current ? theme.accent : theme.line,
                  opacity: pressed ? 0.8 : episode.missing_at ? 0.4 : 1,
                },
              ]}
            >
              <Text
                variant="title"
                style={{ color: current ? theme.accentInk : theme.fg }}
              >
                {episode.episode ?? index + 1}
              </Text>
              {episode.missing_at ? (
                <Text variant="caption" tone="danger">
                  missing
                </Text>
              ) : null}
            </Pressable>
          )
        })}
      </View>
    </Screen>
  )
}

function ShowHero({
  connection,
  series,
  watched,
  onContinue,
}: {
  connection: Parameters<typeof useThumbnail>[0]
  series: SeriesSummary
  watched: number
  onContinue: (() => void) | null
}) {
  const { theme } = useApp()
  const poster = useThumbnail(connection, series.thumbnail_path)
  return (
    <View style={[styles.hero, { backgroundColor: theme.sunken }]}>
      {poster ? (
        <Image
          source={{ uri: poster }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          blurRadius={10}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.scrim }]} />
      <View style={styles.heroContent}>
        <Text variant="kicker" tone="accent" style={styles.heroKicker}>
          {series.episode_count} EPISODES
        </Text>
        <Text variant="display" tone="white" numberOfLines={2}>
          {series.title}
        </Text>
        <Text variant="caption" tone="muted">
          {series.watched_count} watched · {Math.round(watched * 100)}% complete
        </Text>
        {onContinue ? (
          <View style={styles.heroAction}>
            <Button
              title="Continue"
              icon={<Play color={theme.accentInk} size={15} fill={theme.accentInk} />}
              full={false}
              onPress={onContinue}
            />
          </View>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: space.sm,
    marginBottom: space.sm,
  },
  hero: {
    height: 300,
    overflow: 'hidden',
    borderRadius: radius.lg,
  },
  heroContent: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: space.sm,
    padding: space.lg,
  },
  heroKicker: { color: '#f2a33c' },
  heroAction: { flexDirection: 'row', marginTop: space.sm },
  wallHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: space.xxl,
    marginBottom: space.md,
  },
  wall: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
})

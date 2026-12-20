import { useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useCallback } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import type { FlowSection } from '../../vendor/experiences/flow'
import { useApp } from '../AppContext'
import { fetchMedia, fetchSeries, fetchSeriesDetail } from '../api'
import { Screen } from '../components/Screen'
import { Text } from '../components/Text'
import type { RootStackParamList } from '../navigation'
import { space } from '../theme'
import type { SeriesDetail } from '../types'
import { InterfaceLink, useInterface } from './InterfaceHost'

type Main = NativeStackScreenProps<RootStackParamList, 'Main'>
type Show = NativeStackScreenProps<RootStackParamList, 'Show'>

function useFocusedData<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [failed, setFailed] = useState(false)
  useFocusEffect(useCallback(() => {
    let live = true
    setFailed(false)
    void load().then(value => { if (live) setData(value) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [load]))
  return { data, failed }
}

function Collection({ section, navigation }: { section: FlowSection; navigation: Main['navigation'] }) {
  const { connection, prefs, theme } = useApp()
  const { view } = useInterface()
  const zh = prefs.language === 'zh'
  const series = section.bind === 'series'
  const { data, failed } = useFocusedData(useCallback(async () => {
    if (!connection) return []
    if (series) return (await fetchSeries(connection)).items.map(item => ({ id: item.id, title: item.title }))
    return (await fetchMedia(connection, { filter: 'continue', limit: 40 })).items
      .map(item => ({ id: String(item.id), title: item.title || item.filename }))
  }, [connection, series]))
  return (
    <View style={{ gap: space.md }}>
      <Text variant="title">{series ? (zh ? '剧集' : 'Series') : (zh ? '继续播放' : 'Continue watching')}</Text>
      {failed ? <Text tone="danger">{zh ? '无法加载' : 'Unavailable'}</Text> : !data ? <ActivityIndicator /> :
        !data.length ? <Text tone="muted">{zh ? '暂无内容' : 'Nothing here yet'}</Text> :
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {data.map(item => (
            <Pressable key={item.id} accessibilityRole="button" disabled={section.select === 'none'}
              style={{ width: section.layout === 'grid' ? '47%' : '100%', backgroundColor: theme.raised, padding: space.lg, borderRadius: 12 }}
              onPress={() => {
                if (section.select === 'detail') navigation.navigate('Show', { id: item.id })
                if (section.select === 'play') navigation.navigate('Watch', { id: Number(item.id), fullscreen: view.flow?.watch?.presentation === 'fullscreen' })
              }}>
              <Text variant="heading">{item.title}</Text>
            </Pressable>
          ))}
        </View>}
    </View>
  )
}

export function FlowBrowse({ navigation }: Main) {
  const { view } = useInterface()
  return <Screen scroll contentStyle={{ gap: space.xl }}>
    <InterfaceLink />
    {view.flow?.browse.map(section => <Collection key={section.bind} section={section} navigation={navigation} />)}
  </Screen>
}

export function FlowDetail({ navigation, route }: Show) {
  const { connection, prefs, theme } = useApp()
  const { view: { flow } } = useInterface()
  const zh = prefs.language === 'zh'
  const { data, failed } = useFocusedData<SeriesDetail | null>(useCallback(
    () => connection ? fetchSeriesDetail(connection, route.params.id) : Promise.resolve(null),
    [connection, route.params.id]))
  return <Screen scroll contentStyle={{ gap: space.md }}>
    <Pressable accessibilityRole="button" onPress={() => navigation.goBack()} style={{ paddingVertical: space.md }}>
      <Text tone="accent">{zh ? '返回' : 'Back'}</Text>
    </Pressable>
    {failed ? <Text tone="danger">{zh ? '无法加载' : 'Unavailable'}</Text> : !data ? <ActivityIndicator /> :
      flow?.detail?.map(node => node === 'title' ? <Text key={node} variant="title">{data.series.title}</Text> :
        <View key={node} style={{ gap: space.md }}>
          {data.episodes.map(episode => <Pressable key={episode.id} accessibilityRole="button" disabled={!flow.watch}
            style={{ padding: space.lg, borderRadius: 12, backgroundColor: theme.raised }}
            onPress={() => navigation.navigate('Watch', { id: episode.id, fullscreen: flow.watch?.presentation === 'fullscreen' })}>
            <Text>{episode.title || episode.filename}</Text>
          </Pressable>)}
        </View>)}
  </Screen>
}

import { useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,

  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { ChevronLeft, Search } from 'lucide-react-native'
import * as lucide from 'lucide-react-native'

import { useExtensions } from './context'
import { useThumbnail } from '../useThumbnail.ts'
import { HistoryScreen } from '../screens/HistoryScreen'
import { useApp } from '../AppContext'
import { useOptionalInterface } from './InterfaceHost'
import { t } from '../i18n'
import { media, type Theme } from '../theme'
import type { Media } from '../types'
import { folderLabel, useFolders, usePagedMedia } from './data.ts'
import { ImmersiveScreen } from '../screens/ImmersiveScreen'
import type { NavModel } from './navigation.ts'
import { localized, type Action, type Node } from './schema.ts'
import { alignOf, radiusOf, sizeOf, spaceOf, toneOf } from './style.ts'

/**
 * The generic renderer.
 *
 * Every node type here is a primitive the host owns: a container, a grid, a
 * cover, a player surface. A package composes them; it cannot add one. That is
 * the line between "the experience is data" and "the server runs code".
 */

export interface RendererProps {
  node: Node
  nav: NavModel
  onAction: (action: Action) => void
  /** The item a leaf is about, when it was rendered inside a bound list. */
  item?: Media
  initialMode?: 'recommended' | 'continue'
  owner?: string
  search?: string
  setSearch?: (value: string) => void
  depth?: number
}

const MAX_RENDER_DEPTH = 24

export function NodeView(props: RendererProps): ReactNode {
  const { node, depth = 0 } = props
  const { account } = useExtensions()
  const iface = useOptionalInterface()
  const owner = props.owner
    ? (account.installed[props.owner] ?? iface?.view.owners[props.owner])
    : undefined
  if (node.when?.installed && !account.installed[node.when.installed]) return null
  if (node.when?.capability && !owner?.capabilities?.includes(node.when.capability)) return null
  if (props.owner) {
    if (!owner) return null
    if (node.type === 'historyList' && (!owner.capabilities?.includes('history.read') || !owner.grants?.includes('history.record'))) return null
    if (node.type === 'immersiveStage' && !owner.capabilities?.includes('discovery.read')) return null
    if (node.bind?.startsWith('library.') && !owner.capabilities?.includes('media.read')) return null
    if (node.props?.filter && !owner.capabilities?.includes('state.read')) return null
  }
  if (depth > MAX_RENDER_DEPTH) return null
  switch (node.type) {
    case 'stack':
    case 'column':
    case 'safeArea':
    case 'drawer':
      return <Container {...props} direction="column" />
    case 'row':
      return <Container {...props} direction="row" />
    case 'overlay':
      return <Container {...props} direction="column" absolute />
    case 'section':
      return <Section {...props} />
    case 'scroll':
      return <Scroller {...props} />
    case 'text':
      return <TextNode {...props} />
    case 'spacer':
      return <View style={{ height: spaceOf(node.style?.gap), flexGrow: node.style?.grow ? 1 : 0 }} />
    case 'divider':
      return <Divider />
    case 'icon':
      return <IconNode {...props} />
    case 'badge':
      return <Badge {...props} />
    case 'button':
      return <ButtonNode {...props} />
    case 'backButton':
      return <BackButton {...props} />
    case 'search':
      return <SearchNode {...props} />
    case 'chips':
      return <ChipsNode {...props} />
    case 'cover':
    case 'image':
      return <CoverNode {...props} />
    case 'mediaCard':
      return <MediaCardNode {...props} />
    case 'folderCard':
      return <FolderCardNode {...props} />
    case 'list':
    case 'grid':
      return <BoundList {...props} />
    case 'empty':
      return <EmptyNode {...props} />
    case 'progress':
      return <ProgressNode {...props} />
    case 'historyList':
      // The history package contributes a page whose body is this node; the host
      // draws it with the history screen itself (search, day groups, replay).
      return <HistoryScreen embedded />
    case 'profileList':
      return <ProfileList {...props} />
    case 'settingsList':
      return <SettingsList {...props} />
    case 'immersiveStage':
      // The stage is a host primitive: a package places it, the host owns the
      // player, gestures and progress underneath it.
      return <ImmersiveScreen initialMode={props.initialMode} />
    default:
      // A type the contract lists but this build does not draw yet: nothing
      // rather than a placeholder that claims a feature exists.
      return null
  }
}

function Divider() {
  const theme = useTheme()
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.line }} />
}

function useTheme(): Theme {
  return useApp().theme
}

function Container({
  node,
  direction,
  absolute,
  ...rest
}: RendererProps & { direction: 'row' | 'column'; absolute?: boolean }) {
  const style = node.style
  return (
    <View
      style={[
        {
          flexDirection: direction,
          gap: spaceOf(style?.gap),
          padding: spaceOf(style?.padding),
          paddingHorizontal: spaceOf(style?.padding_x),
          paddingVertical: spaceOf(style?.padding_y),
          margin: spaceOf(style?.margin),
          alignItems: alignOf(style?.align),
          flexGrow: style?.grow ? 1 : 0,
        },
        absolute ? StyleSheet.absoluteFill : null,
      ]}
    >
      {(node.children ?? []).map((child, index) => (
        <NodeView key={index} {...rest} node={child} depth={(rest.depth ?? 0) + 1} />
      ))}
    </View>
  )
}

function Section({ node, ...rest }: RendererProps) {
  const theme = useTheme()
  const { locale } = useApp()
  const title = localized(node.text, locale)
  return (
    <View style={{ gap: spaceOf(node.style?.gap, 8), paddingVertical: spaceOf(node.style?.padding_y) }}>
      {title ? (
        <RNText style={{ color: theme.fg, fontSize: 20, fontWeight: '700' }}>{title}</RNText>
      ) : null}
      {(node.children ?? []).map((child, index) => (
        <NodeView key={index} {...rest} node={child} depth={(rest.depth ?? 0) + 1} />
      ))}
    </View>
  )
}

function Scroller({ node, ...rest }: RendererProps) {
  return (
    <ScrollView
      contentContainerStyle={{
        gap: spaceOf(node.style?.gap),
        padding: spaceOf(node.style?.padding),
        paddingHorizontal: spaceOf(node.style?.padding_x),
        paddingBottom: spaceOf(node.style?.padding_y),
      }}
      showsVerticalScrollIndicator={false}
    >
      {(node.children ?? []).map((child, index) => (
        <NodeView key={index} {...rest} node={child} depth={(rest.depth ?? 0) + 1} />
      ))}
    </ScrollView>
  )
}

function TextNode({ node }: RendererProps) {
  const { theme, locale } = useApp()
  const content = localized(node.text, locale) ?? node.label ?? ''
  if (!content) return null
  const size = sizeOf(node.style?.size)
  return (
    <RNText
      style={{ color: toneOf(theme, node.style?.tone), fontSize: size, lineHeight: size * 1.35 }}
    >
      {content}
    </RNText>
  )
}

function IconNode({ node }: RendererProps) {
  const { theme } = useApp()
  const Component = iconFor(node.icon ?? 'library')
  return <Component color={toneOf(theme, node.style?.tone)} size={spaceOf(node.style?.padding, 22)} />
}

function Badge({ node, item }: RendererProps) {
  const label = node.label ?? (item?.duration ? String(Math.round(item.duration)) : '')
  if (!label) return null
  return (
    <View
      style={{
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: radiusOf(node.style?.radius, 6),
        backgroundColor: media.veil,
      }}
    >
      <RNText style={{ color: media.white, fontSize: sizeOf(node.style?.size, 11) }}>{label}</RNText>
    </View>
  )
}

function ButtonNode({ node, onAction }: RendererProps) {
  const { theme, locale } = useApp()
  const label = localized(node.text, locale) ?? node.label ?? ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label || node.action?.type || 'button'}
      onPress={() => node.action && onAction(node.action)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minHeight: 44,
        paddingHorizontal: spaceOf(node.style?.padding_x, 16),
        paddingVertical: spaceOf(node.style?.padding_y, 10),
        borderRadius: radiusOf(node.style?.radius, 10),
        backgroundColor: theme.accent,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {node.icon ? <IconFor name={node.icon} color={theme.accentInk} size={16} /> : null}
      {label ? (
        <RNText
          style={{ color: theme.accentInk, fontSize: sizeOf(node.style?.size, 14), fontWeight: '700' }}
        >
          {label}
        </RNText>
      ) : null}
    </Pressable>
  )
}

function BackButton({ node, onAction }: RendererProps) {
  const { theme, locale } = useApp()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('common.back')}
      onPress={() => onAction(node.action ?? { type: 'back' })}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44 }}
    >
      <ChevronLeft color={theme.fg} size={22} />
      <RNText style={{ color: theme.fg, fontSize: 14 }}>
        {localized(node.text, locale) ?? ''}
      </RNText>
    </Pressable>
  )
}

function SearchNode({ node, onAction, setSearch }: RendererProps) {
  const { theme, locale } = useApp()
  const [value, setValue] = useState('')
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 46,
        paddingHorizontal: 14,
        borderRadius: radiusOf(node.style?.radius, 10),
        backgroundColor: theme.raised,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.line,
      }}
    >
      <Search color={theme.faint} size={17} />
      <TextInput
        value={value}
        onChangeText={text => { setValue(text); setSearch?.(text.trim()) }}
        onSubmitEditing={() => node.action && onAction({ ...node.action, value })}
        placeholder={localized(node.text, locale) ?? t('library.search')}
        placeholderTextColor={theme.faint}
        selectionColor={theme.accent}
        style={{ flex: 1, color: theme.fg, fontSize: 15, paddingVertical: 0 }}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
      />
    </View>
  )
}

function ChipsNode({ node, onAction }: RendererProps) {
  const { theme, locale } = useApp()
  const options = (node.props?.options as string[] | undefined) ?? []
  const [selected, setSelected] = useState(0)
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((option, index) => {
        const active = index === selected
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => {
              setSelected(index)
              if (node.action) onAction({ ...node.action, value: option })
            }}
            style={{
              minHeight: 36,
              paddingHorizontal: 14,
              justifyContent: 'center',
              borderRadius: 999,
              backgroundColor: active ? theme.accent : theme.raised,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: active ? theme.accent : theme.line,
            }}
          >
            <RNText
              style={{ color: active ? theme.accentInk : theme.muted, fontSize: 12, fontWeight: '600' }}
            >
              {localized({ en: option }, locale) ?? option}
            </RNText>
          </Pressable>
        )
      })}
    </View>
  )
}

function CoverNode({ node, item }: RendererProps) {
  const { connection, theme } = useApp()
  const uri = useThumbnail(connection, item?.thumbnail_path)
  return (
    <View
      style={{
        width: '100%',
        aspectRatio: node.style?.aspect ?? 0.82,
        borderRadius: radiusOf(node.style?.radius),
        overflow: 'hidden',
        backgroundColor: theme.sunken,
      }}
    >
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
    </View>
  )
}

function MediaCardNode({ node, item, nav, onAction }: RendererProps) {
  const { connection, theme } = useApp()
  if (!item) return null
  const title = item.title ?? item.series_title ?? item.filename
  const uri = useThumbnail(connection, item.thumbnail_path)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      // Package pages draw cards inside plain Views, and on those pages the
      // tree came back with the card missing entirely; marking the pressable
      // accessible keeps TalkBack able to reach it wherever the page is placed.
      accessible
      onPress={() =>
        // The tapped item travels with the action. Without it the host can only
        // send the person back to the feed, which is what used to happen: tapping
        // "Portrait Clip" in My likes opened whatever the feed felt like playing.
        onAction(
          node.action ?? {
            type: 'open',
            target: item.series_id ? 'series' : 'media',
            value: item.series_id ?? item.id,
          },
        )
      }
      /*
       * The card IS the fixed-ratio box. It used to be a flex:1 pressable
       * wrapping a percentage-width box, which left the pressable itself 0
       * pixels tall: the picture overflowed and drew fine, but accessibility
       * saw an empty rectangle and skipped the whole card. Everything — the
       * ratio, the radius, the clipping and the title overlay — lives on the
       * pressable now so the touch target and the announced node have a size.
       */
      style={{
        width: '100%',
        aspectRatio: node.style?.aspect ?? 0.82,
        borderRadius: radiusOf(node.style?.radius),
        overflow: 'hidden',
        backgroundColor: theme.sunken,
        justifyContent: 'flex-end',
      }}
    >
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : null}
        <View style={{ paddingHorizontal: 8, paddingVertical: 7, backgroundColor: theme.scrim }}>
          <RNText numberOfLines={1} style={{ color: media.white, fontSize: 12, fontWeight: '600' }}>
            {title}
          </RNText>
        </View>
    </Pressable>
  )
}

function FolderCardNode({ node, nav, onAction }: RendererProps) {
  const { theme, locale } = useApp()
  const folder = node.props?.folder as { path?: string; count?: number } | undefined
  if (!folder) return null
  // The library reports its root as an empty path. Dropping that card left a
  // hole in the grid row, so it is rendered like the library screen renders it.
  const label =
    localized(node.text, locale) ??
    (folder.path ? folderLabel(folder.path) : t('library.rootFolder'))
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => onAction(node.action ?? { type: 'open', target: 'folder' })}
      style={{
        flex: 1,
        // The design's shelf card is one line: folder icon, name, then the count
        // against the right edge. The stacked variant wasted a row of height.
        flexDirection: 'row',
        alignItems: 'center',
        gap: spaceOf(node.style?.gap, 8),
        paddingHorizontal: 14,
        paddingVertical: 10,
        // Same height as the library's folder card: the design draws both at
        // about twice the search field, and a shorter card reads as a row.
        minHeight: 88,
        borderRadius: radiusOf(node.style?.radius, 14),
        backgroundColor: theme.raised,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.line,
      }}
    >
      <IconFor name="folder" color={theme.accent} size={20} />
      <RNText
        numberOfLines={1}
        style={{ flex: 1, color: theme.fg, fontSize: 13, fontWeight: '600' }}
      >
        {label || '·'}
      </RNText>
      <RNText style={{ color: theme.faint, fontSize: 12 }}>{folder.count ?? 0}</RNText>
    </Pressable>
  )
}

function BoundList({ node, nav, onAction, owner, search }: RendererProps) {
  const theme = useTheme()
  const bind = node.bind ?? ''
  const { locale } = useApp()
  const [sort, setSort] = useState('title:asc')
  const choices = nav.sorts.filter(rule => rule.owner === owner && ['title', 'recent', 'duration', 'episode'].includes(rule.field) && ['asc', 'desc'].includes(rule.direction))
  const folders = useFolders(bind === 'library.folders')
  const mediaPage = usePagedMedia({
    enabled: bind === 'library.media',
    sort: choices.length ? sort : undefined,
    q: search || (typeof node.props?.q === 'string' ? node.props.q : undefined),
    folder: typeof node.props?.folder === 'string' ? node.props.folder : undefined,
    // A package can ask for one slice of the library (`liked`, `favorites`,
    // `continue`); the filter is applied by the server, not by the page.
    filter:
      node.props?.filter === 'favorites' ||
      node.props?.filter === 'continue' ||
      node.props?.filter === 'liked'
        ? node.props.filter
        : undefined,
  })
  const columns = node.style?.columns ?? (node.type === 'grid' ? 3 : 1)
  const gap = spaceOf(node.style?.gap, 8)

  const items: unknown[] = bind === 'library.folders' ? folders.items : mediaPage.items

  if (bind !== 'library.folders' && bind !== 'library.media') return null
  const bound = bind === 'library.folders' ? folders : mediaPage
  if (bound.error) return <Pressable onPress={bound.reload} style={{ minHeight: 48 }}><RNText style={{ color: theme.accent }}>{t('common.retry')}</RNText></Pressable>
  if (bind === 'library.folders' && folders.loading) {
    return (
      <View style={{ paddingVertical: 24, alignItems: 'center', gap: 8 }}>
        <ActivityIndicator color={theme.accent} />
        <RNText style={{ color: theme.muted, fontSize: 12 }}>Loading…</RNText>
      </View>
    )
  }
  if (bind !== 'library.folders' && (mediaPage.loading || mediaPage.error)) {
    return (
      <View style={{ paddingVertical: 20, alignItems: 'center', gap: 8 }}>
        {mediaPage.loading ? (
          <>
            <ActivityIndicator color={theme.accent} />
            <RNText style={{ color: theme.muted, fontSize: 12 }}>Loading…</RNText>
          </>
        ) : null}
        {mediaPage.error ? (
          <RNText style={{ color: theme.muted, fontSize: 12, textAlign: 'center' }}>
            {mediaPage.error}
          </RNText>
        ) : null}
      </View>
    )
  }

  // An empty binding used to render a zero-height view, which on a stack screen
  // is a black page with no way back. Say so instead.
  if (items.length === 0) {
    return (
      <View style={{ paddingVertical: 40, paddingHorizontal: 16, alignItems: 'center', gap: 6 }}>
        <RNText style={{ color: theme.muted, fontSize: 15 }}>
          {bind === 'library.folders' ? 'No folders yet' : 'Nothing here yet'}
        </RNText>
        <RNText style={{ color: theme.faint, fontSize: 12, textAlign: 'center' }}>
          {bind === 'library.folders'
            ? 'This server has no folders in the library.'
            : 'This page lists what the filter matches; nothing matches right now.'}
        </RNText>
      </View>
    )
  }

  return (
    <View
      style={{
        gap,
        // Without this a bound list is only as wide as its widest card, and a
        // grid row then has no width to split between cells.
        alignSelf: 'stretch',
        width: undefined,
        // A bound list is still a node: its own padding belongs to it, just as
        // it would for a container. Ignoring it is what put every package page
        // flush against the left edge of the screen.
        padding: spaceOf(node.style?.padding),
        paddingHorizontal: spaceOf(node.style?.padding_x),
        paddingVertical: spaceOf(node.style?.padding_y),
        margin: spaceOf(node.style?.margin),
      }}
    >
      {bind === 'library.media' && choices.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
          {[{ key: 'default', field: 'title', direction: 'asc', label: { zh: '标题', en: 'Title' } }, ...choices.filter(choice => choice.field !== 'title' || choice.direction !== 'asc')].map(choice => {
            const key = `${choice.field}:${choice.direction}`
            return <Pressable key={choice.key} accessibilityRole="button" accessibilityState={{ selected: key === sort }} onPress={() => setSort(key)} style={{ minHeight: 48, justifyContent: 'center' }}>
              <RNText style={{ color: sort === key ? theme.accent : theme.muted }}>{localized(choice.label, locale)}</RNText>
            </Pressable>
          })}
        </View>
      )}
      <View style={{ rowGap: gap }}>
        {chunk(items, columns).map((rowItems, rowIndex) => (
          <View
            key={rowIndex}
            style={{ flexDirection: 'row', alignItems: 'flex-start', columnGap: gap }}
          >
            {rowItems.map(entry => (
              <View
                key={entryKey(entry, bind)}
                style={{ flex: 1 }}
              >
                {cardFor(node, entry, bind, nav, onAction)}
              </View>
            ))}
            {rowItems.length < columns
              ? Array.from({ length: columns - rowItems.length }).map((_, filler) => (
                  // A short last row would otherwise stretch its single card to
                  // the full width and break the column rhythm.
                  <View key={`filler-${filler}`} style={{ flex: 1 }} />
                ))
              : null}
          </View>
        ))}
      </View>
      {bound.hasMore && <Pressable accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }} onPress={bound.loadMore}>
        <RNText style={{ color: theme.accent }}>{locale === 'zh' ? '加载更多' : 'Load more'}</RNText>
      </Pressable>}
    </View>
  )
}

/**
 * One card for a bound list entry: a folder card for the folder binding, a
 * media card for everything else. Shared by the grid and the single column so
 * both draw exactly the same card.
 */
function entryKey(entry: unknown, bind: string): string {
  if (bind === 'library.folders') return (entry as { path: string }).path
  return String((entry as Media).id)
}

function cardFor(
  node: Node,
  entry: unknown,
  bind: string,
  nav: RendererProps['nav'],
  onAction: (action: Action) => void,
) {
  if (bind === 'library.folders') {
    const folder = entry as { path: string; count: number }
    const card: Node = {
      type: 'folderCard',
      style: node.style,
      props: { folder },
      action: { ...(node.action ?? { type: 'open', target: 'folder' }), value: folder.path },
    }
    return <NodeView node={card} nav={nav} onAction={onAction} />
  }
  const item = entry as Media
  const card: Node = { type: 'mediaCard', style: node.style, action: { ...(node.action ?? { type: 'open', target: 'media' }), value: node.action?.target === 'series' ? item.series_id : item.id } }
  return <NodeView node={card} nav={nav} onAction={onAction} item={item} />
}

function EmptyNode({ node }: RendererProps) {
  const { theme, locale } = useApp()
  return (
    <View style={{ paddingVertical: 40, alignItems: 'center', gap: 6 }}>
      <RNText style={{ color: theme.muted, fontSize: sizeOf(node.style?.size, 15) }}>
        {localized(node.text, locale) ?? ''}
      </RNText>
      {node.label ? (
        <RNText style={{ color: theme.faint, fontSize: 12, textAlign: 'center' }}>{node.label}</RNText>
      ) : null}
    </View>
  )
}

function ProgressNode({ node }: RendererProps) {
  const { theme } = useApp()
  const value = Math.max(0, Math.min(1, Number(node.props?.value ?? 0)))
  const tint = node.style?.tone ? toneOf(theme, node.style.tone) : theme.accent
  return (
    <View
      style={{ height: 3, borderRadius: 2, backgroundColor: media.controlStrong, overflow: 'hidden' }}
    >
      <View style={{ width: `${value * 100}%`, height: '100%', backgroundColor: tint }} />
    </View>
  )
}

function ProfileList({ nav, onAction }: RendererProps) {
  const { theme, locale } = useApp()
  if (nav.profile.length === 0) return null
  return (
    <View style={{ gap: 1, borderRadius: 16, overflow: 'hidden', backgroundColor: theme.line }}>
      {nav.profile.map(entry => (
        <Pressable
          key={entry.key}
          accessibilityRole="button"
          accessibilityLabel={localized(entry.label, locale) ?? entry.key}
          onPress={() => entry.action && onAction(entry.action)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 54,
            paddingHorizontal: 16,
            backgroundColor: theme.raised,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          {entry.icon ? <IconFor name={entry.icon} color={theme.fg} size={20} /> : null}
          <View style={{ flex: 1 }}>
            <RNText style={{ color: theme.fg, fontSize: 15 }}>{localized(entry.label, locale)}</RNText>
            {entry.detail ? (
              <RNText style={{ color: theme.faint, fontSize: 12 }}>
                {localized(entry.detail, locale)}
              </RNText>
            ) : null}
          </View>
          <IconFor name="arrow-right" color={theme.faint} size={16} />
        </Pressable>
      ))}
    </View>
  )
}

function SettingsList({ nav, onAction }: RendererProps) {
  const { theme, locale, prefs, updatePrefs } = useApp()
  if (nav.settings.length === 0) return null
  return (
    <View style={{ gap: 1, borderRadius: 16, overflow: 'hidden', backgroundColor: theme.line }}>
      {nav.settings.map(entry => {
        const label = localized(entry.label, locale) ?? entry.key
        const value =
          entry.kind === 'toggle' && entry.pref
            ? Boolean(prefs[entry.pref as keyof typeof prefs])
            : false
        return (
          <Pressable
            key={entry.key}
            accessibilityRole="switch"
            accessibilityState={{ checked: value }}
            accessibilityLabel={label}
            onPress={() => {
              if (entry.kind === 'toggle' && entry.pref) {
                const key = entry.pref as 'autoNext' | 'keepAwake' | 'compatible' | 'feedMuted' | 'watchMuted'
                updatePrefs({ [key]: !prefs[key] } as never)
              } else if (entry.action) {
                onAction(entry.action)
              }
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              minHeight: 54,
              paddingHorizontal: 16,
              backgroundColor: theme.raised,
            }}
          >
            <RNText style={{ flex: 1, color: theme.fg, fontSize: 15 }}>{label}</RNText>
            {entry.kind === 'toggle' ? (
              <RNText style={{ color: value ? theme.accent : theme.faint, fontSize: 13 }}>
                {value ? '✓' : '—'}
              </RNText>
            ) : null}
          </Pressable>
        )
      })}
    </View>
  )
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    rows.push(items.slice(index, index + size))
  }
  return rows
}

function iconFor(name: string) {
  const record = lucide as unknown as Record<
    string,
    React.ComponentType<{ color?: string; size?: number }>
  >
  const pascal = name
    .split('-')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  return (record[pascal] ?? record.Library ?? record.Circle) as React.ComponentType<{
    color?: string
    size?: number
  }>
}

function IconFor({ name, color, size }: { name: string; color: string; size: number }) {
  const Component = iconFor(name)
  return <Component color={color} size={size} />
}

export function PageView({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const { theme } = useApp()
  return <View style={[{ flex: 1, backgroundColor: theme.bg }, style]}>{children}</View>
}

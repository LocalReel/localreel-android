import { useState } from 'react'
import { Alert, ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'
import { Check, Download, Monitor, Trash2, TriangleAlert } from 'lucide-react-native'

import { useApp } from '../AppContext'
import { Text } from '../components/Text'
import { useExtensions } from '../extensions/context'
import type { CatalogEntry } from '../extensions/api'
import { localized } from '../extensions/schema'
import { verdictFor } from '../extensions/state'
import { t } from '../i18n'
import { media, radius, space, type } from '../theme'

/**
 * The extension centre: what the computer offers, what this phone installed.
 *
 * One list, one place. The old console had two install concepts ("on the server"
 * and "on this phone"); this screen only ever means the second one.
 */
export function ExtensionCenterScreen() {
  const { connection, theme, prefs } = useApp()
  const { catalog, account, install, ignore, remove, setMain, stage, error, loading, supported, refresh, updates } =
    useExtensions()
  const insets = useSafeAreaInsets()
  const [expanded, setExpanded] = useState<string | null>(null)

  if (!connection) return null

  const serverName = connection.serverName ?? hostOf(connection.baseUrl)
  const entries = catalog?.entries ?? []
  const confirm = (entry: CatalogEntry) => {
    const zh = prefs.language === 'zh'
    const members = (entry.members ?? []).map(member => entries.find(item => item.id === member.id && item.version === member.version))
    if (members.some(member => !member)) {
      Alert.alert(zh ? '套装中的扩展暂不可用' : 'A required package is unavailable')
      return
    }
    const packages = [entry, ...members.filter((item): item is CatalogEntry => !!item)]
    const permissions = [...new Set(packages.flatMap(item => item.permissions))]
    const disclosure = permissions.includes('history.record')
      ? (zh ? '允许记录播放过的视频并同步到当前服务器。' : 'Allow viewing history to be recorded and synced to this server.') : ''
    Alert.alert(zh ? '确认安装到本机' : 'Install on this device?', [
      serverName,
      ...packages.map(item => `${localized(item.name, prefs.language)} ${item.version} · ${item.publisher ?? item.id}`),
      permissions.join(', '), disclosure,
      zh ? '可能改变导航和播放操作。其他设备不受影响。' : 'Navigation and playback controls may change on this device only.',
    ].filter(Boolean).join('\n'), [
      { text: zh ? '取消' : 'Cancel', style: 'cancel' },
      { text: zh ? '同意并安装' : 'Allow and install', onPress: () => void install(entry) },
    ], { cancelable: true })
  }
  const bundle = entries.find(entry => entry.kind === 'bundle')
  const individual = entries.filter(entry => entry.kind !== 'bundle')
  const installedCount = Object.keys(account.installed).length
  // Withdrawn contributions are inactive. Keep a way to remove local records.
  const offered = new Set(entries.map(entry => entry.id))
  const orphans = Object.keys(account.installed).filter(id => !offered.has(id))

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.bg }}
      contentContainerStyle={{
        paddingTop: insets.top + 10,
        paddingHorizontal: space.xl,
        paddingBottom: insets.bottom + 96,
        gap: space.lg,
      }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.titleRow}>
        <Text variant="heading" style={styles.title}>
          {t('extensions.title')}
        </Text>
        <Monitor color={theme.fg} size={22} />
      </View>

      {!supported ? (
        <View style={[styles.notice, { backgroundColor: theme.raised, borderColor: theme.line }]}>
          <Text variant="title">{t('extensions.unsupportedTitle')}</Text>
          <Text variant="small" tone="muted">
            {t('extensions.unsupportedBody')}
          </Text>
        </View>
      ) : null}

      {supported && bundle ? (
        <BundleCard
          entry={bundle}
          serverName={serverName}
          installed={Boolean(account.installed[bundle.id])}
          busy={stage[bundle.id] === 'downloading' || stage[bundle.id] === 'verifying'}
          onInstall={() => confirm(bundle)}
          locale={prefs.language}
        />
      ) : null}

      {supported ? (
        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text variant="title">{bundle ? t('extensions.bundle') : t('extensions.title')}</Text>
            <Text variant="caption" tone="faint">
              {t('extensions.count', { installed: installedCount, total: entries.length })}
            </Text>
          </View>

          {loading && entries.length === 0 ? (
            <ActivityIndicator color={theme.accent} style={{ paddingVertical: 24 }} />
          ) : null}

          {!loading && entries.length === 0 ? (
            <View style={[styles.notice, { backgroundColor: theme.raised, borderColor: theme.line }]}>
              <Text variant="title">{t('extensions.emptyTitle')}</Text>
              <Text variant="small" tone="muted">
                {t('extensions.emptyBody')}
              </Text>
            </View>
          ) : null}

          {entries.map(entry => {
            const installed = account.installed[entry.id]
            const verdict = verdictFor(account, entry)
            const busy =
              stage[entry.id] === 'downloading' ||
              stage[entry.id] === 'verifying' ||
              stage[entry.id] === 'staging'
            const open = expanded === entry.id
            return (
              <View
                key={`${entry.id}@${entry.version}`}
                style={[styles.row, { backgroundColor: theme.raised, borderColor: theme.line }]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={localized(entry.name, prefs.language) ?? entry.id}
                  onPress={() => setExpanded(open ? null : entry.id)}
                  style={styles.rowHead}
                >
                  <View style={[styles.rowIcon, { backgroundColor: theme.sunken }]}>
                    <Download color={installed ? theme.success : theme.accent} size={19} />
                  </View>
                  <View style={styles.rowText}>
                    <Text variant="body" numberOfLines={1} style={styles.rowTitle}>
                      {localized(entry.name, prefs.language) ?? entry.id}
                    </Text>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {localized(entry.description ?? undefined, prefs.language) ??
                        entry.id}
                    </Text>
                    {updates[entry.id] ? (
                      <Text variant="caption" tone="accent">
                        {t('extensions.updateAvailable')}
                      </Text>
                    ) : null}
                  </View>
                  {installed && verdict.action === 'none' && installed.capabilities?.length ? (
                    <View style={styles.installedTag}>
                      <Check color={theme.success} size={14} />
                      <Text variant="caption" style={{ color: theme.success }}>
                        {t('extensions.installed')}
                      </Text>
                    </View>
                  ) : entry.incompatible ? (
                    <TriangleAlert color={theme.faint} size={18} />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('extensions.install')}
                      disabled={busy}
                      onPress={() => confirm(entry)}
                      style={[
                        styles.rowInstall,
                        verdict.reason === 'ignored'
                          ? // Ignoring is a decision the person made; the row keeps a
                            // quiet way back, not another orange call to action.
                            { backgroundColor: theme.sunken, opacity: busy ? 0.6 : 1 }
                          : { backgroundColor: theme.accent, opacity: busy ? 0.6 : 1 },
                      ]}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color={theme.accentInk} />
                      ) : (
                        <Text
                          variant="caption"
                          style={{
                            color: verdict.reason === 'ignored' ? theme.muted : theme.accentInk,
                            fontWeight: '700',
                          }}
                        >
                          {verdict.action === 'update' ? t('extensions.update') : t('extensions.install')}
                        </Text>
                      )}
                    </Pressable>
                  )}
                </Pressable>

                {open ? (
                  <View style={[styles.detail, { borderTopColor: theme.line }]}>
                    <Detail label={prefs.language === 'zh' ? '版本与来源' : 'Version and source'}
                      values={[`${entry.version} · ${entry.publisher ?? entry.id}`]} theme={theme} />
                    <Detail label={t('extensions.permissions')} values={entry.permissions} theme={theme} />
                    <Detail label={t('extensions.capabilities')} values={entry.capabilities} theme={theme} />
                    {entry.requires.length > 0 ? (
                      <Detail
                        label={t('extensions.requires')}
                        values={entry.requires.map(item => `${item.id} ${item.range}`)}
                        theme={theme}
                      />
                    ) : null}
                    {entry.incompatible ? (
                      <Text variant="caption" tone="danger">
                        {t('extensions.incompatible')}
                      </Text>
                    ) : null}
                    {installed?.document.navigation?.tabs?.length && !entry.incompatible ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void setMain(account.mainExperience === entry.id ? null : entry.id)}
                        style={[styles.button, { borderColor: theme.line, minHeight: 48 }]}
                      >
                        <Text variant="caption" tone="accent">
                          {account.mainExperience === entry.id
                            ? (prefs.language === 'zh' ? '恢复默认导航' : 'Restore default navigation')
                            : (prefs.language === 'zh' ? '设为主体验' : 'Use as main experience')}
                        </Text>
                      </Pressable>
                    ) : null}
                    <View style={styles.actions}>
                      {installed && verdict.action === 'none' ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void remove(entry.id)}
                          style={[styles.button, { borderColor: theme.line }]}
                        >
                          <Trash2 color={theme.danger} size={15} />
                          <Text variant="caption" style={{ color: theme.danger }}>
                            {t('extensions.remove')}
                          </Text>
                        </Pressable>
                      ) : null}
                      {!installed && verdict.reason !== 'ignored' ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => void ignore(entry)}
                          style={[styles.button, { borderColor: theme.line }]}
                        >
                          <Text variant="caption" tone="faint">
                            {t('extensions.ignore')}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>
            )
          })}

          {error ? (
            <Pressable onPress={() => void refresh()} style={styles.errorRow}>
              <Text variant="caption" tone="danger">
                {t('extensions.installFailed', { message: error.message })}
              </Text>
              <Text variant="caption" tone="accent">
                {t('common.retry')}
              </Text>
            </Pressable>
          ) : null}

          {orphans.length > 0 ? (
            <View style={styles.orphans}>
              <Text variant="caption" tone="muted">
                {t('extensions.orphans')}
              </Text>
              {orphans.map(id => (
                <View
                  key={id}
                  style={[styles.row, { backgroundColor: theme.raised, borderColor: theme.line }]}
                >
                  <View style={styles.rowHead}>
                    <View style={[styles.rowIcon, { backgroundColor: theme.sunken }]}>
                      <TriangleAlert color={theme.danger} size={18} />
                    </View>
                    <View style={styles.rowText}>
                      <Text variant="body" numberOfLines={1} style={styles.rowTitle}>
                        {id}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={2}>
                        {t('extensions.orphanBody')}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('extensions.remove')}
                      onPress={() => void remove(id)}
                      style={[styles.rowInstall, { backgroundColor: theme.sunken }]}
                    >
                      <Text variant="caption" style={{ color: theme.danger, fontWeight: '700' }}>
                        {t('extensions.remove')}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          <Text variant="caption" tone="faint" style={styles.footer}>
            {t('extensions.footer')}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  )
}

function Detail({
  label,
  values,
  theme,
}: {
  label: string
  values: string[]
  theme: ReturnType<typeof useApp>['theme']
}) {
  return (
    <View style={styles.detailRow}>
      <Text variant="caption" tone="faint" style={styles.detailLabel}>
        {label}
      </Text>
      <Text variant="caption" tone="muted" style={{ flex: 1 }}>
        {values.length > 0 ? values.join(' · ') : '—'}
      </Text>
    </View>
  )
}

function BundleCard({
  entry,
  serverName,
  installed,
  busy,
  onInstall,
  locale,
}: {
  entry: CatalogEntry
  serverName: string
  installed: boolean
  busy: boolean
  onInstall: () => void
  locale: string
}) {
  const { theme } = useApp()
  return (
    <View style={styles.bundle}>
      <LinearGradient
        colors={[theme.sunken, theme.stage]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.bundleBody}>
        <View style={styles.bundleSource}>
          <Monitor color={media.white} size={13} />
          <Text variant="caption" tone="white">
            {t('extensions.from', { server: serverName })}
          </Text>
        </View>
        <Text variant="heading" tone="white">
          {localized(entry.name, locale) ?? entry.id}
        </Text>
        <Text variant="caption" tone="white">
          {t('extensions.bundleBody', { count: entry.members?.length ?? 0 })}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={installed || busy}
          onPress={onInstall}
          style={[
            styles.bundleButton,
            { backgroundColor: installed ? theme.sunken : theme.accent },
          ]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={theme.accentInk} />
          ) : (
            <Text
              variant="body"
              style={{ color: installed ? theme.muted : theme.accentInk, fontWeight: '700' }}
            >
              {installed ? t('extensions.installed') : t('extensions.installAll')}
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  )
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname
  } catch {
    return baseUrl
  }
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  title: { flex: 1 },
  notice: { gap: space.sm, padding: space.lg, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg },
  section: { gap: space.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  bundle: { overflow: 'hidden', borderRadius: radius.lg, minHeight: 190 },
  bundleBody: { flex: 1, justifyContent: 'flex-end', gap: 6, padding: space.lg },
  bundleSource: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bundleButton: {
    marginTop: space.sm,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  row: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, overflow: 'hidden' },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, minHeight: 64 },
  rowIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontWeight: '600' },
  installedTag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowInstall: {
    minHeight: 34,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  detail: { gap: 8, padding: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  detailRow: { flexDirection: 'row', gap: 10 },
  detailLabel: { width: 72 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 4 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
  },
  errorRow: { gap: 4, paddingVertical: space.sm },
  footer: { marginTop: space.md, lineHeight: 18, fontSize: type.caption },
  orphans: { marginTop: space.md, gap: space.sm },
})

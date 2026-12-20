import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AppState } from 'react-native'

import type { Connection } from '../api.ts'
import { ApiError } from '../api.ts'
import { useApp } from '../AppContext'
import { deviceArch } from './deviceArch'
import {
  fetchEvents,
  fetchPreview,
  fetchUnifiedCatalog,
  isMissingEndpoint,
  type CatalogEntry,
  type CatalogResponse,
} from './api.ts'
import {
  installPackage,
  installUnifiedFromCatalog,
  InstallError,
  type InstallStage,
} from './install.ts'
import { HOST_API, rangeMatches } from './schema.ts'
import { buildNavigation, type InstalledDoc, type NavModel } from './navigation.ts'
import {
  accountKey,
  accountOf,
  catalogChoices,
  installationStillCurrent,
  stillOffered,
  emptyAccount,
  ignoredKey,
  verdictFor,
  withIgnored,
  withInstalls,
  withMainExperience,
  withPreference,
  withRemoved,
  withRevokedGrants,
  withRevision,
  withSafeBoot,
  withServer,
  withWithdrawals,
  type AccountState,
  type ExtensionState,
  type InstallRecord,
} from './state.ts'
import {
  buildDeviceEnvironment,
  catalogWithdrawals,
  incompatibleKeys,
  mergeUnifiedCatalog,
  toCatalogEntry,
} from './unified.ts'
import {
  requirementsByPackage,
  resolveHostView,
  type HostViewOptions,
  type SafeBootReason,
} from './safeBoot.ts'
import { useHistoryDelivery } from './delivery'
import { loadExtensionState, saveExtensionState, clearExtensionState } from './storage.ts'

/**
 * What the installed packages are, and what this phone did with them.
 *
 * The provider owns three things the screens should not each keep: the catalog
 * as last fetched, this account's install state on this device, and the composed
 * navigation. A package that the server publishes does not appear anywhere until
 * the person confirms it here.
 */

export interface Notice {
  revision: number
  added: string[]
}

export interface InstallRequestOptions {
  /**
   * The confirmation dialog already showed the permissions the preview said
   * would be added. Unified installs require this when new permissions appear.
   */
  confirmedPermissions?: boolean
}

export interface ExtensionValue {
  ready: boolean
  /** The server has an extension surface this build understands. */
  supported: boolean
  catalog: CatalogResponse | null
  account: AccountState
  state: ExtensionState | null
  docs: InstalledDoc[]
  nav: NavModel
  /** Host-level safe boot: optional experiences are skipped, installs/grants/data kept. */
  safeBoot: boolean
  /** Why safe boot is on (`explicit`, or why the main experience is unavailable). */
  safeBootReason: SafeBootReason | null
  loading: boolean
  error: ApiError | null
  stage: Record<string, InstallStage>
  notice: Notice | null
  /** Versions newer than the installed one, keyed by package id. */
  updates: Record<string, CatalogEntry>
  refresh: () => Promise<void>
  install: (entry: CatalogEntry, options?: InstallRequestOptions) => Promise<void>
  ignore: (entry: CatalogEntry) => Promise<void>
  remove: (id: string) => Promise<void>
  revokeGrants: (id: string) => Promise<void>
  setMain: (id: string | null) => Promise<void>
  setPreference: (patch: { lastTab?: string | null; startup?: string | null; endPolicy?: string | null }) => Promise<void>
  /** Enter or leave safe boot. Never uninstalls, re-grants or deletes data. */
  setSafeBoot: (active: boolean) => Promise<void>
  dismissNotice: () => void
  /** Recovery entry: forget this device's installs, keep the account. */
  reset: () => Promise<void>
}

const ExtensionContext = createContext<ExtensionValue | null>(null)



export function ExtensionsProvider({ children }: { children: ReactNode }) {
  const { connection } = useApp()
  const [state, setState] = useState<ExtensionState | null>(null)
  const [catalogState, setCatalogState] = useState<{ owner: Connection; value: CatalogResponse } | null>(null)
  const catalog = catalogState && catalogState.owner === connection ? catalogState.value : null
  const [checked, setChecked] = useState<Connection | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [supported, setSupported] = useState(true)
  const [stage, setStage] = useState<Record<string, InstallStage>>({})
  const [notice, setNotice] = useState<Notice | null>(null)

  const connectionRef = useRef<Connection | null>(connection)
  connectionRef.current = connection
  const stateRef = useRef<ExtensionState | null>(null)

  useEffect(() => {
    let active = true
    void loadExtensionState().then(loaded => {
      if (active) { stateRef.current = loaded; setState(loaded) }
    })
    return () => {
      active = false
    }
  }, [])

  const serverId = useMemo(() => {
    if (!connection) return null
    return catalog?.server_id ?? null
  }, [catalog?.server_id, connection])

  const key = useMemo(() => {
    if (!connection || !serverId) return null
    return accountKey(serverId, connection.user.id)
  }, [connection, serverId])

  const account = useMemo(() => {
    if (!state || !key) return emptyAccount()
    return state.accounts[key] ?? emptyAccount()
  }, [key, state])

  // Effective view: broken/unavailable packages are dropped from composition,
  // and an unavailable main experience falls back to the default interface.
  // The raw install records stay untouched for the extension centre.
  const requirements = useMemo(
    () => requirementsByPackage(catalog?.entries ?? []),
    [catalog?.entries],
  )
  const incompatible = useMemo(
    () => incompatibleKeys(catalog?.entries ?? []),
    [catalog?.entries],
  )
  const hostOptions = useMemo<HostViewOptions>(
    () => ({ incompatibleKeys: incompatible, requirementsByPackage: requirements }),
    [incompatible, requirements],
  )
  const hostView = useMemo(() => resolveHostView(account, hostOptions), [account, hostOptions])
  useHistoryDelivery(connection, catalog?.server_id ?? null, account, hostOptions)
  const writes = useRef(Promise.resolve())
  const apply = useCallback((updater: (current: ExtensionState) => ExtensionState) => {
    const commit = writes.current.then(async () => {
      const current = stateRef.current
      if (!current) return
      const next = updater(current)
      if (next === current) return
      await saveExtensionState(next)
      stateRef.current = next
      setState(next)
    })
    writes.current = commit.catch(() => setError(new ApiError(0, 'storage', 'Could not save extension settings.')))
    return commit
  }, [])
  const latestCatalog = useRef<CatalogResponse | null>(null)
  const refreshNumber = useRef(0)
  const refresh = useCallback(async () => {
    const live = connectionRef.current
    if (!live) return
    const seq = ++refreshNumber.current
    setLoading(true)
    try {
      // Opt-in unified catalogue. An older server ignores the extra query
      // parameters and answers with the legacy list only, so the old
      // experience flow keeps working without a separate fallback request.
      const arch = deviceArch()
      const next = await fetchUnifiedCatalog(live, HOST_API, arch)
      // A catalog asked of one server must never be installed into another
      // account that was signed in while the answer was travelling.
      if (connectionRef.current !== live || seq !== refreshNumber.current) return
      latestCatalog.current = next
      const serverKey = accountKey(next.server_id, live.user.id)
      const previousRevision = stateRef.current?.accounts[serverKey]?.revision ?? 0
      // Legacy and unified withdrawals are applied before previews, so a
      // package that just disappeared is not reported as installed to the
      // server when the remaining packages are evaluated.
      const withdrawals = catalogWithdrawals(next)
      await apply(current => {
        const updated = withRevision(withServer(current, live.baseUrl, next.server_id), serverKey, next.revision)
        return withWithdrawals(updated, serverKey, withdrawals)
      })
      if (connectionRef.current !== live || seq !== refreshNumber.current) return
      // Server-side pure preview per unified package, against this device's
      // installed/grants snapshot. The server stores no device choice and does
      // not install or grant anything. One failed preview marks that entry
      // not-installable; the rest of the catalogue is unaffected.
      const unified = next.unified ?? []
      let mapped: CatalogEntry[] = []
      if (unified.length > 0) {
        const environment = buildDeviceEnvironment(
          stateRef.current?.accounts[serverKey] ?? emptyAccount(),
          { arch },
        )
        mapped = await Promise.all(
          unified.map(async item => {
            try {
              const preview = await fetchPreview(live, {
                id: item.id,
                version: item.version,
                environment,
              })
              return toCatalogEntry(item, preview)
            } catch (cause) {
              const code =
                cause instanceof ApiError ? cause.code || 'preview_failed' : 'preview_failed'
              return toCatalogEntry(item, null, { failure: code })
            }
          }),
        )
      }
      if (connectionRef.current !== live || seq !== refreshNumber.current) return
      const merged: CatalogResponse = mergeUnifiedCatalog(next, mapped)
      setCatalogState({ owner: live, value: merged })
      setSupported(true)
      setError(null)
      // A new revision with entries this phone has never seen is the one thing
      // worth a notice. It never installs anything by itself.
      if (next.revision > previousRevision) {
        const accountNow = stateRef.current?.accounts[serverKey]
        const added = catalogChoices(merged.entries, accountNow)
          .filter(entry => !accountNow?.ignored[ignoredKey(entry.id, entry.version)] && accountNow?.installed[entry.id]?.version !== entry.version)
          .map(entry => entry.id)
        setNotice(added.length ? { revision: next.revision, added } : null)
      }
    } catch (cause) {
      if (connectionRef.current !== live || seq !== refreshNumber.current) return
      if (isMissingEndpoint(cause)) {
        // An older server has no extension surface. The pure client keeps
        // working; the extension centre explains instead of showing an error.
        latestCatalog.current = null
        setSupported(false)
        setCatalogState(null)
        setError(null)
      } else if (cause instanceof ApiError) {
        setError(cause)
      }
    } finally {
      if (seq === refreshNumber.current && connectionRef.current === live) { setLoading(false); setChecked(live) }
    }
  }, [apply])

  useEffect(() => {
    if (!connection || !state) return
    void refresh()
  }, [connection, refresh, state !== null])

  useEffect(() => {
    if (!connection || !catalog) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const listen = async () => {
      const started = Date.now()
      let delay = 0
      try {
        const response = await fetchEvents(connection, catalog.revision, controller.signal)
        if (controller.signal.aborted) return
        if (response.revision !== catalog.revision) await refresh()
        else if (Date.now() - started < 1000) delay = 30_000
      } catch {
        delay = 10_000
      }
      if (!controller.signal.aborted) timer = setTimeout(() => void listen(), delay)
    }
    void listen()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [catalog, connection, refresh])
  useEffect(() => {
    setNotice(null)
    setStage({})
    setError(null)
    const sub = AppState.addEventListener('change', next => {
      if (next === 'active') void refresh()
    })
    return () => sub.remove()
  }, [connection, refresh])

  const install = useCallback(
    async (entry: CatalogEntry, options: InstallRequestOptions = {}) => {
      const live = connectionRef.current
      if (!live || !key || live !== connection || !catalog) return
      const alive = () => connectionRef.current === live
      setStage(current => ({ ...current, [entry.id]: 'confirmed' }))
      try {
        // A bundle is a locked set and installs as one transaction: download and
        // verify every member first, then commit all of them (plus the bundle
        // record) in a single state update. A member that fails, or a sign-out
        // during the download, leaves the previous installs untouched instead of
        // half a navigation bar.
        const records: InstallRecord[] = []
        const requested = [entry, ...(entry.members ?? []).map(member => {
          const target = catalog.entries.find(item => item.id === member.id && item.version === member.version && item.status === 'published')
          if (!target) throw new InstallError('failed', 'dependency_invalid', `${member.id} ${member.version}`)
          return target
        })]
        const validate = (current: AccountState) => {
          const versions = new Map(Object.values(current.installed).map(item => [item.id, item.version]))
          for (const pkg of requested) versions.set(pkg.id, pkg.version)
          for (const pkg of catalog.entries) {
            if (versions.get(pkg.id) !== pkg.version) continue
            const missing = pkg.requires.find(dep => !rangeMatches(dep.range, versions.get(dep.id) ?? ''))
            if (missing) throw new InstallError('failed', 'dependency_invalid', `${pkg.id} → ${missing.id} ${missing.range}`)
            const conflict = pkg.conflicts.find(id => versions.has(id))
            if (conflict) throw new InstallError('failed', 'conflict', `${pkg.id} / ${conflict}`)
          }
        }
        const currentAccount = stateRef.current?.accounts[key] ?? account
        validate(currentAccount)
        if (entry.kind === 'bundle' && (entry.members?.length ?? 0) > 0) {
          for (const member of entry.members ?? []) {
            const target = catalog?.entries.find(
              item => item.id === member.id && item.version === member.version,
            )
            if (!target) {
              throw new InstallError(
                'failed',
                'dependency_invalid',
                `The bundle needs ${member.id} ${member.version}, which the server does not offer.`,
              )
            }
            const current = currentAccount.installed[member.id]
            if (current?.version === member.version && current.digest === target.digest && current.capabilities?.length) continue
            setStage(prev => ({ ...prev, [member.id]: 'confirmed' }))
            const memberRecord = await installPackage(live, target, current, {
              onStage: next => setStage(prev => ({ ...prev, [member.id]: next })),
            })
            if (!alive()) {
              throw new InstallError('failed', 'cancelled', 'The account changed during the install.')
            }
            records.push(memberRecord)
          }
        }
        const previous = currentAccount.installed[entry.id]
        let record: InstallRecord
        if (entry.format === 'localreel.package') {
          // Re-evaluate the unified package right before installing: the
          // catalogue verdict was computed at refresh time and the device may
          // have changed since (another install, a removal, a new grant). A
          // package that no longer selects exactly one usable declarative
          // component, or that now asks for new permissions without the
          // dialog's confirmation, is refused before anything is downloaded.
          record = await installUnifiedFromCatalog(
            live,
            entry,
            buildDeviceEnvironment(currentAccount),
            {
              previous,
              confirmedPermissions: options.confirmedPermissions === true,
              onStage: (next, progress) => {
                setStage(current => ({ ...current, [entry.id]: next }))
                void progress
              },
            },
          )
        } else {
          record = await installPackage(live, entry, previous, {
            onStage: (next, progress) => {
              setStage(current => ({ ...current, [entry.id]: next }))
              void progress
            },
          })
        }
        if (!alive()) {
          throw new InstallError('failed', 'cancelled', 'The account changed during the install.')
        }
        records.push(record)
        await apply(current => {
          if (!alive()) throw new InstallError('failed', 'cancelled', 'Account changed')
          const account = current.accounts[key] ?? emptyAccount()
          const fresh = latestCatalog.current
          if (!fresh || fresh.server_id !== catalog.server_id ||
              !stillOffered(requested, [...fresh.entries, ...(fresh.unified ?? [])], catalogWithdrawals(fresh)) ||
              !installationStillCurrent(currentAccount, account, requested)) {
            throw new InstallError('failed', 'cancelled', 'Installed packages changed. Review the installation again.')
          }
          validate(account)
          let next = withInstalls(current, key, records)
          const candidate = Object.values(next.accounts[key]!.installed)
          const routes = buildNavigation(candidate)
          const conflict = routes.conflicts.find(value => !['page:library', 'page:profile', 'page:settings', 'page:extensions'].includes(value))
          if (conflict) throw new InstallError('failed', 'conflict', conflict)
          // A package that reorganises the bar becomes the main experience when
          // the person has not chosen one; an existing choice is never replaced
          // by an update.
          if (!account.mainExperience && (record.document.navigation?.tabs?.length ?? 0) > 0) {
            next = withMainExperience(next, key, record.id)
          }
          return next
        })
        setError(null)
      } catch (cause) {
        if (!alive()) return
        setStage(current => ({ ...current, [entry.id]: 'failed' }))
        if (cause instanceof InstallError) {
          setError(new ApiError(0, cause.code, cause.message))
        } else if (cause instanceof ApiError) {
          setError(cause)
        } else {
          setError(new ApiError(0, 'unknown', cause instanceof Error ? cause.message : 'Install failed.'))
        }
      }
    },
    [account, apply, catalog, connection, key],
  )

  const ignore = useCallback(
    async (entry: CatalogEntry) => {
      if (!key) return
      await apply(current => withIgnored(current, key, entry.id, entry.version, Date.now()))
      setNotice(null)
    },
    [apply, key],
  )

  const remove = useCallback(
    async (id: string) => {
      if (!key) return
      await apply(current => withRemoved(current, key, id))
      setStage(current => {
        const next = { ...current }
        delete next[id]
        return next
      })
    },
    [apply, key],
  )

  const setMain = useCallback(
    async (id: string | null) => {
      if (!key) return
      await apply(current => withMainExperience(current, key, id))
    },
    [apply, key],
  )

  const revokeGrants = useCallback(
    async (id: string) => {
      if (!key) return
      await apply(current => withRevokedGrants(current, key, id))
    },
    [apply, key],
  )

  const setPreference = useCallback(
    async (patch: { lastTab?: string | null; startup?: string | null; endPolicy?: string | null }) => {
      if (!key) return
      await apply(current => withPreference(current, key, patch))
    },
    [apply, key],
  )

  const setSafeBoot = useCallback(
    async (active: boolean) => {
      if (!key) return
      await apply(current => withSafeBoot(current, key, active))
    },
    [apply, key],
  )

  const dismissNotice = useCallback(() => setNotice(null), [])

  const reset = useCallback(async () => {
    await clearExtensionState()
    stateRef.current = null
    setState(null)
    setCatalogState(null)
    setStage({})
    setNotice(null)
    const reloaded = await loadExtensionState()
    stateRef.current = reloaded
    setState(reloaded)
  }, [])

  // The host composes only from docs that still work here. While safe boot is
  // active this is empty, so the host's own tabs (library, extensions, profile)
  // are used and every optional experience is skipped; installs, grants and
  // cached documents stay in `account`.
  const docs: InstalledDoc[] = hostView.docs

  const nav = useMemo(
    () =>
      buildNavigation(hostView.docs, hostView.mainId, {
        installedIds: new Set(hostView.docs.map(doc => doc.id)),
        // The host implements the whole capability list; a when.capability
        // clause therefore depends on this build, not on which package is on.
        capabilities: new Set(hostView.docs.flatMap(doc => doc.capabilities ?? [])),
      }),
    [hostView],
  )

  const updates = useMemo(() => {
    const map: Record<string, CatalogEntry> = {}
    for (const entry of catalogChoices(catalog?.entries ?? [], account)) {
      const verdict = verdictFor(account, entry)
      if (verdict.action === 'update') map[entry.id] = entry
    }
    return map
  }, [account, catalog?.entries])

  const value = useMemo<ExtensionValue>(
    () => ({
      ready: state !== null && (!connection || checked === connection),
      supported,
      catalog,
      account,
      state,
      docs,
      nav,
      safeBoot: hostView.safeBoot,
      safeBootReason: hostView.reason,
      loading,
      error,
      stage,
      notice,
      updates,
      refresh,
      install,
      ignore,
      remove,
      revokeGrants,
      setMain,
      setPreference,
      setSafeBoot,
      dismissNotice,
      reset,
    }),
    [
      account,
      catalog,
      checked,
      connection,
      dismissNotice,
      docs,
      error,
      hostView,
      ignore,
      install,
      loading,
      nav,
      notice,
      refresh,
      remove,
      revokeGrants,
      reset,
      setMain,
      setSafeBoot,
      setPreference,
      stage,
      state,
      supported,
      updates,
    ],
  )

  return <ExtensionContext.Provider value={value}>{children}</ExtensionContext.Provider>
}

export function useExtensions(): ExtensionValue {
  const value = useContext(ExtensionContext)
  if (!value) throw new Error('useExtensions must be used inside ExtensionsProvider')
  return value
}

/** Helper for the screens: is this package installed, and at which version? */
export function installedVersion(account: AccountState, id: string): string | null {
  return account.installed[id]?.version ?? null
}

/** Helper for the extension centre: the reason a package cannot be installed. */
export function blockedReason(account: AccountState, entry: CatalogEntry): string | null {
  const verdict = verdictFor(account, entry)
  if (verdict.action !== 'none') return null
  if (verdict.reason === 'ignored') {
    return account.ignored[ignoredKey(entry.id, entry.version)] !== undefined ? 'ignored' : null
  }
  if (verdict.reason === 'incompatible') return 'incompatible'
  if (verdict.reason === 'withdrawn') return 'withdrawn'
  return null
}

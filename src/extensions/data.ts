import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { fetchFolders, fetchMedia, type LibraryFolder } from '../api'
import { useApp } from '../AppContext'
import type { Media } from '../types'

/**
 * Data the host serves to a package's page tree.
 *
 * A package names a binding such as `library.media`; the host resolves it with
 * its own authenticated session. There is no way for a package to point at a URL
 * of its own, and a slow or failed fetch stays inside the node that asked for it.
 */

export interface Paged<T> {
  items: T[]
  total: number
  loading: boolean
  error: string | null
  reload: () => void
  loadMore: () => void
  hasMore: boolean
}

export function usePagedMedia(options: {
  enabled?: boolean
  q?: string
  folder?: string
  filter?: 'favorites' | 'continue' | 'liked'
  sort?: string
  pageSize?: number
}): Paged<Media> {
  const { connection } = useApp()
  const { q, folder, filter, sort, enabled = true } = options
  const pageSize = options.pageSize ?? 40
  const [items, setItems] = useState<Media[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const request = useRef(0)
  const busy = useRef(false)
  // The connection the hook is rendering for. A page that was asked of the
  // previous server or account must not be appended to the new list.
  const live = useRef(connection)
  live.current = connection

  useEffect(() => {
    const id = ++request.current
    busy.current = false
    setItems([])
    setTotal(0)
    if (!connection || !enabled) return
    let cancelled = false
    setLoading(true)
    setError(null)
    const load = (attemptNumber: number): Promise<void> =>
      fetchMedia(connection, { q, folder, filter, sort, limit: pageSize, offset: 0 })
      .then(page => {
        if (cancelled || request.current !== id) return
        setItems(page.items)
        setTotal(page.total)
      })
      .catch(cause => {
        if (cancelled || request.current !== id) return
        // One retry: a page opened while the session is still warming up used
        // to sit on a spinner forever, which reads as a blank screen.
        if (attemptNumber === 0) {
          return new Promise(resolve => setTimeout(resolve, 400)).then(() => cancelled ? undefined : load(1))
        }
        setError(cause instanceof Error ? cause.message : 'The library could not be loaded.')
      })
    void load(0)
      .finally(() => {
        if (!cancelled && request.current === id) setLoading(false)
      })
    return () => {
      cancelled = true
      request.current++
    }
  }, [attempt, connection, enabled, filter, folder, pageSize, q, sort])

  const reload = useCallback(() => setAttempt(value => value + 1), [])

  const loadMore = useCallback(() => {
    if (!enabled || loading || !connection || busy.current) return
    if (items.length >= total) return
    busy.current = true
    const startedFor = connection
    const id = request.current
    void fetchMedia(connection, { q, folder, filter, sort, limit: pageSize, offset: items.length })
      .then(page => {
        if (live.current !== startedFor || request.current !== id) return
        setItems(current => {
          const seen = new Set(current.map(item => item.id))
          return [...current, ...page.items.filter(item => !seen.has(item.id))]
        })
        setTotal(page.total)
      })
      .catch(cause => {
        if (request.current === id) setError(String(cause))
      })
      .finally(() => {
        if (request.current === id) busy.current = false
      })
  }, [connection, enabled, filter, folder, items.length, loading, pageSize, q, sort, total])

  return {
    items,
    total,
    loading,
    error,
    reload,
    loadMore,
    hasMore: items.length < total,
  }
}

export function useFolders(enabled = true): Paged<LibraryFolder> {
  const { connection } = useApp()
  const [items, setItems] = useState<LibraryFolder[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!connection || !enabled) return
    let active = true
    setLoading(true)
    void fetchFolders(connection)
      .then(result => {
        if (!active) return
        setItems(result.folders)
        setError(null)
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : 'The folders could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [attempt, connection, enabled])

  return {
    items,
    total: items.length,
    loading,
    error,
    reload: useCallback(() => setAttempt(value => value + 1), []),
    loadMore: () => {},
    hasMore: false,
  }
}

/** The folder a path belongs to, as the library names it: last segment. */
export function folderLabel(path: string): string {
  const clean = path.replaceAll('\\', '/').replace(/\/+$/, '')
  const segment = clean.split('/').filter(Boolean).pop()
  return segment ?? path
}

/** A stable key for a folder row: the path, never the label. */
export function folderKey(folder: LibraryFolder): string {
  return folder.path
}

export function useMediaIndex(items: Media[]): Map<number, Media> {
  return useMemo(() => new Map(items.map(item => [item.id, item])), [items])
}

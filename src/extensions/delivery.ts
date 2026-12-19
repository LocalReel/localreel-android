import { useEffect } from 'react'
import { AppState } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { ApiError, recordHistoryEvent, type Connection } from '../api'
import { accountKey, type AccountState } from './state'
import { historyOwnerKey, historyRecordOwner, type HostViewOptions } from './safeBoot'

type Event = Parameters<typeof recordHistoryEvent>[1]
type Target = { key: string; connection: Connection; grant: string }
let active: Target | null = null
let writes = Promise.resolve()
let inFlight = false
let retry: ReturnType<typeof setTimeout> | undefined
let delay = 1000

function serialize<T>(op: () => Promise<T>): Promise<T> {
  const pending = writes.then(op)
  writes = pending.then(() => undefined, () => undefined)
  return pending
}

async function read(target: Target): Promise<Event[]> {
  const json = await AsyncStorage.getItem(target.key)
  if (!json) return []
  const stored = JSON.parse(json)
  return stored.grant === target.grant && Array.isArray(stored.events) ? stored.events : []
}

async function write(target: Target, events: Event[]) {
  if (!events.length) return AsyncStorage.removeItem(target.key)
  await AsyncStorage.setItem(target.key, JSON.stringify({ grant: target.grant, events }))
}

async function drain() {
  const target = active
  if (!target || inFlight) return
  inFlight = true
  clearTimeout(retry)
  try {
    while (active === target) {
      const first = await serialize(async () => (await read(target))[0])
      if (!first || active !== target) return
      try {
        await recordHistoryEvent(target.connection, first)
      } catch (error) {
        // Invalid/deleted events cannot succeed on a later delivery.
        if (!(error instanceof ApiError && [400, 410, 422].includes(error.status))) throw error
      }
      if (active !== target) return
      await serialize(async () => {
        const events = await read(target)
        if (active === target) await write(target, events.filter(event => event.event_id !== first.event_id))
      })
      delay = 1000
    }
  } catch {
    if (active === target) {
      retry = setTimeout(() => void drain(), delay)
      delay = Math.min(60000, delay * 2)
    }
  } finally {
    inFlight = false
    if (active && active !== target) void drain()
  }
}

export async function enqueueHistory(connection: Connection, event: Event) {
  const target = active
  if (!target || target.connection !== connection) return
  await serialize(async () => {
    const events = await read(target)
    if (active !== target) return
    events.push(event)
    await write(target, events.slice(-1000))
  })
  void drain()
}

export function useHistoryDelivery(
  connection: Connection | null,
  serverId: string | null,
  account: AccountState,
  options: HostViewOptions = {},
) {
  // The same gate the host uses for navigation and history reads: capability
  // and grant on one installed package, and nothing while safe boot is active.
  const grant = historyOwnerKey(historyRecordOwner(account, options))
  useEffect(() => {
    if (!connection || !serverId) return
    const key = `localreel.pending.history.${accountKey(serverId, connection.user.id)}`
    if (!grant) {
      void serialize(() => AsyncStorage.removeItem(key)).catch(() => {})
      return
    }
    const target = { key, connection, grant }
    active = target
    delay = 1000
    void drain()
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void drain()
    })
    return () => {
      sub.remove()
      clearTimeout(retry)
      if (active === target) active = null
    }
  }, [connection, serverId, grant])
}

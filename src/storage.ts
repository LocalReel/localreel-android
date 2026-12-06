import * as SecureStore from 'expo-secure-store'

import type { Connection } from './api'
import type { User } from './types'

const CONNECTION_KEY = 'localreel.connection.v1'

/**
 * The server URL and device token live in the Android keystore.
 *
 * SecureStore is small-value storage backed by the platform keystore; the
 * connection record is a handful of short fields. The token is never written to
 * AsyncStorage or a log.
 */
export async function loadConnection(): Promise<Connection | null> {
  try {
    const raw = await SecureStore.getItemAsync(CONNECTION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Connection>
    if (
      typeof parsed.baseUrl !== 'string' ||
      typeof parsed.token !== 'string' ||
      !parsed.user ||
      typeof parsed.user.id !== 'number'
    ) {
      return null
    }
    return {
      baseUrl: parsed.baseUrl,
      token: parsed.token,
      user: parsed.user as User,
      serverName: parsed.serverName,
    }
  } catch {
    return null
  }
}

export async function saveConnection(connection: Connection): Promise<void> {
  await SecureStore.setItemAsync(CONNECTION_KEY, JSON.stringify(connection))
}

export async function clearConnection(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(CONNECTION_KEY)
  } catch {
    // Signing out of the UI must not depend on the keystore being healthy.
  }
}

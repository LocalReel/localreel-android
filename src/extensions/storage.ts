import AsyncStorage from '@react-native-async-storage/async-storage'

import { emptyState, normalizeState, type ExtensionState } from './state.ts'

/**
 * Where the phone keeps what it installed.
 *
 * Separate from `preferences.ts` and from SecureStore: this is device state that
 * a package install may grow, it is not secret, and losing it must never log the
 * person out. It is also separate from the server: the server publishes, the
 * phone remembers its own answer.
 */

/**
 * A random label, not a secret: it only tells two phones apart in one catalog.
 * Math.random is the right tool; anything stronger would need a native module
 * for a value that guards nothing.
 */
function deviceLabel(): string {
  const bytes = new Uint8Array(16)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256)
  }
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return hex
}

const STATE_KEY = 'localreel.extensions.v1'
const DEVICE_KEY = 'localreel.extensions.device.v1'

let cached: ExtensionState | null = null

async function deviceId(): Promise<string> {
  const stored = await AsyncStorage.getItem(DEVICE_KEY)
  if (stored && stored.length >= 8) return stored
  const created = deviceLabel()
  await AsyncStorage.setItem(DEVICE_KEY, created)
  return created
}

export async function loadExtensionState(): Promise<ExtensionState> {
  if (cached) return cached
  try {
    const id = await deviceId()
    const raw = await AsyncStorage.getItem(STATE_KEY)
    cached = raw ? normalizeState(JSON.parse(raw), id) : emptyState(id)
  } catch {
    const id = await deviceId().catch(() => 'unknown-device')
    cached = emptyState(id)
  }
  return cached
}

export async function saveExtensionState(state: ExtensionState): Promise<void> {
  await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state))
  cached = state
}

/** Test and recovery entry: forget everything this phone installed. */
export async function clearExtensionState(): Promise<void> {
  cached = null
  await AsyncStorage.removeItem(STATE_KEY).catch(() => {})
}

import { NativeModules, Platform } from 'react-native'
import Constants from 'expo-constants'

import { detectDeviceArch, type DeviceArch } from './deviceArchPure'

export type { DeviceArch } from './deviceArchPure'

/** Read the current Android host's architecture hints from the runtime. */
export function deviceArch(): DeviceArch {
  const globals = globalThis as typeof globalThis & {
    process?: { arch?: string }
    __LOCALREEL_DEVICE_ARCH__?: string
  }
  const nativeModules = NativeModules as Record<string, { arch?: unknown } | undefined>
  return detectDeviceArch({
    nativeArch: nativeModules.LocalReelDeviceInfo?.arch,
    injectedArch: globals.__LOCALREEL_DEVICE_ARCH__,
    processArch: globals.process?.arch,
    expoExtra: (Constants as { expoConfig?: { extra?: unknown } }).expoConfig?.extra,
    platformConstants: (Platform.constants ?? {}) as Record<string, unknown>,
  })
}

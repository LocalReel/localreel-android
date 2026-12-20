export type DeviceArch = 'arm64' | 'x64' | 'x86'

export interface DeviceArchHints {
  nativeArch?: unknown
  injectedArch?: unknown
  processArch?: unknown
  expoExtra?: unknown
  platformConstants?: Record<string, unknown>
}

function normalize(value: unknown): DeviceArch | null {
  if (typeof value !== 'string') return null
  const text = value.toLowerCase()
  if (/^(arm64|aarch64)$/.test(text)) return 'arm64'
  if (/^(x64|x86_64|amd64)$/.test(text)) return 'x64'
  if (/^(x86|ia32|i386|i686)$/.test(text)) return 'x86'
  return null
}

/**
 * Resolve the Android ABI-facing preview arch from native/injected hints first,
 * then JavaScript runtime / Expo config, then Platform constants. Only if none
 * identifies the device do we retain arm64 as the conservative package ABI.
 */
export function detectDeviceArch(hints: DeviceArchHints): DeviceArch {
  const direct = [hints.nativeArch, hints.injectedArch, hints.processArch]
  for (const candidate of direct) {
    const normalized = normalize(candidate)
    if (normalized) return normalized
  }
  const extra = hints.expoExtra as Record<string, unknown> | undefined
  if (extra && typeof extra === 'object') {
    for (const candidate of [extra.deviceArch, extra.arch, extra.runtimeArch]) {
      const normalized = normalize(candidate)
      if (normalized) return normalized
    }
  }
  const constants = hints.platformConstants ?? {}
  for (const candidate of [constants.CPUArchitecture, constants.Architecture, constants.arch]) {
    const normalized = normalize(candidate)
    if (normalized) return normalized
  }
  // React Native's PlatformConstants exposes these on Android; emulator and
  // device fingerprints/models carry the ABI token (e.g. sdk_gphone64_x86_64).
  const text = [constants.Fingerprint, constants.Model, constants.Release, constants.Brand, constants.Manufacturer]
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
    .toLowerCase()
  if (/x86_64|x64/.test(text)) return 'x64'
  if (/arm64|aarch64/.test(text)) return 'arm64'
  if (/x86|i[3-6]86/.test(text)) return 'x86'
  return 'arm64'
}

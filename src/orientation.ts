import * as ScreenOrientation from 'expo-screen-orientation'

/**
 * Orientation, locked on purpose.
 *
 * Browsing is portrait; only the player turns the phone. Locking in one place
 * means no screen has to remember to restore a previous orientation, and a
 * hardware rotation while a sheet is open cannot leave the app sideways.
 */

let lastLock: 'portrait' | 'landscape' | null = null

export async function lockPortrait(): Promise<void> {
  if (lastLock === 'portrait') return
  lastLock = 'portrait'
  try {
    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
  } catch {
    // A device that refuses the lock keeps whatever the system chose; the
    // layout is still usable because nothing depends on being upright.
  }
}

export async function lockLandscape(): Promise<void> {
  if (lastLock === 'landscape') return
  lastLock = 'landscape'
  try {
    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT)
  } catch {
    // Same as above: the player still draws, just not rotated.
  }
}

/** Forget the cached lock, for a cold start. */
export function resetOrientationCache(): void {
  lastLock = null
}

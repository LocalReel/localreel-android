import type {
  ClientPlaybackCapabilities,
  PlaybackNegotiationRequest,
  PlaybackNetworkConditions,
  PlaybackRequestPreferences,
} from './types.ts'

/**
 * T05 (K05) playback capability probe and negotiation request builder for the
 * Android client.
 *
 * Pure functions only: no React Native, no native module, no network. Every
 * input is injectable so tests never depend on a handset, and a missing or
 * unrecognised player stack fails closed (no capability body is sent; playback
 * keeps using the legacy request).
 *
 * What this app can actually confirm without a handset probe:
 *
 * * `localreel-android` ships only on Android with `expo-video` 57.0.5
 *   (package.json + package-lock). That package's Android build bundles
 *   AndroidX Media3/ExoPlayer 1.9.0 with `media3-exoplayer-hls` and the
 *   default extractors (`DefaultExtractorsFactory` wires Mp4, Matroska,
 *   FLV, AVI, TS, ...; see evidence). The app already plays the old direct
 *   set — MP4/M4V, and WebM through the Matroska extractor — with it.
 * * The Android platform (minSdk 24) guarantees the decoders this app relies
 *   on: H.264 AVC, AAC-LC and MP3 are core media formats, and the software
 *   VP8/VP9/Opus/Vorbis decoders exist since Android 5.0/6.0. These are the
 *   codecs the old server already sends straight to this app.
 * * It cannot confirm HDR formats, bit depth, maximum resolution or bitrate
 *   from JS: `expo-video`/MediaCodec expose no such query to the app, and
 *   screen size is not a decoder limit. Those stay `unknown`.
 * * It cannot confirm subtitle rendering end to end: expo-video can show
 *   text tracks inside a container, but this app has no subtitle selection
 *   or sidecar ingestion path and no device run verifies it. Both subtitle
 *   dimensions stay `unknown`; unknown is never rewritten to `unsupported`.
 *
 * Codec/container declarations are exhaustive in the T04 model (a value not
 * listed is `unsupported`), so only the confirmed set is listed: anything else
 * makes the server prepare a target this client confirmed it can play rather
 * than gambling on a handset decoder.
 */

/** expo-video release whose Android backend this probe was verified against. */
export const VERIFIED_EXPO_VIDEO_VERSION = '57.0.5'
/** Media3/ExoPlayer release bundled by expo-video 57.0.5 on Android. */
export const VERIFIED_MEDIA3_VERSION = '1.9.0'

/** Platform facts the probe is allowed to rely on (injectable for tests). */
export interface PlaybackProbeFacts {
  /** `Platform.OS`; this app targets Android only. */
  platform?: string
  /** Player implementation the app renders with. */
  player?: string
  /** Installed expo-video version; `null`/mismatch fails the probe. */
  expoVideoVersion?: string | null
  /** Media3/ExoPlayer version bundled by expo-video; mismatch fails the probe. */
  media3Version?: string | null
}

/** The stack this repository actually pins and ships on Android. */
export const ANDROID_PLAYBACK_FACTS: Readonly<Required<PlaybackProbeFacts>> = Object.freeze({
  platform: 'android',
  player: 'expo-video',
  expoVideoVersion: VERIFIED_EXPO_VIDEO_VERSION,
  media3Version: VERIFIED_MEDIA3_VERSION,
})

/**
 * The conservative Android/expo-video capability declaration.
 *
 * Containers, video codecs and audio codecs are exactly the set the old
 * server already direct-plays to this app (plus `m4v`, which the old path
 * also sends direct), so enabling negotiation cannot make previously direct
 * media take a processing path. Everything the player stack cannot be asked
 * about is `unknown`.
 */
export function androidPlaybackCapabilities(): ClientPlaybackCapabilities {
  return {
    // Media3's default extractors parse MP4/M4V and Matroska/WebM; the app's
    // old direct path hands it MP4/M4V and WebM already.
    containers: { state: 'supported', values: ['mp4', 'm4v', 'webm'] },
    // H.264 AVC is a required Android decoder; VP8/VP9 have platform decoders
    // on this app's minimum OS and are direct-played today.
    video_codecs: { state: 'supported', values: ['h264', 'vp8', 'vp9'] },
    // AAC-LC, MP3 and the software Opus/Vorbis decoders; AAC-LC/MP3 are core
    // Android formats. AC-3/DTS/FLAC are not claimed.
    audio_codecs: { state: 'supported', values: ['aac', 'mp3', 'opus', 'vorbis'] },
    // HDR formats are device/display dependent and expo-video exposes no
    // capability query: unknown, never "unsupported".
    hdr: { state: 'unknown' },
    // Screen size is not a decoder ceiling; no resolution/bitrate/bit-depth
    // query exists. Unknown so the server does not assume a limit we cannot
    // confirm (it may require an explicit trial-original authorization).
    max_width: { state: 'unknown' },
    max_height: { state: 'unknown' },
    max_bit_depth: { state: 'unknown' },
    max_bitrate_bps: { state: 'unknown' },
    // No subtitle UI/rendering contract and no sidecar ingestion in the app
    // yet; not verified on a device. Unknown, not unsupported.
    embedded_subtitles: 'unknown',
    sidecar_subtitles: 'unknown',
    // expo-video's Android build includes media3-exoplayer-hls and the app's
    // compatible mode already plays HLS sources directly.
    hls: 'supported',
  }
}

function matchesVersion(value: string | null | undefined, expected: string): boolean {
  if (!value) return false
  const actual = /^(\d+)\.(\d+)\.(\d+)/.exec(value)
  const wanted = /^(\d+)\.(\d+)\.(\d+)/.exec(expected)
  if (!actual || !wanted) return false
  return actual[1] === wanted[1] && actual[2] === wanted[2] && actual[3] === wanted[3]
}

/**
 * Produce the client's capability declaration, or `null` when the probe
 * cannot confirm the player stack it was verified against.
 *
 * The Android app cannot query MediaCodec per device from JS, so "probing"
 * means checking the injected stack facts against the verified stack and
 * returning the conservative declaration above. Unknown platform, player or
 * version fails closed: the caller then sends no capability body and keeps
 * the legacy request, and never sends a stale/optimistic declaration.
 */
export function probePlaybackCapabilities(
  facts: PlaybackProbeFacts = ANDROID_PLAYBACK_FACTS,
): ClientPlaybackCapabilities | null {
  const platform = (facts.platform ?? '').trim().toLowerCase()
  const player = (facts.player ?? '').trim().toLowerCase()
  if (platform !== 'android') return null
  if (player !== 'expo-video') return null
  if (!matchesVersion(facts.expoVideoVersion, VERIFIED_EXPO_VIDEO_VERSION)) return null
  if (!matchesVersion(facts.media3Version, VERIFIED_MEDIA3_VERSION)) return null
  return androidPlaybackCapabilities()
}

const PREFERENCE_KEYS = [
  'allow_try_original_on_unknown',
  'allow_direct',
  'allow_remux',
  'allow_audio_transcode',
  'allow_video_transcode',
  'allow_burn_in',
  'degrade_acceptance',
  'save_data',
  'max_width',
  'max_height',
  'max_video_bitrate_bps',
] as const

const BOOLEAN_PREFERENCES = new Set<string>([
  'allow_try_original_on_unknown',
  'allow_direct',
  'allow_remux',
  'allow_audio_transcode',
  'allow_video_transcode',
  'allow_burn_in',
  'save_data',
])

const DEGRADE_ACCEPTANCE_VALUES = new Set<string>(['never', 'quality_only', 'allow_audio_only'])

/**
 * Keep only fields the T04 request subset knows, in the contract's order.
 * `null`/`undefined`/non-finite numbers mean "not declared" and are omitted so
 * the server applies its defaults; unknown keys are dropped rather than
 * forwarded. Returns `undefined` when nothing was declared.
 */
function normalizePreferences(
  preferences: PlaybackRequestPreferences | null | undefined,
): PlaybackRequestPreferences | undefined {
  if (!preferences) return undefined
  const source = preferences as Record<string, unknown>
  const clean: Record<string, unknown> = {}
  let any = false
  for (const key of PREFERENCE_KEYS) {
    const value = source[key]
    if (value === undefined || value === null) continue
    if (BOOLEAN_PREFERENCES.has(key)) {
      if (typeof value !== 'boolean') continue
      clean[key] = value
      any = true
      continue
    }
    if (key === 'degrade_acceptance') {
      if (typeof value !== 'string' || !DEGRADE_ACCEPTANCE_VALUES.has(value)) continue
      clean[key] = value
      any = true
      continue
    }
    // Numeric caps: 0/negative/NaN are not a usable ceiling; omit them.
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue
    clean[key] = value
    any = true
  }
  return any ? (clean as PlaybackRequestPreferences) : undefined
}

/**
 * A measured bandwidth only. Unknown (`null`/absent/0/non-finite) is omitted
 * rather than sent as `0` or fabricated; the server treats absent bandwidth
 * as unknown, not as a low-bandwidth condition.
 */
function normalizeNetwork(
  network: PlaybackNetworkConditions | null | undefined,
): PlaybackNetworkConditions | undefined {
  const bandwidth = network?.bandwidth_bps
  if (typeof bandwidth !== 'number' || !Number.isFinite(bandwidth) || bandwidth <= 0) {
    return undefined
  }
  return { bandwidth_bps: bandwidth }
}

/**
 * Build the T05 negotiation body from a capability declaration.
 *
 * Returns `undefined` when capabilities are unavailable — the caller's probe
 * returned nothing (disabled or failed) — which means "send the legacy
 * request without a body". `preferences` and `network` are optional and only
 * included when they carry declared values:
 *
 *   { version: 1, capabilities, preferences?, network? }
 *
 * The output is what `preparePlayback` serializes as the POST JSON body.
 */
export function buildNegotiationBody(
  capabilities: ClientPlaybackCapabilities | null | undefined,
  preferences?: PlaybackRequestPreferences | null,
  network?: PlaybackNetworkConditions | null,
): PlaybackNegotiationRequest | undefined {
  if (!capabilities) return undefined
  const body: PlaybackNegotiationRequest = { version: 1, capabilities }
  const cleanPreferences = normalizePreferences(preferences)
  if (cleanPreferences) body.preferences = cleanPreferences
  const cleanNetwork = normalizeNetwork(network)
  if (cleanNetwork) body.network = cleanNetwork
  return body
}

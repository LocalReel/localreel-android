/** Server shapes the app consumes. Kept close to the API's JSON, no renaming. */

export type Role = 'admin' | 'user'

export interface User {
  id: number
  username: string
  role: Role
  enabled: boolean
  created_at: number
  updated_at: number
  last_login_at: number | null
}

export interface AuthStatus {
  setup_required: boolean
  authenticated: boolean
  user: User | null
  mode: string
  require_sign_in: boolean
  needs_owner: boolean
}

export interface DeviceLoginResponse {
  token: string
  device_id: string
  expires_at: number
  user: User
}

export interface Media {
  id: number
  uid: string
  source_id: number
  uri: string
  canonical_path: string
  filename: string
  title: string | null
  duration: number | null
  width: number | null
  height: number | null
  file_size: number
  modified_at: number
  video_codec: string | null
  audio_codec: string | null
  bitrate: number | null
  thumbnail_path: string | null
  missing_at: number | null
  created_at: number
  updated_at: number
  series_key?: string | null
  series_title?: string | null
  episode?: number | null
  series_id?: string | null
}

export interface MediaPage {
  items: Media[]
  total: number
  next_cursor: number | null
}

export type MediaFilter = 'all' | 'favorites' | 'continue'

export interface MediaState {
  user_id: number
  media_id: number
  liked: boolean
  favorite: boolean
  position: number
  duration: number
  updated_at: number
}

export interface Metadata {
  media_id: number
  provider: string
  provider_id: string
  title: string | null
  overview: string | null
  poster_path: string | null
  backdrop_path: string | null
  release_date: string | null
  vote_average: number | null
  confidence: number
  fetched_at: number
}

export interface MediaDetail extends Media {
  metadata?: Metadata
  poster_url?: string
}

export interface SeriesSummary {
  id: string
  key: string
  title: string
  episode_count: number
  watched_count: number
  last_media_id: number
  last_position: number
  last_duration: number
  poster_media_id: number
  thumbnail_path: string | null
  updated_at: number
}

export interface SeriesList {
  items: SeriesSummary[]
  total: number
}

export interface SeriesDetail {
  series: SeriesSummary
  episodes: Media[]
}

export type PlaybackMode = 'direct' | 'ready' | 'preparing' | 'failed'

// --- T05 (K05) capability negotiation wire shapes -------------------------
//
// These mirror the T04 `localreel-media` serde JSON exactly. The client only
// produces them on the opt-in negotiation request and only reads `decision`
// when a new server sends one; an old server's response has no `decision` and
// is handled by the old `mode`/`code` rules.

/** Tri-state support for one scalar dimension (`serde(rename_all)`). */
export type Support = 'supported' | 'unsupported' | 'unknown'

/**
 * Tri-state support for a value list (containers, codecs, HDR formats):
 * `supported` is an exhaustive declaration — a value not listed is
 * `unsupported` — while `unknown` means nothing was declared. Unknown must
 * never be read or written as unsupported.
 */
export type SupportList =
  | { state: 'supported'; values: string[] }
  | { state: 'unsupported' }
  | { state: 'unknown' }

/** Numeric ceiling: a known value, no ceiling, or undeclared. */
export type DeclaredLimit =
  | { state: 'known'; value: number }
  | { state: 'unlimited' }
  | { state: 'unknown' }

/** T04 `ClientPlaybackCapabilities` JSON. */
export interface ClientPlaybackCapabilities {
  containers: SupportList
  video_codecs: SupportList
  audio_codecs: SupportList
  /** Non-SDR HDR formats; SDR is always implicitly supported. */
  hdr: SupportList
  max_width: DeclaredLimit
  max_height: DeclaredLimit
  max_bit_depth: DeclaredLimit
  max_bitrate_bps: DeclaredLimit
  embedded_subtitles: Support
  sidecar_subtitles: Support
  hls: Support
}

/** The preference subset a T05 client may send; omitted fields are server defaults. */
export interface PlaybackRequestPreferences {
  allow_try_original_on_unknown?: boolean
  allow_direct?: boolean
  allow_remux?: boolean
  allow_audio_transcode?: boolean
  allow_video_transcode?: boolean
  allow_burn_in?: boolean
  degrade_acceptance?: 'never' | 'quality_only' | 'allow_audio_only'
  save_data?: boolean
  max_width?: number | null
  max_height?: number | null
  max_video_bitrate_bps?: number | null
}

/** Measured network conditions; `null`/absent bandwidth means unknown. */
export interface PlaybackNetworkConditions {
  bandwidth_bps?: number | null
}

/** Optional JSON body of `POST /api/v1/media/:id/playback` (T05). */
export interface PlaybackNegotiationRequest {
  version: 1
  capabilities: ClientPlaybackCapabilities
  preferences?: PlaybackRequestPreferences
  network?: PlaybackNetworkConditions
}

export type PlaybackDecisionStatus =
  | 'executable'
  | 'needs_authorization'
  | 'needs_probe'
  | 'blocked'

export type PlaybackAction =
  | 'direct'
  | 'remux'
  | 'audio_transcode_only'
  | 'video_transcode'
  | 'degrade'

export type LegacyPreset = 'h264_aac' | 'remux_h264' | 'remux_h264_aac'

export type HdrFormat = 'sdr' | 'hdr10' | 'hlg' | 'dolby_vision' | 'unknown'

export type SubtitleDelivery = 'none' | 'embedded' | 'sidecar' | 'burn_in'

/** T04 `PlaybackTarget` JSON: what a non-direct plan would produce. */
export interface PlaybackTarget {
  container: string | null
  video_codec: string | null
  audio_codec: string | null
  audio_stream: number | null
  video_bitrate_bps: number | null
  max_width: number | null
  max_height: number | null
  max_bit_depth: number | null
  hdr: HdrFormat | null
  hardware_acceleration: boolean
}

export type PlaybackDegradeConstraint =
  | { kind: 'max_video_bitrate'; value: { max_bps: number } }
  | { kind: 'max_resolution'; value: { max_width: number | null; max_height: number | null } }
  | { kind: 'max_bit_depth'; value: { max_bit_depth: number } }
  | { kind: 'tone_map_to_sdr' }
  | { kind: 'audio_only' }

/** T04 `PlaybackDecision` JSON, present only when the request carried capabilities. */
export interface PlaybackDecision {
  status: PlaybackDecisionStatus
  action: PlaybackAction
  target: PlaybackTarget | null
  legacy_preset: LegacyPreset | null
  reasons: string[]
  unknowns: string[]
  constraints: PlaybackDegradeConstraint[]
  requires_authorization: boolean
  requires_new_job: boolean
  subtitle: SubtitleDelivery
  subtitle_stream: number | null
}

export interface Playback {
  mode: PlaybackMode
  url?: string
  job_id?: string
  message?: string
  code?: string
  /**
   * Only a T05 server answering a request with capabilities sends this. Old
   * servers and old requests never include it, and old clients ignore it.
   */
  decision?: PlaybackDecision | null
}

export interface Track {
  id: number
  media_id: number
  kind: string
  source: 'embedded' | 'sidecar'
  stream_index: number | null
  path: string | null
  format: string | null
  language: string | null
  title: string | null
  channels: number | null
  is_default: boolean
  is_forced: boolean
}

export interface FeedItem {
  id: number
  title: string | null
  filename: string
  series_key: string | null
  series_title: string | null
  episode: number | null
  width: number | null
  height: number | null
  duration: number
  position: number
  finished: boolean
  favorite: boolean
  liked: boolean
  playback: 'direct' | 'remux' | 'transcode'
  next_id: number | null
  created_at: number
  thumbnail_path: string | null
}

export interface FeedPage {
  items: FeedItem[]
  total: number
}

export interface Health {
  status: string
  version: string
  media_count?: number
}

export interface StatePatch {
  position?: number
  duration?: number
  liked?: boolean
  favorite?: boolean
}

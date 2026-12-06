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

export interface Playback {
  mode: PlaybackMode
  url?: string
  job_id?: string
  message?: string
  code?: string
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

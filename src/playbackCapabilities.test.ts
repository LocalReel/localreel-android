import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ANDROID_PLAYBACK_FACTS,
  VERIFIED_EXPO_VIDEO_VERSION,
  VERIFIED_MEDIA3_VERSION,
  androidPlaybackCapabilities,
  buildNegotiationBody,
  probePlaybackCapabilities,
} from './playbackCapabilities.ts'
import type {
  ClientPlaybackCapabilities,
  DeclaredLimit,
  PlaybackRequestPreferences,
  SupportList,
} from './types.ts'

const supported = (...values: string[]): SupportList => ({ state: 'supported', values })
const unknownList: SupportList = { state: 'unknown' }
const unknownLimit: DeclaredLimit = { state: 'unknown' }

/**
 * J03's six client profiles for the same HEVC/AAC MKV, as capability
 * declarations a client could send. The Android app cannot confirm HEVC/HDR
 * or decoder limits, so these are builder/protocol fixtures plus the conservative
 * Android probe below; the server-side decisions are covered by 05a.
 */
function fullProfile(): ClientPlaybackCapabilities {
  return {
    containers: supported('mp4', 'mkv'),
    video_codecs: supported('h264', 'hevc'),
    audio_codecs: supported('aac', 'mp3'),
    hdr: supported('sdr', 'hdr10'),
    max_width: { state: 'known', value: 3840 },
    max_height: { state: 'known', value: 2160 },
    max_bit_depth: { state: 'known', value: 10 },
    max_bitrate_bps: { state: 'known', value: 100_000_000 },
    embedded_subtitles: 'supported',
    sidecar_subtitles: 'supported',
    hls: 'supported',
  }
}

function withOverrides(
  overrides: Partial<ClientPlaybackCapabilities>,
): ClientPlaybackCapabilities {
  return { ...fullProfile(), ...overrides }
}

const allUnknown = (): ClientPlaybackCapabilities => ({
  containers: unknownList,
  video_codecs: unknownList,
  audio_codecs: unknownList,
  hdr: unknownList,
  max_width: unknownLimit,
  max_height: unknownLimit,
  max_bit_depth: unknownLimit,
  max_bitrate_bps: unknownLimit,
  embedded_subtitles: 'unknown',
  sidecar_subtitles: 'unknown',
  hls: 'unknown',
})

test('the Android probe declares only confirmed containers, codecs and HLS; limits, HDR and subtitles stay unknown', () => {
  const caps = probePlaybackCapabilities()
  assert.ok(caps, 'the pinned Android/expo-video stack must probe successfully')

  // Confirmed: the old direct set plus the platform-required decoders and HLS.
  assert.deepEqual(caps.containers, { state: 'supported', values: ['mp4', 'm4v', 'webm'] })
  assert.deepEqual(caps.video_codecs, { state: 'supported', values: ['h264', 'vp8', 'vp9'] })
  assert.deepEqual(caps.audio_codecs, { state: 'supported', values: ['aac', 'mp3', 'opus', 'vorbis'] })
  assert.equal(caps.hls, 'supported')

  // Unconfirmable dimensions are explicitly unknown, never unsupported.
  assert.deepEqual(caps.hdr, { state: 'unknown' })
  assert.deepEqual(caps.max_width, { state: 'unknown' })
  assert.deepEqual(caps.max_height, { state: 'unknown' })
  assert.deepEqual(caps.max_bit_depth, { state: 'unknown' })
  assert.deepEqual(caps.max_bitrate_bps, { state: 'unknown' })
  assert.equal(caps.embedded_subtitles, 'unknown')
  assert.equal(caps.sidecar_subtitles, 'unknown')
  for (const limit of [caps.max_width, caps.max_height, caps.max_bit_depth, caps.max_bitrate_bps]) {
    assert.notDeepEqual(limit, { state: 'unsupported' })
    assert.notDeepEqual(limit, { state: 'known', value: 0 })
    assert.notDeepEqual(limit, { state: 'unlimited' })
  }
  assert.notEqual(caps.embedded_subtitles, 'unsupported')
  assert.notEqual(caps.sidecar_subtitles, 'unsupported')

  // Deterministic and fresh per call (callers cannot mutate a shared profile).
  assert.deepEqual(probePlaybackCapabilities(), androidPlaybackCapabilities())
  assert.notEqual(probePlaybackCapabilities(), caps)
})

test('the probe fails closed unless the bundled player facts are the verified expo-video/Media3 stack', () => {
  assert.equal(ANDROID_PLAYBACK_FACTS.expoVideoVersion, VERIFIED_EXPO_VIDEO_VERSION)
  assert.equal(ANDROID_PLAYBACK_FACTS.media3Version, VERIFIED_MEDIA3_VERSION)
  assert.ok(probePlaybackCapabilities({ ...ANDROID_PLAYBACK_FACTS }))

  // Wrong platform, player, or player generation: no declaration at all, so
  // the caller sends no body and keeps the legacy request.
  assert.equal(probePlaybackCapabilities({ ...ANDROID_PLAYBACK_FACTS, platform: 'ios' }), null)
  assert.equal(probePlaybackCapabilities({ ...ANDROID_PLAYBACK_FACTS, player: 'video.js' }), null)
  assert.equal(
    probePlaybackCapabilities({ ...ANDROID_PLAYBACK_FACTS, expoVideoVersion: '58.0.0' }),
    null,
  )
  assert.equal(
    probePlaybackCapabilities({ ...ANDROID_PLAYBACK_FACTS, expoVideoVersion: null }),
    null,
  )
  assert.equal(
    probePlaybackCapabilities({ ...ANDROID_PLAYBACK_FACTS, media3Version: '1.10.0' }),
    null,
  )
  assert.equal(
    probePlaybackCapabilities({ ...ANDROID_PLAYBACK_FACTS, media3Version: null }),
    null,
  )
  assert.equal(probePlaybackCapabilities({}), null)
})

test('capability JSON uses the exact T04 tri-state wire shapes', () => {
  const caps: ClientPlaybackCapabilities = {
    containers: { state: 'supported', values: ['mp4'] },
    video_codecs: { state: 'unsupported' },
    audio_codecs: { state: 'unknown' },
    hdr: { state: 'unsupported' },
    max_width: { state: 'known', value: 1920 },
    max_height: { state: 'unlimited' },
    max_bit_depth: { state: 'unknown' },
    max_bitrate_bps: { state: 'known', value: 8_000_000 },
    embedded_subtitles: 'supported',
    sidecar_subtitles: 'unsupported',
    hls: 'unknown',
  }
  const body = buildNegotiationBody(caps)
  assert.ok(body)
  assert.equal(body.version, 1)
  assert.deepEqual(body.capabilities, caps)

  const parsed = JSON.parse(JSON.stringify(body)) as {
    version: number
    capabilities: Record<string, unknown>
  }
  assert.equal(parsed.version, 1)
  assert.deepEqual(parsed.capabilities.containers, { state: 'supported', values: ['mp4'] })
  assert.deepEqual(parsed.capabilities.video_codecs, { state: 'unsupported' })
  assert.deepEqual(parsed.capabilities.audio_codecs, { state: 'unknown' })
  assert.deepEqual(parsed.capabilities.max_width, { state: 'known', value: 1920 })
  assert.deepEqual(parsed.capabilities.max_height, { state: 'unlimited' })
  assert.deepEqual(parsed.capabilities.max_bit_depth, { state: 'unknown' })
  assert.deepEqual(parsed.capabilities.max_bitrate_bps, { state: 'known', value: 8_000_000 })
  assert.equal(parsed.capabilities.embedded_subtitles, 'supported')
  assert.equal(parsed.capabilities.sidecar_subtitles, 'unsupported')
  assert.equal(parsed.capabilities.hls, 'unknown')

  // Unknown carries no values array and no numeric value; unsupported is
  // distinct and must not be produced for an undeclared dimension.
  assert.deepEqual(Object.keys(parsed.capabilities.audio_codecs as object), ['state'])
  assert.deepEqual(Object.keys(parsed.capabilities.max_bit_depth as object), ['state'])
  assert.deepEqual(Object.keys(parsed.capabilities.video_codecs as object), ['state'])
  assert.notDeepEqual({ state: 'unknown' }, { state: 'unsupported' })
  assert.notEqual(JSON.stringify({ state: 'unknown' }), JSON.stringify({ state: 'unsupported' }))
})

test('J03 profiles build request bodies: full, only-container, audio-missing, video-missing, unknown', () => {
  const full = fullProfile()
  const onlyContainer = withOverrides({ containers: supported('mp4') })
  const audioMissing = withOverrides({ audio_codecs: supported('mp3') })
  const videoMissing = withOverrides({ video_codecs: supported('h264') })
  const unknown = allUnknown()
  const profiles: [string, ClientPlaybackCapabilities][] = [
    ['full', full],
    ['only-container', onlyContainer],
    ['audio-missing', audioMissing],
    ['video-missing', videoMissing],
    ['unknown', unknown],
  ]

  for (const [name, caps] of profiles) {
    const body = buildNegotiationBody(caps)
    assert.ok(body, `${name}: body must exist`)
    assert.equal(body.version, 1, `${name}: version`)
    assert.deepEqual(body.capabilities, caps, `${name}: capabilities preserved verbatim`)
    assert.deepEqual(Object.keys(body), ['version', 'capabilities'], `${name}: no empty optionals`)
    assert.deepEqual(
      JSON.parse(JSON.stringify(body)),
      body,
      `${name}: JSON round trip`,
    )
  }

  // Each J03 profile differs exactly where it should.
  assert.deepEqual(full.containers, { state: 'supported', values: ['mp4', 'mkv'] })
  assert.deepEqual(onlyContainer.containers, { state: 'supported', values: ['mp4'] })
  assert.ok(!JSON.stringify(onlyContainer.containers).includes('"mkv"'))
  assert.ok(!JSON.stringify(audioMissing.audio_codecs).includes('"aac"'))
  assert.ok(!JSON.stringify(videoMissing.video_codecs).includes('"hevc"'))

  // The unknown profile declares nothing and never says "unsupported".
  const unknownJson = JSON.stringify(buildNegotiationBody(unknown))
  assert.ok(unknownJson.includes('"state":"unknown"'))
  assert.ok(!unknownJson.includes('"unsupported"'))
  assert.ok(!unknownJson.includes('"values"'))
  assert.ok(!unknownJson.includes('"value"'))
  for (const key of ['containers', 'video_codecs', 'audio_codecs', 'hdr'] as const) {
    assert.deepEqual(unknown[key], { state: 'unknown' }, `${key} is unknown`)
  }
  assert.equal(unknown.embedded_subtitles, 'unknown')
  assert.equal(unknown.sidecar_subtitles, 'unknown')
  assert.equal(unknown.hls, 'unknown')
})

test('buildNegotiationBody returns undefined when capabilities are unavailable or negotiation is off', () => {
  assert.equal(buildNegotiationBody(undefined), undefined)
  assert.equal(buildNegotiationBody(null), undefined)
  assert.equal(buildNegotiationBody(null, { allow_direct: true }, { bandwidth_bps: 1_000_000 }), undefined)
  const body = buildNegotiationBody(allUnknown())
  assert.ok(body)
  assert.equal(body.version, 1)
})

test('preferences are limited to the T04 request subset; null/unknown limits are omitted', () => {
  const caps = fullProfile()
  const raw = {
    allow_try_original_on_unknown: true,
    allow_direct: false,
    allow_remux: true,
    allow_audio_transcode: false,
    allow_video_transcode: true,
    allow_burn_in: false,
    degrade_acceptance: 'quality_only',
    save_data: true,
    max_width: 1280,
    max_height: null,
    max_video_bitrate_bps: 2_000_000,
    // Not part of the frozen request subset: dropped, never forwarded.
    requested_audio_track: 2,
    unknown_field: 'nope',
  }
  const body = buildNegotiationBody(
    caps,
    raw as unknown as PlaybackRequestPreferences,
    { bandwidth_bps: 2_500_000 },
  )
  assert.ok(body)
  assert.deepEqual(Object.keys(body), ['version', 'capabilities', 'preferences', 'network'])
  assert.deepEqual(body.preferences, {
    allow_try_original_on_unknown: true,
    allow_direct: false,
    allow_remux: true,
    allow_audio_transcode: false,
    allow_video_transcode: true,
    allow_burn_in: false,
    degrade_acceptance: 'quality_only',
    save_data: true,
    max_width: 1280,
    max_video_bitrate_bps: 2_000_000,
  })
  assert.deepEqual(Object.keys(body.preferences ?? {}), [
    'allow_try_original_on_unknown',
    'allow_direct',
    'allow_remux',
    'allow_audio_transcode',
    'allow_video_transcode',
    'allow_burn_in',
    'degrade_acceptance',
    'save_data',
    'max_width',
    'max_video_bitrate_bps',
  ])
  assert.deepEqual(body.network, { bandwidth_bps: 2_500_000 })

  // Invalid / undeclared values never reach the request.
  const dropped = buildNegotiationBody(
    caps,
    {
      degrade_acceptance: 'allow_everything',
      max_width: 0,
      max_height: -1,
      max_video_bitrate_bps: Number.NaN,
      allow_direct: 'yes',
    } as unknown as PlaybackRequestPreferences,
    { bandwidth_bps: null },
  )
  assert.ok(dropped)
  assert.deepEqual(Object.keys(dropped), ['version', 'capabilities'])
  assert.equal('preferences' in dropped, false)
  assert.equal('network' in dropped, false)

  // Empty preferences object means "no preferences sent", not `{}`.
  const empty = buildNegotiationBody(caps, {}, { bandwidth_bps: 0 })
  assert.ok(empty)
  assert.deepEqual(Object.keys(empty), ['version', 'capabilities'])
})

test('a low-bandwidth profile sends the measured bandwidth; unmeasured bandwidth is not fabricated', () => {
  const caps = fullProfile()
  const lowBandwidth = buildNegotiationBody(
    caps,
    { degrade_acceptance: 'quality_only', save_data: true, max_video_bitrate_bps: 2_000_000 },
    { bandwidth_bps: 2_500_000 },
  )
  assert.ok(lowBandwidth)
  assert.deepEqual(lowBandwidth.network, { bandwidth_bps: 2_500_000 })
  assert.equal(lowBandwidth.preferences?.save_data, true)
  assert.equal(lowBandwidth.preferences?.max_video_bitrate_bps, 2_000_000)

  for (const network of [
    undefined,
    null,
    {},
    { bandwidth_bps: null },
    { bandwidth_bps: 0 },
    { bandwidth_bps: -1 },
    { bandwidth_bps: Number.NaN },
    { bandwidth_bps: Number.POSITIVE_INFINITY },
  ]) {
    const body = buildNegotiationBody(caps, { save_data: true }, network)
    assert.ok(body)
    assert.equal('network' in body, false, `unknown bandwidth ${JSON.stringify(network)} must be omitted`)
  }

  // A body without preferences or network is exactly version + capabilities.
  const bare = buildNegotiationBody(caps)
  assert.ok(bare)
  assert.deepEqual(JSON.parse(JSON.stringify(bare)), {
    version: 1,
    capabilities: caps,
  })
})

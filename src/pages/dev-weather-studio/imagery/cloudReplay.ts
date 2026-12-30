import { replayUrl } from '../replays'
import { fetchJson } from '@/lib/fetchJson'
import { decodeUpperWind, type ProfileArchive } from '../radar-volume/upperWind'
import { withSurfaceFlow } from '../storm/surfaceFlow'
import pacific from './pacific-clouds.json'
import milton from './milton-clouds.json'
import type { SatelliteBounds, SatelliteGrid } from './satelliteGrid'

const pacificUrl = replayUrl('pacific-clouds.bin')
const miltonUrl = replayUrl('milton-clouds.bin')

/** Archive times are independent UTC acquisitions, never fallback "latest" data. */
export const CLOUD_REPLAY_TIMES = pacific.frames.map((frame) => Date.parse(frame.time))
export const CLOUD_REPLAY_TIME = CLOUD_REPLAY_TIMES[0]
export const CLOUD_REPLAY_BOUNDS = pacific.frames[0].bounds as SatelliteBounds
export const MILTON_CLOUD_TIMES = milton.frames.map((frame) => Date.parse(frame.time))
export const MILTON_CLOUD_TIME = MILTON_CLOUD_TIMES[0]
export const MILTON_CLOUD_BOUNDS = milton.frames[0].bounds as SatelliteBounds

function lookup(time: number) {
  const frames = MILTON_CLOUD_TIMES.includes(time) ? milton.frames : pacific.frames
  const index = frames.findIndex((frame) => Date.parse(frame.time) === time)
  if (index === -1) throw new Error('No archived GOES scan at this time.')
  return { frames, index, url: frames === milton.frames ? miltonUrl : pacificUrl }
}

/** Reverse scripts/weather-studio/cloud-replay.ts, preserving no-data cells. */
export async function decodeCloudReplay(response: Response, time = CLOUD_REPLAY_TIME): Promise<SatelliteGrid[]> {
  const { frames } = lookup(time)
  if (!response.ok || !response.body) throw new Error('Unable to load the GOES archive.')
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  return frames.map((frame, index): SatelliteGrid => {
    const { source, width, height } = frame
    const size = width * height
    if ((source !== 'goes' && source !== 'goes-east') || bytes.byteLength !== size * frames.length * 4)
      throw new Error('Invalid GOES archive.')
    const view = new DataView(bytes, index * size * 4, size * 4)
    const heights = new Float32Array(size)
    let count = 0
    for (let i = 0; i < size; i++) {
      const sample = view.getFloat32(i * 4, true)
      if (!Number.isNaN(sample)) {
        if (sample < 0 || sample > 20_000) throw new Error('Invalid archived cloud height.')
        count++
      }
      heights[i] = sample
    }
    if (count !== frame.validSamples) throw new Error('Incomplete GOES coverage mask.')
    return { ...frame, source, bounds: frame.bounds as SatelliteBounds, heights }
  })
}

type CloudCase = 'pacific' | 'milton'
type Study = { scans: Promise<SatelliteGrid[]>; combined?: Promise<SatelliteGrid[]> }

/** Only a selected archive requests its profile. A missing or mismatched
 * profile must leave the scans and the independent 10 m wind usable. */
async function loadStudy(key: CloudCase, scans: Promise<SatelliteGrid[]>): Promise<SatelliteGrid[]> {
  const path = replayUrl(key + '-wind-profile.json.gz')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const [frames, raw] = await Promise.all([
      withSurfaceFlow(key, scans),
      fetchJson<ProfileArchive>(path, controller.signal).catch(() => null),
    ])
    const surface = frames[0]?.surfaceFlow
    let profile: SatelliteGrid['upperWind'] = null
    try {
      if (raw && surface) profile = decodeUpperWind(raw, surface)
    } catch {
      // Keep invalid optional data out of the scan and allow a later retry.
    }
    return frames.map((frame) => ({ ...frame, upperWind: frame.surfaceFlow === surface ? profile : null }))
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

// Keep decoded scans on a profile failure. The next explicit refresh or
// reopening the case retries the wind data without fetching the scans again.
const studies = new Map<string, Study>()
export async function loadCloudReplaySeries(time = CLOUD_REPLAY_TIME): Promise<readonly SatelliteGrid[]> {
  const { url } = lookup(time)
  const study: Study = studies.get(url) ?? {
    scans: fetch(url).then((response) => decodeCloudReplay(response, time)),
  }
  studies.set(url, study)
  study.combined ??= loadStudy(url === miltonUrl ? 'milton' : 'pacific', study.scans).then(
    (frames) => {
      if (frames.some((frame) => !frame.upperWind)) study.combined = undefined
      return frames
    },
    (error) => {
      studies.delete(url)
      throw error
    },
  )
  return study.combined
}

export async function loadCloudReplay(time = CLOUD_REPLAY_TIME): Promise<SatelliteGrid> {
  const { index } = lookup(time)
  return (await loadCloudReplaySeries(time))[index]
}

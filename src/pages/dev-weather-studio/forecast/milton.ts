import { replayUrl } from '../replays'
import { fetchJson } from '@/lib/fetchJson'
import { forecastGrids } from './cache'
import { sampleField } from './sample'
import { GFS_SOURCE, type ForecastGrid } from './types'

export const MILTON_GFS_CYCLE = Date.UTC(2024, 9, 8, 12)
export const MILTON_GFS_SOURCE = GFS_SOURCE
export const MILTON_GFS_GRID: ForecastGrid = { west: -145, east: -10, north: 35, south: -5, width: 136, height: 41 }
const LEADS = [3, 12, 24, 36, 48, 60, 72, 96, 120]
const ARCHIVE = replayUrl('gfs-milton-20241008.json.gz')
const INVALID = 'The Milton wind archive is incomplete or incompatible.'
const RAD = Math.PI / 180
const RADIUS_M = 6_371_000

export interface MiltonWindFrame {
  time: number
  grid: ForecastGrid
  /** Earth-relative 10 m wind components (east and north in m/s), NW row first. */
  u: Float32Array
  v: Float32Array
  /** Marine horizontal convergence in 10⁻⁵ s⁻¹. Positive values denote converging flow. */
  convergence: Float32Array
}

export interface MiltonWindRun {
  times: number[]
  frame: (time: number | null) => MiltonWindFrame | null
}

interface WindRecord {
  hour: number
  u: unknown[]
  v: unknown[]
}

interface Archive {
  cycle: string
  bounds: number[]
  unit: string
  frames: WindRecord[]
}

/** scripts/weather-studio/milton-wind.py retains one extra native grid node at
 * each edge. Require every wind pair to be present or explicitly masked. */
function decodeFrame(record: WindRecord, hour: number): MiltonWindFrame {
  const grid = MILTON_GFS_GRID
  const { width, height, north } = grid
  const stride = width + 2
  const fullSize = stride * (height + 2)
  if (
    record?.hour !== hour ||
    !Array.isArray(record.u) ||
    !Array.isArray(record.v) ||
    record.u.length !== fullSize ||
    record.v.length !== fullSize
  )
    throw new Error(INVALID)

  const eastward = new Float32Array(fullSize).fill(NaN)
  const northward = new Float32Array(fullSize).fill(NaN)
  for (let i = 0; i < fullSize; i++) {
    const x = record.u[i]
    const y = record.v[i]
    if (x === null && y === null) continue
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isSafeInteger(x) || !Number.isSafeInteger(y))
      throw new Error(INVALID)
    eastward[i] = x / 100
    northward[i] = y / 100
  }

  // Negative spherical divergence, with centred differences on the 1° grid.
  // The northern neighbour is in the preceding row. A land node or a missing
  // cardinal neighbour propagates NaN, avoiding gradients against zero winds.
  // This instantaneous diagnostic also picks out fronts and cyclone inflow.
  // It cannot identify an ITCZ or monsoon trough on its own.
  const u = new Float32Array(width * height)
  const v = new Float32Array(width * height)
  const convergence = new Float32Array(width * height).fill(NaN)
  for (let row = 0; row < height; row++) {
    const lat = (north - row) * RAD
    const cosNorth = Math.cos(lat + RAD)
    const cosSouth = Math.cos(lat - RAD)
    const factor = -1e5 / (2 * RADIUS_M * RAD * Math.cos(lat))
    for (let col = 0; col < width; col++) {
      const i = row * width + col
      const j = (row + 1) * stride + col + 1
      u[i] = eastward[j]
      v[i] = northward[j]
      if (!Number.isFinite(u[i])) continue
      const du = eastward[j + 1] - eastward[j - 1]
      const dvCos = northward[j - stride] * cosNorth - northward[j + stride] * cosSouth
      convergence[i] = factor * (du + dvCos)
    }
  }
  if (!convergence.some(Number.isFinite)) throw new Error(INVALID)
  return { time: MILTON_GFS_CYCLE + hour * 3_600_000, grid, u, v, convergence }
}

export function parseMiltonWind(data: unknown): MiltonWindRun {
  const archive = data as Archive | null
  if (
    archive?.cycle !== '2024-10-08T12:00:00Z' ||
    archive.unit !== 'cm/s' ||
    !Array.isArray(archive.bounds) ||
    archive.bounds.length !== 4 ||
    [-146, -6, -9, 36].some((value, i) => archive.bounds[i] !== value) ||
    !Array.isArray(archive.frames) ||
    archive.frames.length !== LEADS.length
  )
    throw new Error(INVALID)
  const frames = LEADS.map((hour, i) => decodeFrame(archive.frames[i], hour))
  return {
    times: frames.map((frame) => frame.time),
    // The NHC replay's steps are irregular. Never carry a previous GFS
    // forecast forward or substitute an adjacent hour.
    frame: (time) => frames.find((frame) => frame.time === time) ?? null,
  }
}

export async function loadMiltonWind(signal?: AbortSignal): Promise<MiltonWindRun> {
  const grids = forecastGrids()
  await Promise.resolve()
  signal?.throwIfAborted()
  if (grids.milton) return grids.milton
  const archive = await fetchJson(ARCHIVE, signal)
  signal?.throwIfAborted()
  grids.milton ??= parseMiltonWind(archive)
  return grids.milton
}

/** Direction is meteorological (degrees FROM true north, clockwise).
 * Calm winds have no direction. Coastal winds can lack a valid derivative. */
export function sampleMiltonWind(frame: MiltonWindFrame, lng: number, lat: number) {
  const u = sampleField(frame.grid, frame.u, lng, lat)
  const v = sampleField(frame.grid, frame.v, lng, lat)
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null
  const speedKmh = Math.hypot(u, v) * 3.6
  return {
    u,
    v,
    speedKmh,
    directionFrom: speedKmh === 0 ? NaN : (Math.atan2(-u, -v) / RAD + 360) % 360,
    convergence: sampleField(frame.grid, frame.convergence, lng, lat),
  }
}

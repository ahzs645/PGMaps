import { liveGrid } from './request'
import type { ForecastAtmosphere, ForecastBounds, ForecastGrid, NativeField, WindLevel } from './types'

export const GFS_STEPS = 10
export const GFS_INTERVAL = 3
export const HOUR = 3_600_000
export const GFS_ATMOSPHERE_LEVELS = [975, 925, 850, 700, 600, 500, 400, 300, 250] as const
export const GFS_ATMOSPHERE_PROVIDER = 'NOAA / NCEP GFS 0.5°'

/** One explicit forecast time. Sea-level pressure stays on the main thread. */
export interface GfsAtmosphereRequest {
  grid: ForecastGrid
  issued: number
  lead: number
}
export type GfsAtmosphereData = Omit<ForecastAtmosphere, 'pressure'>

export interface NativeRequest {
  issued: number
  firstLead: number
  grid: ForecastGrid
  level: WindLevel
}
export interface NativeSpan {
  start: number
  length: number
  split?: number
}
export interface NativeSlice {
  pressure: Float32Array
  u: Float32Array
  v: Float32Array
  ranges: Partial<Record<NativeField, NativeSpan>>
  temperature?: Float32Array
  humidity?: Float32Array
}
export type NativeJob = NativeRequest & ({ field?: undefined } | { field: NativeField; spans: NativeSpan[] })
export type NativeResult = { slices: NativeSlice[] } | { values: Float32Array[] } | { profile: GfsAtmosphereData }
export type NativeReply = NativeResult | { error: string }

/** Round outwards to actual half-degree GFS nodes, including the four corners. */
export function nativeRequest(bounds: ForecastBounds, level: WindLevel, now: number): NativeRequest {
  const area = liveGrid(bounds)
  const west = Math.floor(area.west * 2) / 2,
    east = Math.ceil(area.east * 2) / 2
  const south = Math.floor(area.south * 2) / 2,
    north = Math.ceil(area.north * 2) / 2
  const grid = { west, east, south, north, width: (east - west) * 2 + 1, height: (north - south) * 2 + 1 }
  // Use one 00/06/12/18 UTC cycle, allowing five hours for NOAA publication.
  // Keep one earlier step for recent images and 24 h beyond the nearest step.
  const issued = Math.floor((now - 5 * HOUR) / (6 * HOUR)) * 6 * HOUR
  const firstLead = (Math.round((now - issued) / (GFS_INTERVAL * HOUR)) - 1) * GFS_INTERVAL
  return { issued, firstLead, level, grid }
}

import type { RadarVelocity } from './velocity'
import type { SatelliteData } from '../satellite/types'
import type { ForecastAtmosphere } from '../forecast'
import type { ForecastGrid } from '../forecast/types'

/** Native NEXRAD reflectivity encoding. Codes 0 and 1 have no usable return. */
export const RADAR_SCALE = 2
export const RADAR_OFFSET = 66

export interface RadarCore {
  longitude: number
  latitude: number
  peak: number
  areaKm2: number
  trail: [number, number][]
}

/** A separately timed model grid for the 10 m wind overlay. Never a radar or GOES measurement. */
export interface StormSurfaceFlow {
  time: number
  issuedAt?: number
  grid: ForecastGrid
  level: 'surface'
  /** East and north, m/s. The optional surface gust is in km/h. */
  u: Float32Array
  v: Float32Array
  gust?: Float32Array
  provider: string
  sourceUrl: string
}

/** A separate GFS forecast paired with a bundled GOES case. Pressure
 * levels run from low to high altitude, each grid from north to south. */
export interface StormUpperWind {
  time: number
  issuedAt: number
  grid: ForecastGrid
  provider: string
  sourceUrl: string
  /** Pressure in hPa, true east/north in m/s, geopotential height in gpm. */
  levels: { level: number; u: Float32Array; v: Float32Array; height: Float32Array }[]
}

/** A separately retrieved cloud-top observation on the radar columns.
 * South row first, in km above sea level. A missing retrieval is NaN. */
export interface PairedTops {
  site: string
  startTime: string
  endTime: string
  sourceUrl: string
  time: string
  heights: Float32Array
}

export interface RadarVolume {
  /** Multi-radar products and model fields use altitude above sea level. */
  datum?: 'asl'
  /** Georeferenced surface heights above sea level, metres, north row first. */
  terrain?: { width: number; height: number; metres: Float32Array }
  /** Native ASL altitude at each nearest-expanded MRMS layer. */
  sourceLevelsKm?: number[]
  /** Antenna altitude above mean sea level when pairing with GOES. */
  antennaMetres?: number
  companion?: PairedTops
  /** HRDPS pressure-level humidity has no equivalent dBZ. */
  atmosphere?: ForecastAtmosphere
  width: number
  height: number
  depth: number
  /** Cell centres, x east, y north, z up. Index = x + width * (y + height * z). */
  data: Uint8Array
  /** Outer cell edges, in geographic degrees. */
  bounds: [west: number, south: number, east: number, north: number]
  /** Relative to the antenna for Level II, ASL for MRMS, GOES and HRDPS. */
  bottomKm: number
  topKm: number
  /** Valid time in ISO UTC. For Level II this is the first radial. */
  time: string
  site: string
  /** Original public Level II object for this scan. Never set for local files. */
  sourceUrl?: string
  endTime?: string
  radar?: { longitude: number; latitude: number }
  /** Mean beam angle per retained reflectivity sweep, in degrees. */
  elevations?: number[]
  cores?: RadarCore[]
  velocity?: RadarVelocity
  /** A GOES surface uses the same coordinate system, without reflectivity. */
  satellite?: SatelliteData
  /** Only bundled replays request wind. Null means the requested data was unavailable. */
  surfaceFlow?: StormSurfaceFlow | null
  upperWind?: StormUpperWind | null
}

export interface RadarSelection {
  kind: 'replay' | 'recent' | 'file'
  site: string
  title: string
  times: string[]
  source: string
  volumes?: RadarVolume[]
}

export type RadarGrid = Pick<RadarVolume, 'width' | 'height' | 'depth' | 'bounds' | 'bottomKm' | 'topKm'>

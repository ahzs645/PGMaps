/** City coordinates are metres east and north from the centre of a local square.
 * The 1 km domain spans [-500, 500] on each axis. Row zero is north.
 * Elevations are metres above sea level. Heights are metres above the footprint. */
export const CITY_SPAN = 1_000
export const CITY_N = 128
export const CITY_CELL = CITY_SPAN / CITY_N
export type CityPoint = [east: number, north: number]
/** A 3D pick also identifies the actual triangle's building part, or -1 for the ground.
 * Plan picks have only two coordinates and resolve against the footprint polygons. */
export type CityProbe = [east: number, north: number, part?: number]
export type CityLocation = { name: string; lng: number; lat: number }
export interface CityBuilding {
  rings: CityPoint[][]
  /** Roof above ground and optional raised base, in metres. */
  height: number
  baseHeight?: number
  estimated: boolean
  name?: string
}
export interface CityRoad {
  points: CityPoint[]
  width: number
}
export interface CityVector {
  buildings: CityBuilding[]
  roads: CityRoad[]
  water: CityPoint[][][]
  parks: CityPoint[][][]
  credit: string
}
export interface CityTerrain {
  /** (CITY_N + 1)² nodes, north to south, west to east. */
  elevation: Float32Array
  credit: string
  resolution: number
}
export interface CitySite {
  location: CityLocation
  features: CityVector
  terrain: CityTerrain
}

export type CityMode = 'wind' | 'rain' | 'quake'
export interface CityScenario {
  mode: CityMode
  /** Meteorological FROM bearing clockwise from north. */
  direction: number
  /** Background wind speed in km/h. */
  speed: number
  /** Constant applied rain rate, mm/h. */
  rain: number
  /** Effective loss rate, mm/h. */
  loss: number
  /** S-wave travel direction, degrees clockwise from north. */
  bearing: number
  /** Illustrative excitation factor, 0 to 1. */
  strength: number
}
export interface CityGrid {
  /** All fields CITY_N² cell centres, north to south, west to east. */
  elevation: Float32Array
  /** 0 = open, otherwise building height in metres. */
  buildings: Float32Array
  /** 1 = mapped open water, otherwise 0. */
  water: Uint8Array
}

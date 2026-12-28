import type { Unmeasured } from './grade'

export type Walk = {
  /** The city's asset number. */
  id: string
  kind: 'sidewalk' | 'walkway'
  name: string
  /** Metres, null where the city has none. */
  width: number | null
  surface: string
  built: number | null
}

export type Piece = {
  walk: number
  metres: number
  /** Percent, the steepest 12 m. Null where it could not be measured. */
  grade: number | null
  why?: Unmeasured
  /** People living within 400 m and bus stops within 50 m. */
  people: number
  stops: number
  center: [number, number]
}

export type Kerb = 'lowered' | 'raised' | 'unknown'

export type SidewalkCity = {
  schema: 'sidewalks-v1'
  city: string
  name: string
  release: string
  built: { sidewalks: string; ground: string; crossings: string; census: string }
  bbox: [number, number, number, number]
  walks: Walk[]
  pieces: Piece[]
  crossings: { point: [number, number]; kerb: Kerb; signal: boolean }[]
  stops: { point: [number, number]; name: string }[]
  /** The middle of each flight of steps on OpenStreetMap. */
  steps: { point: [number, number]; handrail: boolean }[]
  /** Arterial and collector streets where people live: kilometres in all, and the stretches with no sidewalk beside them. */
  streets: { km: number; gaps: { name: string; metres: number; people: number; center: [number, number] }[] }
}

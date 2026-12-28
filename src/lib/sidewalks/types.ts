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
  /** Walked by the city's survey. */
  surveyed: boolean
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

/** What a survey of the sidewalks on foot noted at a place. */
export const FINDINGS = ['noRamp', 'poorRamp', 'crossSlope', 'blocked', 'urgent', 'missing'] as const
export type Finding = (typeof FINDINGS)[number]

/** A survey as it is kept: places in longitude and latitude, with the city's number for the path where it had one. */
export type Survey = {
  source: string
  when: string
  /** The city numbers of every path walked, so a path with nothing noted can be told from one not seen. */
  walked: string[]
  found: { kind: Finding; point: [number, number]; walk: string | null }[]
}

export type Curb = 'lowered' | 'raised' | 'unknown'

export type SidewalkCity = {
  schema: 'sidewalks-v1'
  city: string
  name: string
  release: string
  built: { sidewalks: string; ground: string; crossings: string; census: string }
  bbox: [number, number, number, number]
  walks: Walk[]
  pieces: Piece[]
  /** What the city's survey noted, and the piece of path each is on, or null where none is within 10 m. Null for a city without one. */
  survey: {
    when: string
    source: string
    found: { kind: Finding; point: [number, number]; piece: number | null }[]
  } | null
  crossings: { point: [number, number]; curb: Curb; signal: boolean }[]
  stops: { point: [number, number]; name: string }[]
  /** The middle of each flight of steps on OpenStreetMap. */
  steps: { point: [number, number]; handrail: boolean }[]
  /** Arterial and collector streets where people live: kilometres in all, and the stretches with no sidewalk beside them. */
  streets: { km: number; gaps: { name: string; metres: number; people: number; center: [number, number] }[] }
}

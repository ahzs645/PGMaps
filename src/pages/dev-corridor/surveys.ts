// This module loads with the lazy corridor route. Keep the larger canopy
// separately loadable so it only downloads when vegetation is enabled.
import { fetchJson } from '@/lib/fetchJson'
import studyUrl from './prince-george.json?url'
import sampleUrl from './lidar-sample.json?url'
import historyUrl from './fire-history.json?url'
import type { Point } from './scenario'

export interface Study {
  source: string
  attribution: string
  scans: string[]
  nodes: { id: number; point: Point }[]
  checks: { height: number; ground: number; offset: number; repeat: number }[]
  spans: {
    bands: { start: number; end: number; sag: number; offset: number; count: number }[]
    ground: number[]
    gaps: ({ t: number; gap: number; band: number; z: number } | null)[]
  }[]
}

export interface Sample {
  tile: string
  poles: { point: Point; ground: number; offset: number; below: number }[]
  spans: {
    length: number
    wires: {
      z0: number
      z1: number
      sag: number
      y0: number
      y1: number
      training: number
      held: number
      medianError: number
    }[]
    terrain: number[]
    observed: (number | null)[]
  }[]
}

export interface FireHistory {
  id: string
  area: number
  date: string
  track: string
  geometry: GeoJSON.MultiPolygon
  passes: { time: string; satellite: string; sensor: string; points: Point[] }[]
}

export const [study, sample, history] = await Promise.all([
  fetchJson<Study>(studyUrl),
  fetchJson<Sample>(sampleUrl),
  fetchJson<FireHistory>(historyUrl),
])

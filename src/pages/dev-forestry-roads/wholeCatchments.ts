/**
 * Whole catchments at the road's crossings, read on a coarse DEM that reaches the ridge. The drainage
 * check routes only the ground within its upslope buffer, so the area it gives a crossing stops at
 * the buffer: round Prince George, 297 of 507 PSCIS culverts lost more than half their catchment to
 * a 250 m buffer, and 167 to 1 km. Here a box `margin` past the crossings is routed at the coarse
 * DEM's own cell, each crossing is snapped to the largest flow within `snapM`, and its catchment is
 * walked upstream. A catchment that reaches the box's edge or missing ground is "at least" its area.
 * The 1 m terrain still places the crossing; this only measures what drains to it. Not the 1 m
 * terrain even where it holds the whole catchment: at 507 PSCIS culverts its closed catchments were
 * a few hectares whatever the stream (a road's ditch or fill turns the 1 m flow path), r 0.02 with
 * the crew's width against the regional DEM's 0.39 (`scripts/forestry/drainage-bench/closed-catchments.ts`,
 * `docs/research/lidar-water-features-2026-12-16.md`). Pure: the DEM and projection are passed in.
 */
import { downstreamCells, fillDepressions, flowAccumulation, flowDirections, MISSING } from './hydrology'
import { D8_COL, D8_ROW, type SurfaceGrid } from './surfaceGrid'
import type { ToGrid, ToLonLat } from './surfaceGrid'
import type { Coordinate, TerrainSource } from './types'

export const WHOLE_CATCHMENT = {
  /** Ground routed past the outermost crossing. At 2 km, 81 of 507 PSCIS catchments still reached further. */
  marginM: 6000,
  /** A crossing is moved to the largest flow this close: two cells of the 22 m regional DEM. */
  snapM: 45,
  /** Margins tried in turn when the DEM will not load that much ground at once. */
  fallbackMarginsM: [3000, 1500],
  /** At most this many cells are routed; the cell grows ×1.25 until they fit. */
  maxCells: 2_000_000,
} as const

export interface WholeCatchmentPoint {
  /** The crossing register row's id (`mapped:…` or `modelled:…`). */
  id: string
  coordinate: Coordinate
}

export interface WholeCatchment {
  id: string
  areaHa: number
  /** The catchment reaches the routed box's edge or missing ground: its area is a lower bound. */
  atLeast: boolean
  /** How far the crossing was moved to the largest flow on the coarse grid, m. */
  snappedM: number
}

export interface WholeCatchmentRun {
  cellM: number
  marginM: number
  catchments: WholeCatchment[]
}

/** The box, in projected metres, the run routes: the points plus `marginM` each way. */
export function wholeCatchmentBox(
  points: readonly Coordinate[],
  toGrid: ToGrid,
  marginM: number = WHOLE_CATCHMENT.marginM,
) {
  const xy = points.map(toGrid)
  return {
    minX: Math.min(...xy.map((p) => p[0])) - marginM,
    maxX: Math.max(...xy.map((p) => p[0])) + marginM,
    minY: Math.min(...xy.map((p) => p[1])) - marginM,
    maxY: Math.max(...xy.map((p) => p[1])) + marginM,
  }
}

export function wholeCatchments({
  source,
  points,
  toGrid,
  toLonLat,
  cellM,
  marginM = WHOLE_CATCHMENT.marginM,
  snapM = WHOLE_CATCHMENT.snapM,
  maxCells = WHOLE_CATCHMENT.maxCells,
}: {
  /** The coarse DEM; NaN where it has no ground. */
  source: TerrainSource
  points: readonly WholeCatchmentPoint[]
  toGrid: ToGrid
  toLonLat: ToLonLat
  /** The coarse DEM's own cell, m: the grid is never finer. */
  cellM: number
  marginM?: number
  snapM?: number
  maxCells?: number
}): WholeCatchmentRun {
  if (!(cellM > 0) || !Number.isFinite(cellM)) throw Error('The coarse DEM needs a cell size above zero.')
  if (!points.length) return { cellM, marginM, catchments: [] }
  const box = wholeCatchmentBox(
    points.map((p) => p.coordinate),
    toGrid,
    marginM,
  )
  let cell = cellM,
    width = 0,
    height = 0
  for (;;) {
    width = Math.ceil((box.maxX - box.minX) / cell) + 1
    height = Math.ceil((box.maxY - box.minY) / cell) + 1
    if (width * height <= maxCells) break
    cell *= 1.25
  }
  const origin: [number, number] = [box.minX, box.maxY]
  const values = new Float64Array(width * height)
  for (let r = 0, i = 0; r < height; r++)
    for (let c = 0; c < width; c++, i++) {
      const [lon, lat] = toLonLat([origin[0] + c * cell, origin[1] - r * cell])
      const z = source.elevationAt(lon, lat)
      values[i] = Number.isFinite(z) ? z : NaN
    }
  const grid: SurfaceGrid = { origin, cellM: cell, width, height, values }
  const dirs = flowDirections(fillDepressions(grid).filled)
  const next = downstreamCells(dirs, grid)
  const acc = flowAccumulation(dirs, grid, next)
  const snapCells = Math.max(0, Math.round(snapM / cell))
  const inCatchment = new Uint8Array(width * height)
  const queue = new Int32Array(width * height)

  const catchments = points.map((point): WholeCatchment => {
    const [x, y] = toGrid(point.coordinate)
    const col0 = Math.round((x - origin[0]) / cell),
      row0 = Math.round((origin[1] - y) / cell)
    let best = -1,
      bestDistance = 0
    for (let r = row0 - snapCells; r <= row0 + snapCells; r++)
      for (let c = col0 - snapCells; c <= col0 + snapCells; c++) {
        if (r < 0 || c < 0 || r >= height || c >= width) continue
        const distance = Math.hypot(r - row0, c - col0) * cell
        if (distance > snapM + 1e-9) continue
        const i = r * width + c
        if (dirs[i] === MISSING) continue
        if (best < 0 || acc[i] > acc[best] || (acc[i] === acc[best] && distance < bestDistance)) {
          best = i
          bestDistance = distance
        }
      }
    if (best < 0) return { id: point.id, areaHa: 0, atLeast: true, snappedM: 0 }
    let head = 0,
      tail = 1,
      atLeast = false
    queue[0] = best
    inCatchment[best] = 1
    while (head < tail) {
      const i = queue[head++],
        r = Math.floor(i / width),
        c = i - r * width
      for (let k = 0; k < 8; k++) {
        const rr = r + D8_ROW[k],
          cc = c + D8_COL[k]
        if (rr < 0 || cc < 0 || rr >= height || cc >= width) {
          atLeast = true
          continue
        }
        const j = rr * width + cc
        if (dirs[j] === MISSING) {
          atLeast = true
          continue
        }
        if (!inCatchment[j] && next[j] === i) {
          inCatchment[j] = 1
          queue[tail++] = j
        }
      }
    }
    for (let q = 0; q < tail; q++) inCatchment[queue[q]] = 0
    return { id: point.id, areaHa: (tail * cell * cell) / 10_000, atLeast, snappedM: bestDistance }
  })
  return { cellM: cell, marginM, catchments }
}

/** Loads the coarse DEM over a geographic box (west, south, east, north): `loadRegionalTerrain` in the browser. */
export type CoarseDemLoader = (
  bounds: [number, number, number, number],
  signal?: AbortSignal,
) => Promise<{ metadata: { resolutionM: number }; source: TerrainSource }>

/**
 * Loads the coarse DEM round the crossings and measures their whole catchments: at `marginM`, then
 * at each fallback margin while the loader refuses the box as too large.
 */
export async function readWholeCatchments({
  points,
  load,
  toGrid,
  toLonLat,
  signal,
  maxCells,
}: {
  points: readonly WholeCatchmentPoint[]
  load: CoarseDemLoader
  toGrid: ToGrid
  toLonLat: ToLonLat
  signal?: AbortSignal
  /** Cells routed at most (`WHOLE_CATCHMENT.maxCells` by default); PGMaps Desktop routes more off the page. */
  maxCells?: number
}): Promise<WholeCatchmentRun> {
  if (!points.length) return { cellM: 0, marginM: WHOLE_CATCHMENT.marginM, catchments: [] }
  const margins = [WHOLE_CATCHMENT.marginM, ...WHOLE_CATCHMENT.fallbackMarginsM]
  let failure: unknown = null
  for (const marginM of margins) {
    const lat = points.reduce((sum, p) => sum + p.coordinate[1], 0) / points.length
    const dLat = (marginM * 1.1) / 111_195,
      dLon = dLat / Math.cos((lat * Math.PI) / 180)
    const lons = points.map((p) => p.coordinate[0]),
      lats = points.map((p) => p.coordinate[1])
    try {
      const loaded = await load(
        [Math.min(...lons) - dLon, Math.min(...lats) - dLat, Math.max(...lons) + dLon, Math.max(...lats) + dLat],
        signal,
      )
      return wholeCatchments({
        source: loaded.source,
        points,
        toGrid,
        toLonLat,
        cellM: loaded.metadata.resolutionM,
        marginM,
        maxCells,
      })
    } catch (cause) {
      if (signal?.aborted) throw cause
      failure = cause
      if (!(cause instanceof Error && /maximum \d+ tiles|smaller area/i.test(cause.message))) break
    }
  }
  throw failure instanceof Error ? failure : Error('The regional DEM could not be read round the crossings.')
}

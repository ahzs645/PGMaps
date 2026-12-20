/**
 * Unconfined valley bottoms (floodplains) from an elevation grid and a stream network, by the Valley
 * Confinement Algorithm (US Forest Service; Nagel et al. 2014), as New Graph Environment's flooded
 * R package runs it (`fl_valley_confine()`, flooded 0.8.x). Ported to TypeScript for PGMaps from
 * flooded's R source (MIT, © 2026 New Graph Environment Ltd.), which adapts BlueGeo (MIT, © 2020
 * Blue Geosimulation) and bcfishpass (Apache-2.0); notices in `NOTICE-FLOODED.md`. The grid steps
 * flooded hands to terra (GPL, not read) are re-implemented from terra's documentation in `grid.ts`.
 *
 * A cell is valley floor where all four hold: slope ≤ `slopeThreshold` %, within `maxWidth / 2` m of
 * a stream, accumulated slope-cost from a stream < `costThreshold`, and below a flood surface set at
 * `floodFactor` × the bankfull depth of the nearest streams (Hall et al. 2007), interpolated outward
 * by inverse distance. Then a 3 × 3 closing, holes under `holeThreshold` m² filled, patches under
 * `sizeThreshold` m² dropped, a 3 × 3 majority filter, and the channel buffer and waterbodies added.
 * It reads terrain, not flood flows: a screen for where floodplain can be, not a flood hazard map.
 * DOM and network free.
 */
import {
  NA,
  burnLine,
  burnLineBuffer,
  burnPolygon,
  costDistance,
  distanceToMarked,
  focal3,
  inverseDistance,
  labelPatches,
  slopePercent,
  type GridPoint,
  type GridShape,
} from './grid'

export interface VcaParams {
  /** Steepest valley floor, percent. */
  slopeThreshold: number
  /** Widest valley, metres; cells further than half of it from a stream are never valley. */
  maxWidth: number
  /** Most accumulated slope-cost (percent × metres) from a stream. */
  costThreshold: number
  /** Multiple of bankfull depth the flood surface stands at: 2 active channel, 4 functional floodplain, 6 valley bottom. */
  floodFactor: number
  /** Smallest valley patch kept, m². */
  sizeThreshold: number
  /** Largest hole filled, m². */
  holeThreshold: number
}

/** flooded's defaults (`fl_valley_confine()`; `inst/extdata/flood_params.csv`). */
export const VCA_DEFAULTS: VcaParams = {
  slopeThreshold: 9,
  maxWidth: 2000,
  costThreshold: 2500,
  floodFactor: 6,
  sizeThreshold: 5000,
  holeThreshold: 2500,
}

/** flooded's three flood levels (`inst/extdata/flood_scenarios.csv`). */
export const FLOOD_SCENARIOS = [
  { id: 'ff02', floodFactor: 2, label: 'Active channel margin' },
  { id: 'ff04', floodFactor: 4, label: 'Functional floodplain' },
  { id: 'ff06', floodFactor: 6, label: 'Valley bottom' },
] as const

/** A stream line in grid coordinates with the attributes the flood model reads. */
export interface VcaStream {
  line: GridPoint[]
  /** Upstream contributing area, hectares (fwapg's `upstream_area_ha`). */
  upstreamAreaHa: number
  /** Mean annual precipitation over the upstream area, mm (fwapg's `map_upstream`); null drops the term. */
  precipMm?: number | null
  /** Channel width, metres; buffered by half and added to the valley when given. */
  channelWidthM?: number | null
}

export interface VcaInput extends GridShape {
  /** Elevations in metres, NaN for no data. */
  dem: ArrayLike<number>
  /** Percent slope; derived from the DEM (Horn) when left out. */
  slope?: ArrayLike<number> | null
  streams: VcaStream[]
  /** Lake and wetland polygons in grid coordinates, added to the valley as they are. */
  waterbodies?: GridPoint[][][]
  /** Buffer streams by their channel width (flooded's default when streams carry one). */
  channelBuffer?: boolean
}

/** Cell counts at each step, to set beside flooded's own (its valley-confinement vignette prints them). */
export interface VcaCounts {
  streamCells: number
  gentleSlope: number
  withinDistance: number
  costBelow: number
  /** Cells below the flood surface, stream cells left out (`fl_flood_model()`'s `flooded`). */
  flooded: number
  combined: number
  valley: number
}

export interface VcaResult {
  /** 1 valley floor, 0 confined or hillslope, `NA` (255) where the DEM has no value and nothing was added. */
  valley: Uint8Array
  /** Flood depth above the ground in metres where the flood surface stands above it, else NaN. */
  floodDepth: Float64Array
  counts: VcaCounts
  /** Valley area in hectares. */
  areaHa: number
}

/**
 * Bankfull depth in metres from upstream area (ha) and mean annual precipitation (mm), by the VCA's
 * regression on km² and cm/yr (Hall et al. 2007): width = A^0.280 × 0.196 × P^0.355,
 * depth = width^0.607 × 0.145. Without precipitation its term is 1.
 */
export function bankfullDepth(upstreamAreaHa: number, precipMm?: number | null): number {
  const areaKm2 = Math.max(0, upstreamAreaHa) / 100
  const pcp = precipMm == null ? 1 : (Math.max(0, precipMm) / 10) ** 0.355
  const width = areaKm2 ** 0.28 * 0.196 * pcp
  return width ** 0.607 * 0.145
}

/** Streams burnt onto the grid, the largest value where two cross (terra::rasterize, `fun = "max"`). */
export function rasterizeStreams(streams: VcaStream[], shape: GridShape) {
  const n = shape.width * shape.height
  const area = new Float64Array(n).fill(NaN)
  const precip = new Float64Array(n).fill(NaN)
  const marked = new Uint8Array(n)
  for (const s of streams) {
    burnLine(s.line, shape, (i) => {
      marked[i] = 1
      if (!(area[i] >= s.upstreamAreaHa)) area[i] = s.upstreamAreaHa
      if (s.precipMm != null && !(precip[i] >= s.precipMm)) precip[i] = s.precipMm
    })
  }
  return { area, precip, marked }
}

const countOnes = (mask: Uint8Array) => mask.reduce((sum, v) => sum + (v === 1 ? 1 : 0), 0)

/** flooded's `fl_valley_confine()`: the valley-floor grid and the counts after each step. */
export function valleyConfine(input: VcaInput, params: Partial<VcaParams> = {}): VcaResult {
  const p = { ...VCA_DEFAULTS, ...params }
  const { width, height, cell, dem } = input
  const shape: GridShape = { width, height, cell }
  const n = width * height
  const slope = input.slope ?? slopePercent(dem, shape)
  const streams = rasterizeStreams(input.streams, shape)
  const usePrecip = input.streams.some((s) => s.precipMm != null)

  // 1. Slope mask (NA where the slope is).
  const mSlope = new Uint8Array(n)
  for (let i = 0; i < n; i++) mSlope[i] = Number.isNaN(slope[i]) ? NA : slope[i] <= p.slopeThreshold ? 1 : 0
  // 2. Distance mask.
  const dist = distanceToMarked(streams.marked, shape)
  const mDist = new Uint8Array(n)
  for (let i = 0; i < n; i++) mDist[i] = dist[i] <= p.maxWidth / 2 ? 1 : 0
  // 3. Cost distance over percent slope. Flat ground is floored to 1e-6 so it never acts as a source
  //    (flooded#41); stream cells are the sources.
  const friction = new Float64Array(n)
  for (let i = 0; i < n; i++) friction[i] = slope[i] === 0 ? 1e-6 : slope[i]
  const cost = costDistance(friction, streams.marked, shape)
  const mCost = new Uint8Array(n)
  for (let i = 0; i < n; i++) mCost[i] = Number.isNaN(cost[i]) ? NA : cost[i] < p.costThreshold ? 1 : 0
  // 4. Flood model: the water surface at each stream cell, interpolated over the corridor.
  const points: { col: number; row: number; value: number }[] = []
  for (let i = 0; i < n; i++) {
    if (!streams.marked[i] || Number.isNaN(dem[i])) continue
    const pr = usePrecip ? (Number.isNaN(streams.precip[i]) ? null : streams.precip[i]) : null
    if (usePrecip && pr == null) continue // flooded: no precipitation value, no surface
    const r = (i / width) | 0
    points.push({ col: i - r * width, row: r, value: dem[i] + bankfullDepth(streams.area[i], pr) * p.floodFactor })
  }
  const corridor = new Uint8Array(n)
  for (let i = 0; i < n; i++) corridor[i] = dist[i] <= p.maxWidth / 2 && !Number.isNaN(dem[i]) ? 1 : 0
  const surface = inverseDistance(points, corridor, shape, p.maxWidth / 2, 2)
  const floodDepth = new Float64Array(n).fill(NaN)
  const mFlood = new Uint8Array(n)
  let floodedCells = 0
  for (let i = 0; i < n; i++) {
    if (streams.marked[i]) {
      mFlood[i] = 1
      continue
    }
    const depth = surface[i] - dem[i]
    if (depth > 0) {
      floodDepth[i] = depth
      mFlood[i] = 1
      floodedCells++
    }
  }
  // Combine (AND, NA propagating as terra's product does).
  let valley = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const a = mSlope[i],
      c = mCost[i]
    valley[i] = a === NA || c === NA ? NA : a & mDist[i] & c & mFlood[i]
  }
  const combined = countOnes(valley)
  // Closing (3 × 3 max then min).
  valley = focal3(focal3(valley, shape, 'max'), shape, 'min')
  // Fill holes: 8-connected patches of non-valley cells under the hole threshold become valley.
  const cellArea = cell * cell
  const holes = labelPatches((i) => valley[i] === 0, shape, 8)
  for (let i = 0; i < n; i++)
    if (holes.labels[i] && holes.sizes[holes.labels[i]] * cellArea < p.holeThreshold) valley[i] = 1
  // Drop small valley patches.
  const patches = labelPatches((i) => valley[i] === 1, shape, 8)
  for (let i = 0; i < n; i++)
    if (patches.labels[i] && patches.sizes[patches.labels[i]] * cellArea < p.sizeThreshold) valley[i] = 0
  for (let i = 0; i < n; i++) if (valley[i] === NA) valley[i] = 0
  // Majority filter, then no DEM, no measurement.
  valley = focal3(valley, shape, 'modal')
  for (let i = 0; i < n; i++) if (Number.isNaN(dem[i])) valley[i] = NA
  // Channel buffer and waterbodies, which do not depend on the DEM.
  const channelBuffer = input.channelBuffer ?? input.streams.some((s) => s.channelWidthM != null)
  if (channelBuffer)
    for (const s of input.streams)
      if (s.channelWidthM != null && s.channelWidthM > 0)
        burnLineBuffer(s.line, s.channelWidthM / 2 / cell, shape, (i) => (valley[i] = 1))
  for (const polygon of input.waterbodies ?? []) burnPolygon(polygon, shape, (i) => (valley[i] = 1))

  const valleyCells = countOnes(valley)
  return {
    valley,
    floodDepth,
    areaHa: (valleyCells * cellArea) / 1e4,
    counts: {
      streamCells: countOnes(streams.marked),
      gentleSlope: countOnes(mSlope),
      withinDistance: countOnes(mDist),
      costBelow: countOnes(mCost),
      flooded: floodedCells,
      combined,
      valley: valleyCells,
    },
  }
}

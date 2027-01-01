/**
 * Surface hydrology on a {@link SurfaceGrid}: depression filling, D8 flow, contributing area and
 * stream lines, and a comparison of the existing ground against the design surface the road
 * leaves behind (see `designSurface.ts`).
 *
 * This is a planning screen, not a hydrotechnical design. It routes rain over the surface only:
 * no infiltration, subsurface flow, channel hydraulics, snowmelt or storage routing, and the
 * culvert check is a full-pipe Manning capacity against a Rational-method peak.
 * Pure: projection is passed in, no DOM or network access.
 */
import { carveCulvert, roadFrame, type CulvertChannel } from './designSurface'
import { cellCentre, cloneSurfaceGrid, type SurfaceGrid, type ToGrid, type ToLonLat } from './surfaceGrid'
import type { Coordinate, Culvert, RoadAnalysis } from './types'

// The road analysis retains its original imports. The same pure grid operations
// run against rectangular terrain previews in Urban studio.
import {
  D8_ROW_OFFSETS as D_ROW,
  D8_COLUMN_OFFSETS as D_COL,
  downstream,
  extractStreams,
  fillDepressions,
  flowAccumulation,
  flowDirections,
  type StreamCollection,
} from '@pgmaps/geo-toolkit/grids'
export {
  OUTLET,
  MISSING,
  downstream,
  extractStreams,
  fillDepressions,
  flowAccumulation,
  flowDirections,
  type FilledSurface,
  type StreamCollection,
  type StreamProperties,
} from '@pgmaps/geo-toolkit/grids'

/** Standard round culvert diameters (m) the size check picks from. */
export const STANDARD_CULVERT_DIAMETERS_M = [0.3, 0.4, 0.5, 0.6, 0.8, 0.9, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0, 2.4, 3.0]

/** Rational method peak flow, m³/s: Q = C·i·A / 360 with i in mm/h and A in hectares. */
export const rationalPeakFlow = (runoffCoefficient: number, rainfallMmPerHr: number, areaHa: number) =>
  (runoffCoefficient * rainfallMmPerHr * areaHa) / 360

/** Manning full-pipe capacity of a round barrel, m³/s: Q = (1/n)·(πD²/4)·(D/4)^(2/3)·√S. */
export const fullPipeCapacity = (diameterM: number, slope: number, manningN: number) =>
  (1 / manningN) * ((Math.PI * diameterM ** 2) / 4) * (diameterM / 4) ** (2 / 3) * Math.sqrt(Math.max(0, slope))

/** Smallest standard diameter whose full-pipe capacity carries `flow`, or null if none does. */
export function minimumDiameter(
  flow: number,
  slope: number,
  manningN: number,
  sizes: readonly number[] = STANDARD_CULVERT_DIAMETERS_M,
): number | null {
  return [...sizes].sort((a, b) => a - b).find((d) => fullPipeCapacity(d, slope, manningN) >= flow) ?? null
}

export interface PondingSummary {
  cells: number
  areaM2: number
  maxDepthM: number
  volumeM3: number
}
export interface PondProperties extends PondingSummary {
  id: string
  /** Chainage and signed offset (negative left) of the deepest cell. */
  chainage: number
  offsetM: number
  /** Largest contributing area of any cell in the pond: what drains into it, hectares. */
  areaHa: number
  /** Some cell lies in or beside the footprint, e.g. water dammed against the uphill fill toe. */
  touchesRoad: boolean
}
export interface StreamCrossing {
  id: string
  /** Where the existing-ground stream enters the road footprint. */
  chainage: number
  coordinate: Coordinate
  areaHa: number
  /** A culvert within the search distance of the entry chainage, if any. */
  culvertId: string | null
  /** Where the same water leaves the footprint on the design surface. */
  exitChainage: number
  exitCoordinate: Coordinate
  /** Contributing area at the design-surface exit (the diverted stream plus whatever joined it). */
  exitAreaHa: number
  /** Culvert channel the design-surface path runs through, if any. */
  throughCulvertId: string | null
  /** |exit − entry| chainage. */
  divertedM: number
  /** True when the road carries the stream further than the diversion threshold along it. */
  redirected: boolean
}
export interface DitchLowPoint {
  id: string
  /** 'outlet' where flow leaves the prism, 'pond' where it collects on the design surface. */
  kind: 'outlet' | 'pond'
  side: 'left' | 'right'
  chainage: number
  coordinate: Coordinate
  areaHa: number
  /** Pond depth, 0 for an outlet. */
  depthM: number
  /** The culvert whose channel carries this flow, else the nearest within the search distance. */
  culvertId: string | null
  throughCulvert: boolean
}
export interface CulvertCheck {
  id: string
  name: string
  chainage: number
  designAreaHa: number
  existingAreaHa: number
  /** Rational-method peak on the design catchment, m³/s. */
  designFlowM3s: number
  /** Full-pipe Manning capacity of the entered diameter, m³/s. */
  capacityM3s: number
  slope: number
  /** True when the slope is the 2% default because the inverts are missing or not falling. */
  slopeAssumed: boolean
  diameterM: number
  minimumDiameterM: number | null
  adequate: boolean
}
export interface SurfaceDrainage {
  streams: StreamCollection
  ponding: PondingSummary
  /** Contributing area per cell, m². */
  accumulation: Float64Array
  /** Fill depth per cell, m. */
  depth: Float64Array
  /** Ephemeral D8 routes for pour-point and watershed analysis; never serialized as a project grid. */
  directions: Int8Array
}
export interface DrainageAnalysis {
  existing: SurfaceDrainage
  design: SurfaceDrainage
  /** Ponding deeper than `pondDepthM` on the design surface where the existing ground had none. */
  newPonding: PondingSummary & { ponds: GeoJSON.FeatureCollection<GeoJSON.Point, PondProperties> }
  crossings: StreamCrossing[]
  lowPoints: DitchLowPoint[]
  culverts: CulvertCheck[]
  warnings: string[]
}
export interface DrainageInput {
  existing: SurfaceGrid
  design: SurfaceGrid
  footprint: Uint8Array
  analysis: RoadAnalysis
  culverts: Culvert[]
  /** Culvert channels from `burnRoad`; recarved on a scratch copy when omitted. */
  channels?: CulvertChannel[]
  toGrid: ToGrid
  toLonLat: ToLonLat
  /** Design storm intensity for the Rational method, mm/h. */
  rainfallMmPerHr: number
  runoffCoefficient: number
  manningN: number
  streamThresholdM2: number
  epsilon?: number
  /** Ponding shallower than this is ignored (fill on flats and burn noise), m. Default 0.05. */
  pondDepthM?: number
  /** A culvert this close in chainage to a crossing or low point is associated with it. Default 15. */
  culvertSearchM?: number
  /** A crossing carried further than this along the road is `redirected`. Default 20. */
  divertThresholdM?: number
  /** Smallest contributing area for a reported low point, m². Default 500 m² (0.05 ha). */
  lowPointMinAreaM2?: number
  /** Slope assumed when a culvert's inverts are missing or not falling. Default 0.02. */
  defaultSlope?: number
}

function surfaceDrainage(grid: SurfaceGrid, input: DrainageInput, idPrefix: string) {
  const { filled, depth } = fillDepressions(grid, { epsilon: input.epsilon })
  const dirs = flowDirections(filled),
    accumulation = flowAccumulation(dirs, grid)
  const streams = extractStreams(accumulation, dirs, grid, input.toLonLat, {
    thresholdM2: input.streamThresholdM2,
    idPrefix,
  })
  const minDepth = input.pondDepthM ?? 0.05,
    cellArea = grid.cellM ** 2
  const ponding: PondingSummary = { cells: 0, areaM2: 0, maxDepthM: 0, volumeM3: 0 }
  for (let i = 0; i < depth.length; i++)
    if (depth[i] > minDepth) {
      ponding.cells++
      ponding.volumeM3 += depth[i] * cellArea
      ponding.maxDepthM = Math.max(ponding.maxDepthM, depth[i])
    }
  ponding.areaM2 = ponding.cells * cellArea
  return { dirs, drainage: { streams, ponding, accumulation, depth, directions: dirs } satisfies SurfaceDrainage }
}

/**
 * Compare drainage on the existing ground and the design surface. A planning estimate, not a
 * hydrotechnical design: culvert flows are Rational-method peaks on D8 catchments at the given
 * storm intensity (no time of concentration), capacities are full-pipe Manning without inlet
 * or outlet control, headwater or debris allowance.
 *
 * - Crossings: each existing-ground stream cell flowing into the footprint is traced on the
 *   design surface to where it leaves the footprint; re-entries of the same stream are folded in.
 * - Low points: footprint cells where design-surface flow of at least `lowPointMinAreaM2` leaves
 *   the prism (the ditch outlets and sags the road creates), plus new ponds in or beside the
 *   footprint draining at least as much. Within 10 m of chainage on one side only the largest is kept.
 * - New ponding: 8-connected clusters of design-surface fill deeper than `pondDepthM` on cells
 *   whose existing ground was not ponded, reported as a point at each cluster's deepest cell.
 */
export function analyzeDrainage(input: DrainageInput): DrainageAnalysis {
  const { existing, design, footprint, analysis, culverts, toGrid, toLonLat } = input
  if (existing.width !== design.width || existing.height !== design.height || footprint.length !== design.values.length)
    throw Error('The existing and design surfaces must share one grid.')
  const warnings: string[] = []
  const w = design.width,
    n = design.values.length,
    cellArea = design.cellM ** 2
  const searchM = input.culvertSearchM ?? 15,
    divertM = input.divertThresholdM ?? 20,
    minDepth = input.pondDepthM ?? 0.05,
    minLowArea = input.lowPointMinAreaM2 ?? 500,
    defaultSlope = input.defaultSlope ?? 0.02
  const frame = roadFrame(analysis, toGrid)
  const before = surfaceDrainage(existing, input, 'existing'),
    after = surfaceDrainage(design, input, 'design')
  const accE = before.drainage.accumulation,
    accD = after.drainage.accumulation
  const lonLat = (i: number) => toLonLat(cellCentre(design, i))
  const locate = (i: number) => {
    const [x, y] = cellCentre(design, i)
    return frame.locate(x, y)
  }

  const scratch = input.channels ? null : cloneSurfaceGrid(design)
  const channels =
    input.channels ??
    culverts
      .map((c) => carveCulvert(scratch!, existing, footprint, frame, c))
      .filter((c): c is CulvertChannel => c !== null)
  const channelOf = new Int32Array(n)
  channels.forEach((c, k) => c.cells.forEach((i) => (channelOf[i] = k + 1)))
  const nearestCulvert = (chainage: number) => {
    let best: Culvert | null = null
    for (const c of culverts)
      if (
        Math.abs(c.chainage - chainage) <= searchM &&
        (!best || Math.abs(c.chainage - chainage) < Math.abs(best.chainage - chainage))
      )
        best = c
    return best?.id ?? null
  }

  // Crossings. Upstream entries first, so a stream's own re-entry downstream is already claimed.
  const thresholdM2 = input.streamThresholdM2
  const entries: number[] = []
  for (let i = 0; i < n; i++) {
    if (footprint[i] || !(accE[i] >= thresholdM2)) continue
    const j = downstream(before.dirs, w, i)
    if (j >= 0 && footprint[j]) entries.push(j)
  }
  entries.sort((a, b) => accE[a] - accE[b])
  const claimed = new Uint8Array(n),
    followCells = Math.ceil(50 / design.cellM)
  const crossings: StreamCrossing[] = []
  for (const entry of new Set(entries)) {
    if (claimed[entry]) continue
    for (let i = entry, outside = 0; i >= 0 && outside <= followCells; i = downstream(before.dirs, w, i)) {
      if (footprint[i]) {
        if (claimed[i] && i !== entry) break
        claimed[i] = 1
        outside = 0
      } else outside++
    }
    let exit = entry,
      through: string | null = null
    for (let steps = 0; steps < n; steps++) {
      if (channelOf[exit]) through ??= channels[channelOf[exit] - 1].id
      if (!footprint[exit]) break
      const j = downstream(after.dirs, w, exit)
      if (j < 0) break
      exit = j
    }
    const at = locate(entry),
      out = locate(exit)
    const divertedM = Math.abs(out.chainage - at.chainage)
    crossings.push({
      id: `crossing-${crossings.length + 1}`,
      chainage: at.chainage,
      coordinate: lonLat(entry),
      areaHa: accE[entry] / 10_000,
      culvertId: nearestCulvert(at.chainage),
      exitChainage: out.chainage,
      exitCoordinate: lonLat(exit),
      exitAreaHa: accD[exit] / 10_000,
      throughCulvertId: through,
      divertedM,
      redirected: divertedM > divertM,
    })
  }
  crossings.sort((a, b) => a.chainage - b.chainage)

  // New ponding clusters on the design surface.
  const depthE = before.drainage.depth,
    depthD = after.drainage.depth
  const ponded = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (depthD[i] > minDepth && !(depthE[i] > minDepth)) ponded[i] = 1
  const queue = new Int32Array(n)
  const ponds: GeoJSON.Feature<GeoJSON.Point, PondProperties>[] = []
  const total: PondingSummary = { cells: 0, areaM2: 0, maxDepthM: 0, volumeM3: 0 }
  for (let seed = 0; seed < n; seed++) {
    if (ponded[seed] !== 1) continue
    let head = 0,
      tail = 0,
      deepest = seed,
      volume = 0,
      touchesRoad = false,
      catchment = 0
    queue[tail++] = seed
    ponded[seed] = 2
    while (head < tail) {
      const i = queue[head++],
        row = (i / w) | 0,
        col = i - row * w
      volume += depthD[i] * cellArea
      if (depthD[i] > depthD[deepest]) deepest = i
      if (footprint[i]) touchesRoad = true
      catchment = Math.max(catchment, accD[i])
      for (let k = 0; k < 8; k++) {
        const r = row + D_ROW[k],
          q = col + D_COL[k]
        if (r < 0 || q < 0 || r >= design.height || q >= w) continue
        const j = r * w + q
        if (footprint[j]) touchesRoad = true
        if (ponded[j] === 1) {
          ponded[j] = 2
          queue[tail++] = j
        }
      }
    }
    const place = locate(deepest)
    const summary: PondingSummary = {
      cells: tail,
      areaM2: tail * cellArea,
      maxDepthM: depthD[deepest],
      volumeM3: volume,
    }
    total.cells += tail
    total.areaM2 += summary.areaM2
    total.volumeM3 += volume
    total.maxDepthM = Math.max(total.maxDepthM, summary.maxDepthM)
    ponds.push({
      type: 'Feature',
      properties: {
        id: `pond-${ponds.length + 1}`,
        ...summary,
        chainage: place.chainage,
        offsetM: place.offset,
        areaHa: catchment / 10_000,
        touchesRoad,
      },
      geometry: { type: 'Point', coordinates: lonLat(deepest) },
    })
  }

  // Low points: where concentrated design-surface flow leaves the prism, and ponds on it.
  type Candidate = Omit<DitchLowPoint, 'id'>
  const candidates: Candidate[] = []
  for (let i = 0; i < n; i++) {
    if (!footprint[i] || !(accD[i] >= minLowArea)) continue
    const j = downstream(after.dirs, w, i)
    if (j >= 0 && footprint[j]) continue
    const place = locate(i),
      channel = channelOf[i] ? channels[channelOf[i] - 1].id : null
    candidates.push({
      kind: 'outlet',
      side: place.offset < 0 ? 'left' : 'right',
      chainage: place.chainage,
      coordinate: lonLat(i),
      areaHa: accD[i] / 10_000,
      depthM: 0,
      culvertId: channel ?? nearestCulvert(place.chainage),
      throughCulvert: channel !== null,
    })
  }
  for (const pond of ponds) {
    const p = pond.properties
    if (!p.touchesRoad || p.areaHa * 10_000 < minLowArea) continue
    candidates.push({
      kind: 'pond',
      side: p.offsetM < 0 ? 'left' : 'right',
      chainage: p.chainage,
      coordinate: pond.geometry.coordinates as Coordinate,
      areaHa: p.areaHa,
      depthM: p.maxDepthM,
      culvertId: nearestCulvert(p.chainage),
      throughCulvert: false,
    })
  }
  candidates.sort((a, b) => b.areaHa - a.areaHa || (a.kind === 'pond' ? -1 : 1))
  const kept: Candidate[] = []
  for (const c of candidates)
    if (!kept.some((k) => k.side === c.side && k.kind === c.kind && Math.abs(k.chainage - c.chainage) < 10))
      kept.push(c)
  const lowPoints = kept.sort((a, b) => a.chainage - b.chainage).map((c, index) => ({ id: `low-${index + 1}`, ...c }))

  // Culvert size check.
  const culvertChecks: CulvertCheck[] = []
  for (const c of culverts) {
    const channel = channels.find((ch) => ch.id === c.id)
    if (!channel) {
      warnings.push(`${c.name}: outside the road or the surface grid; not checked.`)
      continue
    }
    let designArea = 0,
      existingArea = 0
    for (const i of channel.barrel) {
      designArea = Math.max(designArea, accD[i])
      existingArea = Math.max(existingArea, accE[i])
    }
    const fall =
      c.inletInvertM !== null && c.outletInvertM !== null && c.lengthM > 0
        ? (c.inletInvertM - c.outletInvertM) / c.lengthM
        : NaN
    const slopeAssumed = !(fall > 0),
      slope = slopeAssumed ? defaultSlope : fall
    const designAreaHa = designArea / 10_000
    const designFlowM3s = rationalPeakFlow(input.runoffCoefficient, input.rainfallMmPerHr, designAreaHa)
    const capacityM3s = fullPipeCapacity(c.diameterM, slope, input.manningN)
    if (channel.assumedInverts) warnings.push(`${c.name}: inverts missing; channel set 0.3 m below the lower end.`)
    culvertChecks.push({
      id: c.id,
      name: c.name,
      chainage: c.chainage,
      designAreaHa,
      existingAreaHa: existingArea / 10_000,
      designFlowM3s,
      capacityM3s,
      slope,
      slopeAssumed,
      diameterM: c.diameterM,
      minimumDiameterM: minimumDiameter(designFlowM3s, slope, input.manningN),
      adequate: capacityM3s >= designFlowM3s,
    })
  }

  return {
    existing: before.drainage,
    design: after.drainage,
    newPonding: { ...total, ponds: { type: 'FeatureCollection', features: ponds } },
    crossings,
    lowPoints,
    culverts: culvertChecks,
    warnings,
  }
}

/**
 * One drainage check: sample the terrain along the road (the tiles within the upslope buffer, see
 * `corridorGrid.ts`), burn the road prism and culverts in, and compare flow on the existing ground
 * with flow on the design surface. Pure: the terrain is an ElevationSource and the projection is
 * passed in, so a run can be checked outside a browser.
 */
import { sampleCorridorGrid } from './corridorGrid'
import { burnRoad } from './designSurface'
import { analyzeDrainage, DITCH_DETAIL_CELL_M, type DrainageAnalysis } from './hydrology'
import { parseDepressionPolicy, type DepressionPolicy } from './drainagePolicies'
import { activeConcentration, timingFlagText, type ConcentrationSettings } from './timeOfConcentration'
import type { ToGrid, ToLonLat } from './surfaceGrid'
import type { Culvert, RoadAnalysis, TerrainSource } from './types'
import {
  delineateCatchment,
  delineateWatersheds,
  type CatchmentResult,
  type DrainageGrid,
  type PourPoint,
  type CatchmentProperties,
} from '../../lib/watershed/catchments'

export interface DrainageSettings {
  /** Design storm intensity, mm/h. */
  rainfallMmPerHr: number
  runoffCoefficient: number
  manningN: number
  /** Contributing area at which a flow line is drawn as a stream, ha. */
  streamThresholdHa: number
  /** Ground sampled beyond the catch lines, so upslope catchments are not cut off, m. */
  bufferM: number
  /** Omitted retains the legacy full Priority-Flood conditioning. */
  depressionPolicy?: DepressionPolicy
  /** Optional coarser working grid; never finer than the source or the 1 m sampling floor. */
  workingResolutionM?: number
  /**
   * Per-culvert intensity: Kirpich time of concentration on each culvert's longest flow path and
   * the IDF intensity at it (`timeOfConcentration.ts`). Omitted or off: `rainfallMmPerHr` for
   * every culvert, as before.
   */
  concentration?: ConcentrationSettings
}
/** Forested-hillside planning defaults: C 0.35, corrugated steel pipe n 0.024. */
export const DEFAULT_DRAINAGE_SETTINGS: DrainageSettings = {
  rainfallMmPerHr: 50,
  runoffCoefficient: 0.35,
  manningN: 0.024,
  streamThresholdHa: 1,
  bufferM: 250,
}

/** At most this many cells are routed (held in the corridor's tiles); the cell grows ×1.25 until they fit. */
export const MAX_DRAINAGE_ROUTED_CELLS = 4_194_304
/** A culvert apron reaches this far past the barrel end (`burnRoad`'s default `apronM`). */
const CULVERT_APRON_M = 10

export interface DrainageRun extends DrainageAnalysis {
  cellM: number
  /** Cells routed: those inside the grid of the tiles held along the road. */
  cells: number
  changedCells: number
  settings: DrainageSettings
  /** Actual sampling decisions, including automatic coarsening to fit the cell budget. */
  resolution: {
    sourceM: number
    requestedM?: number
    minimumM: number
    actualM: number
    /** The budget on routed cells. */
    maxCells: number
    coarsenedForBudget: boolean
  }
  /** What was sampled and routed, against the box around the road a dense grid would hold. */
  domain: {
    /** Cells of the box around the road and its buffer at this cell. */
    boxCells: number
    /** Cells of the tiles within the buffer of the road, sampled from the terrain. */
    sampledCells: number
    /** Cells of the tiles kept: with ground, or within the road's own reach. */
    routedCells: number
    /** Routed cells with ground. */
    groundCells: number
    /** Tile side, cells. */
    tileCells: number
  }
  /** Features for the plan, each with a `role` (see PlanView's `drainage` prop). */
  plan: GeoJSON.FeatureCollection
  /** The full grid's frame and the cells routed in it; the tiles themselves are not kept. */
  grid: Omit<DrainageGrid, 'tiles'> & { routedCells: number }
  catchment?: CatchmentResult
  watersheds?: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, CatchmentProperties>
}

export function runDrainage({
  terrain,
  analysis,
  culverts,
  toGrid,
  toLonLat,
  resolutionM,
  settings,
  maxCells = MAX_DRAINAGE_ROUTED_CELLS,
  pourPoint,
  watershedMinAreaHa,
}: {
  terrain: TerrainSource
  analysis: RoadAnalysis
  culverts: Culvert[]
  toGrid: ToGrid
  toLonLat: ToLonLat
  /** The terrain's native resolution: the grid is never finer than its source. */
  resolutionM: number
  settings: DrainageSettings
  maxCells?: number
  pourPoint?: PourPoint
  /** Omitted skips watershed partitioning. Zero includes every raster outlet basin within the output budget. */
  watershedMinAreaHa?: number
}): DrainageRun {
  if (!Number.isFinite(resolutionM) || resolutionM <= 0 || resolutionM > 100_000)
    throw Error('The source resolution must be greater than zero and at most 100,000 m.')
  if (
    settings.workingResolutionM !== undefined &&
    (!Number.isFinite(settings.workingResolutionM) ||
      settings.workingResolutionM <= 0 ||
      settings.workingResolutionM > 100_000)
  )
    throw Error('The working resolution must be greater than zero and at most 100,000 m.')
  if (!Number.isInteger(maxCells) || maxCells < 1 || maxCells > MAX_DRAINAGE_ROUTED_CELLS)
    throw Error('The drainage cell budget must be from 1 to 4,194,304 routed cells.')
  const depressionPolicy = parseDepressionPolicy(settings.depressionPolicy)
  const concentration = activeConcentration(settings.concentration)
  const minimumM = Math.max(1, resolutionM, settings.workingResolutionM ?? 0)
  if (!analysis.stations.some((s) => s.designElevation !== null))
    throw Error('The road has no design elevations on this terrain, so there is no design surface to route over.')
  const corridor = sampleCorridorGrid(terrain, analysis, toGrid, toLonLat, {
    bufferM: settings.bufferM,
    cellM: minimumM,
    maxCells,
    // Culvert barrels run past the catch points by up to half their length, then an apron.
    extraRoadReachM: Math.max(0, ...culverts.map((c) => c.lengthM / 2)) + CULVERT_APRON_M,
  })
  const existing = corridor.grid
  const burned = burnRoad(existing, analysis, toGrid, { culverts })
  const result = analyzeDrainage({
    existing,
    design: burned.surface,
    footprint: burned.footprint,
    channels: burned.channels,
    analysis,
    culverts,
    toGrid,
    toLonLat,
    rainfallMmPerHr: settings.rainfallMmPerHr,
    runoffCoefficient: settings.runoffCoefficient,
    manningN: settings.manningN,
    streamThresholdM2: settings.streamThresholdHa * 10_000,
    depressionPolicy,
    ...(concentration ? { concentration } : {}),
  })
  result.warnings.push(
    'Contributing areas stop at the sampled buffer and terrain-data edges. Increase the upslope buffer and compare catchments before relying on the flow estimate.',
  )
  if (existing.cellM > minimumM)
    result.warnings.push(
      `The working grid was coarsened from ${minimumM.toFixed(2)} m to ${existing.cellM.toFixed(2)} m to fit the ${maxCells.toLocaleString('en-CA')}-cell budget of routed cells.`,
    )
  if (settings.workingResolutionM !== undefined && settings.workingResolutionM < Math.max(1, resolutionM))
    result.warnings.push(
      'The requested working resolution was limited by the source resolution and the 1 m sampling floor.',
    )
  if (depressionPolicy.mode !== 'fill-all')
    result.warnings.push(
      depressionPolicy.mode === 'preserve'
        ? 'Depressions remain unfilled for flow routing. Interior sinks retain contributing area; reported ponding is potential depth to spill, not simulated water storage.'
        : `Only connected depressions requiring at most ${depressionPolicy.maxDepthM} m of fill were conditioned. Deeper depressions remain sinks; reported ponding is potential depth to spill.`,
    )
  if (
    depressionPolicy.mode !== 'fill-all' &&
    result.existing.conditioning.interiorSinkCells + result.design.conditioning.interiorSinkCells > 0
  )
    result.warnings.push(
      'Retained closed flats can have multiple terminal cells. A selected sink catchment may cover only part of a closed flat depression; inspect nearby sinks and ponding before treating it as the whole basin.',
    )
  const missingCells = corridor.sampledCells - corridor.groundCells
  if (missingCells)
    result.warnings.push(
      `${missingCells.toLocaleString('en-CA')} sampled cells have no ground. Data gaps act as outlets and can cut off upstream catchments; load terrain covering the contributing area.`,
    )
  if (existing.cellM > DITCH_DETAIL_CELL_M)
    result.warnings.push(
      `${existing.cellM.toFixed(2)} m cells may not resolve narrow ditches or culvert channels, so cross-drain candidates are screening only. Use bare-earth terrain of ${DITCH_DETAIL_CELL_M} m cells or finer to review local drainage details.`,
    )
  for (const culvert of result.culverts)
    if (culvert.existingAreaHa >= 0.05 && culvert.designAreaHa < culvert.existingAreaHa / 2)
      result.warnings.push(
        `${culvert.name}: the modeled design catchment (${culvert.designAreaHa.toFixed(2)} ha) is much smaller than the existing-ground catchment (${culvert.existingAreaHa.toFixed(2)} ha). Inspect diverted flow, the inlet location and terrain detail before relying on this pipe check.`,
      )
  if (concentration) {
    result.warnings.push(
      `Each culvert's intensity is the IDF curve's at its own time of concentration (Kirpich on its longest flow path, ${concentration.slopeMethod} slope, at least ${concentration.minimumTcMin} min), not ${settings.rainfallMmPerHr} mm/h. Kirpich was fitted to small channelled agricultural catchments; on forested hillslopes it tends to give a short Tc and so a high intensity.`,
    )
    for (const culvert of result.culverts)
      if (culvert.timing?.flags.length)
        result.warnings.push(
          `${culvert.name}: ${culvert.timing.flags.map((flag) => timingFlagText(flag, culvert.timing!, culvert.designAreaHa)).join('; ')}.`,
        )
  }
  const grid = {
    origin: existing.origin,
    cellM: existing.cellM,
    width: existing.width,
    height: existing.height,
    routedCells: corridor.heldCells,
  }
  const catchmentSurface = pourPoint?.surface === 'existing' ? result.existing : result.design
  const catchment = pourPoint
    ? delineateCatchment(
        existing,
        catchmentSurface.directions,
        catchmentSurface.accumulation,
        pourPoint,
        toGrid,
        toLonLat,
        pourPoint.surface === 'existing' ? existing.values : burned.surface.values,
        pourPoint.surface === 'existing' ? result.design.directions : result.existing.directions,
      )
    : undefined
  const watersheds =
    watershedMinAreaHa === undefined
      ? undefined
      : delineateWatersheds(existing, catchmentSurface.directions, toLonLat, {
          minAreaHa: watershedMinAreaHa,
          surface: pourPoint?.surface ?? 'design',
        })
  if (catchment?.feature.properties.truncated)
    result.warnings.push(
      'The selected catchment touches the sampled grid edge or missing terrain. Its area may be truncated; expand terrain/buffer and compare.',
    )
  if (catchment && !catchment.change)
    result.warnings.push('The other surface has no ground at this outlet. Catchment change is unavailable.')
  else if (catchment?.change?.comparisonTruncated && !catchment.feature.properties.truncated)
    result.warnings.push(
      'The comparison catchment touches a sampled edge or a terrain gap. Its contributing area may be truncated.',
    )
  const features: GeoJSON.Feature[] = [
    ...(watersheds?.features ?? []),
    ...(catchment
      ? [
          catchment.feature,
          {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: catchment.snappedCoordinate },
            properties: {
              role: 'pour-point',
              ...catchment.change,
              areaHa: catchment.feature.properties.areaHa,
              snapPolicy: catchment.snapPolicy,
              snappedDistanceM: catchment.snappedDistanceM,
              outletCell: catchment.outletCell,
              ...(catchment.selectedElevationM === undefined
                ? {}
                : { selectedElevationM: catchment.selectedElevationM }),
            },
          },
        ]
      : []),
    ...result.existing.streams.features.map((f) => ({
      ...f,
      properties: { ...f.properties, role: 'stream-existing' },
    })),
    ...result.design.streams.features.map((f) => ({ ...f, properties: { ...f.properties, role: 'stream-design' } })),
    ...result.crossings
      .filter((c) => c.redirected && !c.throughCulvertId)
      .map(
        (c): GeoJSON.Feature => ({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [c.coordinate, c.exitCoordinate] },
          properties: { role: 'diversion', id: c.id, divertedM: c.divertedM },
        }),
      ),
    ...result.lowPoints
      .filter((p) => !p.throughCulvert)
      .map(
        (p): GeoJSON.Feature => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: p.coordinate },
          properties: {
            role: 'low-point',
            id: p.id,
            kind: p.kind,
            chainage: p.chainage,
            fromChainage: p.fromChainage,
            toChainage: p.toChainage,
            outlets: p.outlets,
            areaHa: p.areaHa,
            screening: existing.cellM > DITCH_DETAIL_CELL_M,
          },
        }),
      ),
    ...result.newPonding.ponds.features.map((f) => ({ ...f, properties: { ...f.properties, role: 'pond' } })),
  ]
  return {
    ...result,
    cellM: existing.cellM,
    cells: corridor.heldCells,
    changedCells: burned.changedCells,
    settings: { ...settings, depressionPolicy },
    resolution: {
      sourceM: resolutionM,
      ...(settings.workingResolutionM === undefined ? {} : { requestedM: settings.workingResolutionM }),
      minimumM,
      actualM: existing.cellM,
      maxCells,
      coarsenedForBudget: existing.cellM > minimumM,
    },
    domain: {
      boxCells: corridor.boxCells,
      sampledCells: corridor.sampledCells,
      routedCells: corridor.heldCells,
      groundCells: corridor.groundCells,
      tileCells: existing.tiles.side,
    },
    grid,
    catchment,
    watersheds,
    plan: { type: 'FeatureCollection', features },
  }
}

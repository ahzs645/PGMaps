/**
 * One sightline run from its input to its result: the terrain and the vegetation read, then `computeAnalysis`.
 *
 * The analysis worker (`analysis.worker.ts`) and the command-line runner (`scripts/forestry/run-analysis.ts`) both
 * call this, so a run made off the page is the page's own run: the same bounds, tile range, refusals, inventory
 * reading and context. How tiles and the inventory are fetched (and kept) is passed in. Keep this file free of DOM and
 * network access.
 */

import { analysisBounds, buildStations, computeAnalysis, type AnalysisContext, type TerrainInfo } from './analysis'
import {
  clampVegetationBounds,
  forestedGeometries,
  nonVegetatedGeometries,
  nonVegetatedNear,
  type VegetationResult,
} from './bcVegetationInventory'
import type { CanopyStand } from './canopy'
import { groundCoverFromBclcs } from './forest'
import { coverSourceFromVri, type SceneCoverSource } from './sceneCover'
import { localRasterResolution, rasterSampler } from '@/lib/forestry/terrain/localRaster'
import {
  MAX_DEM_TILES,
  demResolutionMeters,
  demTileRange,
  type DemTileRange,
  type ElevationSource,
} from '@/lib/forestry/terrain/terrain'
import { keptCopySource } from '@/lib/offline/keptReads'
import { polygonBounds, type PolygonGeometry } from './visibility'
import type { AnalysisInput, AnalysisProgress, AnalysisResult, InventoryEvidence } from './types'

/** How long the vegetation read may take before the run goes on without it. */
export const VEGETATION_TIMEOUT_MS = 30_000

export type AnalysisJobSources = {
  /** The DEM mosaic over `range` (the toolkit's `loadElevationGrid`, or a loader that also keeps the tiles). */
  loadTerrain: (
    range: DemTileRange,
    onProgress: (completed: number, total: number) => void,
  ) => Promise<{ grid: ElevationSource; missingTileCount: number }>
  /** VRI rank-1 inside `bounds` (`fetchVegetationStands`). A rejection costs the run its inventory, not the run. */
  readVegetation: (bounds: [number, number, number, number], signal: AbortSignal) => Promise<VegetationResult>
  onProgress?: (progress: AnalysisProgress) => void
  /** The time stamped on a live read; the run's own clock by default. */
  now?: () => string
}

/** What the run was given, besides its input: what a retained archive keeps (`retainRun`). */
export type AnalysisJobInputs = {
  terrain: TerrainInfo
  range: DemTileRange | null
  canopy: CanopyStand[]
  forested: PolygonGeometry[]
  context: AnalysisContext
}

export async function runAnalysisJob(
  input: AnalysisInput,
  sources: AnalysisJobSources,
  inspection?: AnalysisContext['inspection'],
): Promise<{ result: AnalysisResult; inputs: AnalysisJobInputs }> {
  const now = sources.now ?? (() => new Date().toISOString())
  const progress = (p: AnalysisProgress) => sources.onProgress?.(p)
  const stations = buildStations(input)
  if (stations.length === 0) throw new Error('Place a viewpoint on the road first')
  if (input.targets.length === 0) throw new Error('Add at least one polygon to assess')

  const bounds = analysisBounds(input, stations)
  if (!bounds) throw new Error('Nothing in range of the viewpoint')

  // Pad by a tile so terrain normals and grazing sightlines at the edge of the
  // area still have ground under them.
  const range = demTileRange(bounds, input.settings.demZoom, 600)
  const localTerrain = input.localRasters?.find((r) => r.kind === 'terrain')
  if (!localTerrain && range.tileCount > MAX_DEM_TILES) {
    throw new Error(
      `This area needs ${range.tileCount} terrain tiles at zoom ${input.settings.demZoom}. ` +
        'Lower the terrain detail or shorten the view distance.',
    )
  }

  progress({ phase: 'terrain', completed: 0, total: range.tileCount })

  // The vegetation query does not depend on the terrain, so it starts with it
  // rather than after it: waiting cost about 2.5 s a run in a trace of the
  // road view. Settled here, never rejected, so an early throw below cannot
  // leave it unhandled; the timeout and abort still bound it.
  const wantsGreenArea = input.targets.some((target) => target.role === 'landscape')
  const wantsVegetation = input.settings.screeningEnabled || wantsGreenArea
  const vegetationAbort = new AbortController()
  const vegetationTimeout = wantsVegetation
    ? setTimeout(() => vegetationAbort.abort(), VEGETATION_TIMEOUT_MS)
    : undefined
  const vegetationRequest = wantsVegetation
    ? sources.readVegetation(bounds, vegetationAbort.signal).then(
        (response) => ({ response, failed: false as const }),
        () => ({ response: null, failed: true as const }),
      )
    : null

  const { grid, missingTileCount } = localTerrain
    ? { grid: rasterSampler(localTerrain), missingTileCount: 0 }
    : await sources.loadTerrain(range, (completed, total) => progress({ phase: 'terrain', completed, total }))

  // Terrain the mosaic is missing never blocks a sightline, so a run built on
  // mostly-absent tiles would report everything as visible. A stray hole is
  // worth a warning; this much of one is worth refusing to answer.
  if (missingTileCount > range.tileCount / 3) {
    vegetationAbort.abort()
    clearTimeout(vegetationTimeout)
    throw new Error(
      `Only ${range.tileCount - missingTileCount} of ${range.tileCount} terrain tiles loaded. ` +
        'Check the connection and run again.',
    )
  }

  // One vegetation query answers two questions: which ground is treed, which
  // is what the planimetric figure divides by, and how tall that timber is,
  // which is what screens a view. Both are optional context — a failed query
  // costs accuracy, not the whole run — so each degrades on its own.
  let canopyStands: CanopyStand[] = []
  // Non-treed inventory ground, for the road view only: no figure reads it.
  let renderCover: NonNullable<AnalysisResult['renderCover']> = []
  let sceneCover: SceneCoverSource | undefined
  let forestedGround: PolygonGeometry[] = []
  let nonVegetatedGround: PolygonGeometry[] = []
  let nonVegetatedAll: PolygonGeometry[] = []
  let vegetation: InventoryEvidence = { status: 'not-requested' }
  if (vegetationRequest) {
    const queryBounds = clampVegetationBounds(bounds)
    try {
      const settled = await vegetationRequest
      if (settled.failed) throw new Error('Vegetation query failed')
      const response = settled.response
      const { stands } = response
      const limited = response.truncated || queryBounds.some((coordinate, i) => Math.abs(coordinate - bounds[i]) > 1e-8)
      const missingHeights =
        input.settings.screeningEnabled &&
        stands.some((stand) => stand.treed && (stand.heightMeters === null || stand.heightMeters <= 0))
      vegetation = {
        status: !stands.length ? 'unavailable' : limited || missingHeights ? 'partial' : 'complete',
        bounds: queryBounds,
        // A kept copy carries the day it was read, and says it is one.
        retrievedAt: response.copyReadAt ?? now(),
        source: response.copyReadAt ? keptCopySource('BC VRI rank-1 WFS') : 'BC VRI rank-1 WFS',
      }
      if (wantsGreenArea) {
        forestedGround = forestedGeometries(stands)
        nonVegetatedAll = nonVegetatedGeometries(stands)
        // Rock for VIA figures, around the landforms only: display, never a figure.
        const landforms = input.targets
          .filter((target) => target.role === 'landscape')
          .map((t) => polygonBounds(t.geometry))
        if (landforms.length)
          nonVegetatedGround = nonVegetatedNear(stands, [
            Math.min(...landforms.map((b) => b[0])),
            Math.min(...landforms.map((b) => b[1])),
            Math.max(...landforms.map((b) => b[2])),
            Math.max(...landforms.map((b) => b[3])),
          ])
      }
      renderCover = stands.flatMap((stand) => {
        const cover = stand.landCover
          ? groundCoverFromBclcs(
              stand.landCover.level2,
              stand.landCover.level3,
              stand.landCover.level4,
              stand.landCover.level5,
            )
          : null
        return cover ? [{ geometry: stand.geometry, cover }] : []
      })
      // A scene package's ground cover: open ground only when the read was whole (closed forest is then the
      // default inside its box), every stand when it was cut short.
      sceneCover = coverSourceFromVri(stands, response.truncated ? [] : [queryBounds], {
        keepForest: response.truncated,
        ...(response.truncated
          ? { note: 'Ground cover: the run’s VRI read hit its polygon cap; ground it missed is unknown.' }
          : {}),
      })
      // Keep the same stand records for rendering even when numerical screening is off.
      canopyStands = stands.flatMap((stand) =>
        stand.treed && stand.heightMeters !== null && stand.heightMeters > 0
          ? [
              {
                heightMeters: stand.heightMeters,
                crownClosurePercent: stand.crownClosurePercent,
                speciesCode: stand.speciesCode,
                stemsPerHa: stand.stemsPerHa ?? null,
                speciesComposition: stand.speciesComposition,
                geometry: stand.geometry,
              },
            ]
          : [],
      )
    } catch {
      vegetation = {
        status: 'unavailable',
        bounds: queryBounds,
        retrievedAt: now(),
        source: 'BC VRI rank-1 WFS',
      }
    } finally {
      clearTimeout(vegetationTimeout)
    }
  }

  const terrain: TerrainInfo = {
    tileCount: localTerrain ? 0 : range.tileCount,
    missingTileCount,
    resolutionMeters: localTerrain
      ? localRasterResolution(localTerrain, stations[0].lat)
      : demResolutionMeters(stations[0].lat, input.settings.demZoom),
  }
  const context: AnalysisContext = { vegetation, inspection, nonVegetatedGround: nonVegetatedAll }
  const result = computeAnalysis(grid, input, terrain, progress, canopyStands, forestedGround, context)
  if (nonVegetatedGround.length) result.nonVegetatedGround = nonVegetatedGround
  result.renderCover = renderCover
  if (sceneCover) result.sceneCover = sceneCover
  result.sourceNotes =
    input.localRasters?.map(
      (r) =>
        `${r.kind}: ${r.name}; EPSG:${r.epsg}; acquired ${r.acquired || 'not recorded'}; vertical reference ${r.verticalReference}; SHA-256 ${r.sha256}`,
    ) ?? []
  if (localTerrain)
    result.quality?.warnings.push(
      'Numerical terrain uses the imported raster. The map and road preview still show AWS terrain; compare against field photographs.',
    )
  return {
    result,
    inputs: {
      terrain,
      range: localTerrain ? null : range,
      canopy: canopyStands,
      forested: forestedGround,
      context,
    },
  }
}

/**
 * One skyline from start to finish: plan the rings, read them near first, sweep as soon as the near
 * ones are in and again when the far ones are, and judge the named peaks. The worker and the page's
 * fallback both run this; it has no DOM or Worker access, so the phone app can too, with its own
 * tile reader.
 */
import type { DemTileLoad } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import {
  computeSkyline,
  loadSkylineRing,
  peakVisibility,
  planSkyline,
  type PeakSight,
  type Skyline,
  type SkylineObserver,
  type SkylinePeak,
  type SkylineRing,
} from '@pgmaps/geo-toolkit/terrain/skyline'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'

export interface SkylineRequest {
  observer: SkylineObserver
  rangeMeters: number
  refraction: number
  /** Most DEM tiles to read (`SKYLINE_TILE_BUDGET`). */
  maxTiles: number
  bearings: number
  /** Cells a side of each seen-ground raster, or null to leave them out. */
  seenCells: number | null
}

export interface SkylineTiming {
  /** Rings read and planned, and how far out the ground read so far reaches. */
  ringsDone: number
  rings: number
  rangeMeters: number
  /** Tiles the plan reads. */
  tiles: number
  /** Milliseconds since the run began, and spent sweeping in this update. */
  elapsedMs: number
  sweepMs: number
}

export interface SkylineUpdate {
  skyline: Skyline
  peaks: PeakSight[]
  timing: SkylineTiming
  /** True for the last update: the whole range has been swept. */
  final: boolean
}

/** Sweep part-way once this much is in: what stands close, then most of what makes a skyline. */
const EARLY_SWEEPS_METERS = [3000, 25_000]

export class NoGroundError extends Error {
  constructor() {
    super('There is no elevation data at this place.')
    this.name = 'NoGroundError'
  }
}

export function createSkylineRunner(load: DemTileLoad) {
  /** The ground of the last sweep, kept to judge peaks that arrive after it. */
  let last: { skyline: Skyline; rings: SkylineRing[] } | null = null

  return {
    /** Judges peaks on the last sweep's ground; null before there is one. */
    peaks(peaks: readonly SkylinePeak[]): PeakSight[] | null {
      return last && peakVisibility(peaks, last.skyline, { rings: last.rings })
    },

    async run(
      request: SkylineRequest,
      peaks: () => readonly SkylinePeak[],
      emit: (update: SkylineUpdate) => void,
      signal: AbortSignal,
    ): Promise<void> {
      const started = performance.now()
      last = null
      const { observer, rangeMeters, refraction, maxTiles, bearings, seenCells } = request
      const center = [observer.lng, observer.lat] as const
      const plan = planSkyline({ center, rangeMeters, dem: MAPTERHORN_DEM, maxTiles })
      // Asked for together, near rings first in the queue, so the far ones download during the first sweep.
      const reads = plan.rings.map((ring) => loadSkylineRing({ ring, center, dem: MAPTERHORN_DEM, load, signal }))
      for (const read of reads) read.catch(() => {})
      const early = [...EARLY_SWEEPS_METERS]
      const rings: SkylineRing[] = []
      for (let i = 0; i < reads.length; i++) {
        const ring = await reads[i]
        if (signal.aborted) return
        if (ring) rings.push(ring)
        // No ground underfoot in the finest ring means there is none in the coarser ones either.
        else if (i === 0) throw new NoGroundError()
        const reached = plan.rings[i].toMeters
        const final = i === reads.length - 1
        if (!final && !(early.length && reached >= early[0])) continue
        while (early.length && reached >= early[0]) early.shift()
        const before = performance.now()
        const skyline = computeSkyline(observer, rings, {
          refraction,
          bearings,
          seenGround: seenCells ? { maxCells: seenCells } : null,
        })
        if (!skyline) throw new NoGroundError()
        last = { skyline, rings: [...rings] }
        emit({
          skyline,
          peaks: peakVisibility(peaks(), skyline, { rings }),
          final,
          timing: {
            ringsDone: i + 1,
            rings: reads.length,
            rangeMeters: reached,
            tiles: plan.tiles,
            elapsedMs: performance.now() - started,
            sweepMs: performance.now() - before,
          },
        })
        // Let a cancel or a newer request in between sweeps.
        await new Promise((resolve) => setTimeout(resolve, 0))
        if (signal.aborted) return
      }
    },
  }
}

export type SkylineRunner = ReturnType<typeof createSkylineRunner>

/** The buffers of an update that can move between threads instead of being copied. */
export function skylineBuffers({ skyline }: SkylineUpdate): ArrayBuffer[] {
  return [
    skyline.altitude,
    skyline.distance,
    skyline.elevation,
    skyline.positions,
    skyline.flags,
    skyline.rivalDistance,
    skyline.nodes,
    skyline.nearHorizon,
    ...skyline.seenGround.map((mask) => mask.cells),
  ].map((array) => array.buffer as ArrayBuffer)
}

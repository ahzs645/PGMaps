/**
 * Heights along a route from interchangeable sources. A sampler answers a list of points with a
 * height for each, NaN where it has none; `sampleLineElevation` walks a line at a spacing and asks
 * one. Three backends:
 *
 * - `demTileSampler`: Terrarium DEM tiles through a loader the caller passes (on the web, the
 *   toolkit's `loadElevationGrid` with PGMaps' tile store: `web/demTiles.ts`).
 * - `openMeteoSampler`: Open-Meteo's elevation API (`openMeteo.ts`), with the caller's `fetch`.
 * - `gridSampler`: an `ElevationSource` the caller already holds, such as an `ElevationGrid` from an
 *   offline pack; nothing is read from the network.
 *
 * DOM-free and Hermes-safe: no global `fetch`, no browser decoding (`docs/route-tools.md`).
 */
import {
  demResolutionMeters,
  demTileRange,
  MAX_DEM_TILES,
  MAX_DEM_ZOOM,
  MIN_DEM_ZOOM,
  DEFAULT_DEM_ZOOM,
  type DemTileRange,
  type ElevationSource,
} from '@pgmaps/geo-toolkit/terrain/terrain'
import { lineBounds, sampleAlong, type LngLat } from './geometry'
import {
  OPEN_METEO_CREDIT,
  OPEN_METEO_MAX_POINTS,
  OPEN_METEO_RESOLUTION_METRES,
  openMeteoElevationUrl,
  openMeteoElevations,
} from './openMeteo'

export type ElevationBackend = 'dem-tiles' | 'open-meteo' | 'grid'

export interface ElevationSampler {
  readonly backend: ElevationBackend
  /** What to credit under a chart drawn from it. */
  readonly credit: string
  readonly creditUrl?: string
  /** The source's ground spacing, when known; sampling much finer than this adds no detail. */
  readonly resolutionMetres?: number
  /** A height in metres for each point, NaN where the source has none. Rejects only on abort or total failure. */
  sample(points: readonly LngLat[], signal?: AbortSignal): Promise<number[]>
}

/** The least a fetch must do for a sampler. The browser's and React Native's `fetch` both fit. */
export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal | null },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

function checkAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) throw Error('Cancelled')
}

/** A sampler over an elevation source already in memory (an `ElevationGrid`, an offline pack's grid). */
export function gridSampler(
  source: ElevationSource,
  options: { credit?: string; creditUrl?: string; resolutionMetres?: number } = {},
): ElevationSampler {
  return {
    backend: 'grid',
    credit: options.credit ?? 'Elevation from the downloaded terrain',
    creditUrl: options.creditUrl,
    resolutionMetres: options.resolutionMetres,
    async sample(points, signal) {
      checkAborted(signal)
      return points.map(([lng, lat]) => {
        const z = source.elevationAt(lng, lat)
        return Number.isFinite(z) ? z : Number.NaN
      })
    },
  }
}

/** Open-Meteo's elevation API, `OPEN_METEO_MAX_POINTS` points a call, one call at a time. */
export function openMeteoSampler(options: { fetch: FetchLike }): ElevationSampler {
  const { fetch } = options
  return {
    backend: 'open-meteo',
    credit: OPEN_METEO_CREDIT.text,
    creditUrl: OPEN_METEO_CREDIT.url,
    resolutionMetres: OPEN_METEO_RESOLUTION_METRES,
    async sample(points, signal) {
      const out: number[] = []
      for (let start = 0; start < points.length; start += OPEN_METEO_MAX_POINTS) {
        checkAborted(signal)
        const batch = points.slice(start, start + OPEN_METEO_MAX_POINTS)
        const response = await fetch(openMeteoElevationUrl(batch), { signal })
        if (!response.ok) throw Error(`Open-Meteo answered ${response.status}.`)
        out.push(...openMeteoElevations(await response.json(), batch.length, false))
      }
      return out
    },
  }
}

/** Reads the DEM tiles of a range into something that answers heights (the toolkit's `ElevationGrid`). */
export type DemGridLoader = (range: DemTileRange, signal?: AbortSignal) => Promise<ElevationSource>

/**
 * The tile range that covers `points` at the finest zoom (from `zoom` down to `MIN_DEM_ZOOM`) whose
 * tile count stays within `maxTiles`, or null when the points span more than that even at the
 * coarsest zoom (a route across the province: use Open-Meteo for it).
 */
export function demRangeFor(
  points: readonly LngLat[],
  zoom = DEFAULT_DEM_ZOOM,
  maxTiles = Math.min(64, MAX_DEM_TILES),
): DemTileRange | null {
  const bounds = lineBounds(points)
  if (!bounds) return null
  for (let z = Math.min(MAX_DEM_ZOOM, Math.max(MIN_DEM_ZOOM, Math.round(zoom))); z >= MIN_DEM_ZOOM; z--) {
    // Half a texel of padding so bilinear reads at the edge find their neighbours.
    const range = demTileRange(bounds, z, demResolutionMeters(bounds[1], z))
    if ((range.maxX - range.minX + 1) * (range.maxY - range.minY + 1) <= maxTiles) return range
  }
  return null
}

/**
 * Terrarium DEM tiles: works out the range the points need and hands it to `loadGrid`. A route too
 * long for `maxTiles` tiles at `MIN_DEM_ZOOM` rejects with a message saying so.
 */
export function demTileSampler(options: {
  loadGrid: DemGridLoader
  zoom?: number
  maxTiles?: number
  credit?: string
  creditUrl?: string
}): ElevationSampler {
  const zoom = options.zoom ?? DEFAULT_DEM_ZOOM
  return {
    backend: 'dem-tiles',
    credit: options.credit ?? 'Elevation from Terrarium terrain tiles (Mapzen, AWS Open Data)',
    creditUrl: options.creditUrl,
    resolutionMetres: demResolutionMeters(54, zoom),
    async sample(points, signal) {
      checkAborted(signal)
      if (!points.length) return []
      const range = demRangeFor(points, zoom, options.maxTiles)
      if (!range) throw Error('This route covers too much ground for terrain tiles. Try Open-Meteo.')
      const grid = await options.loadGrid(range, signal)
      checkAborted(signal)
      return points.map(([lng, lat]) => {
        const z = grid.elevationAt(lng, lat)
        return Number.isFinite(z) ? z : Number.NaN
      })
    },
  }
}

export interface SampledLine {
  points: LngLat[]
  /** Metres from the start of each point. */
  distances: number[]
  /** Metres above sea level, NaN where the source had none. */
  elevations: number[]
  backend: ElevationBackend
  credit: string
  creditUrl?: string
}

/** Default spacing between height samples along a route. */
export const DEFAULT_SAMPLE_SPACING_METRES = 30
/** Default most samples a route asks for. */
export const DEFAULT_MAX_SAMPLES = 400

/**
 * Heights every `spacingMetres` along a line (30 m by default, never finer than the source's own
 * spacing / 2), at most `maxSamples` of them.
 */
export async function sampleLineElevation(
  line: readonly LngLat[],
  sampler: ElevationSampler,
  options: { spacingMetres?: number; maxSamples?: number; signal?: AbortSignal } = {},
): Promise<SampledLine> {
  const floor = sampler.resolutionMetres ? sampler.resolutionMetres / 2 : 1
  const spacing = Math.max(floor, options.spacingMetres ?? DEFAULT_SAMPLE_SPACING_METRES)
  const { points, distances } = sampleAlong(line, spacing, options.maxSamples ?? DEFAULT_MAX_SAMPLES)
  const elevations = points.length ? await sampler.sample(points, options.signal) : []
  if (elevations.length !== points.length) throw Error('The elevation source answered for the wrong number of points.')
  return {
    points,
    distances,
    elevations,
    backend: sampler.backend,
    credit: sampler.credit,
    ...(sampler.creditUrl ? { creditUrl: sampler.creditUrl } : {}),
  }
}

/**
 * The route tools' elevation samplers as the web app builds them: DEM tiles through the toolkit's
 * loader with PGMaps' own tile store (`src/lib/forestry/terrain/demLoader.ts`, Cache Storage
 * `pgmapsTerrainTileStore`, already in the store catalogue), and Open-Meteo through the browser's
 * `fetch`. Browser-only (the DEM decoder uses `createImageBitmap` and `OffscreenCanvas`), so it is
 * not in the core type check; PGMaps Field builds its samplers from `../elevation.ts` directly.
 */
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { TERRAIN_ATTRIBUTION } from '@pgmaps/geo-toolkit/terrain/terrain'
import { demTileSampler, openMeteoSampler, type ElevationBackend, type ElevationSampler } from '../elevation'

/** The backends a web page offers, in the order it lists them. */
export const WEB_ELEVATION_BACKENDS: ReadonlyArray<{ id: Exclude<ElevationBackend, 'grid'>; label: string }> = [
  { id: 'dem-tiles', label: 'Terrain tiles' },
  { id: 'open-meteo', label: 'Open-Meteo' },
]

let dem: ElevationSampler | null = null
let meteo: ElevationSampler | null = null

/** The page's sampler for a backend, made once. */
export function webElevationSampler(backend: Exclude<ElevationBackend, 'grid'>): ElevationSampler {
  if (backend === 'open-meteo')
    // The browser's fetch refuses any `this` but the window, so it is called unbound.
    return (meteo ??= openMeteoSampler({ fetch: (url, init) => fetch(url, init ?? undefined) }))
  return (dem ??= demTileSampler({
    loadGrid: async (range, signal) => (await loadElevationGrid({ range, signal })).grid,
    credit: TERRAIN_ATTRIBUTION.replace(/<[^>]*>/g, ''),
    creditUrl: 'https://registry.opendata.aws/terrain-tiles/',
  }))
}

/**
 * Whole catchments for PGMaps Desktop's utility process (`apps/desktop/src/workers/whole-catchments.ts`),
 * measured as the road designer measures them (`readWholeCatchments` on `loadRegionalTerrain`) but off
 * the page, with up to `DESKTOP_REGIONAL_MAX_TILES` regional tiles rather than the browser's 64 and
 * four times the cells: a long road keeps the full 6 km margin instead of falling back to 3 or 1.5 km,
 * at the DEM's own cell. Tiles are decoded with fast-png: Node has no canvas.
 */
import { decode } from 'fast-png'
import { decodeTerrariumElevation, demTileRange } from '@/lib/forestry/terrain/terrain'
import type { WholeCatchmentsRequest, WholeCatchmentsResult } from '@/lib/desktop/contract'
import { loadRegionalTerrain, localMetricGrid } from './terrain'
import { readWholeCatchments } from './wholeCatchments'

/** 400 tiles of 256² cells: about 26 million cells, a 90 × 90 km box at 22 m. */
export const DESKTOP_REGIONAL_MAX_TILES = 400
/** Cells routed at most: 8 million, a 62 × 62 km box at 22 m, ~300 MB of grids (the page routes 2 million). */
export const DESKTOP_WHOLE_MAX_CELLS = 8_000_000

export async function decodeTerrariumPng(bytes: ArrayBuffer): Promise<Float32Array> {
  const image = decode(new Uint8Array(bytes))
  const values = new Float32Array(image.width * image.height)
  for (let i = 0; i < values.length; i++) {
    const o = i * image.channels
    values[i] =
      image.channels === 4 && image.data[o + 3] === 0
        ? NaN
        : decodeTerrariumElevation(image.data[o], image.data[o + 1], image.data[o + 2])
  }
  return values
}

export async function measureWholeCatchments(
  request: WholeCatchmentsRequest,
  signal?: AbortSignal,
): Promise<WholeCatchmentsResult> {
  const grid = localMetricGrid(request.anchor)
  let tiles = 0
  const run = await readWholeCatchments({
    points: request.points,
    load: async (bounds, abort) => {
      const loaded = await loadRegionalTerrain(bounds, abort, decodeTerrariumPng, DESKTOP_REGIONAL_MAX_TILES)
      tiles = demTileRange(bounds, 12, 100).tileCount
      return loaded
    },
    toGrid: grid.toGrid,
    toLonLat: grid.toLonLat,
    signal,
    maxCells: DESKTOP_WHOLE_MAX_CELLS,
  })
  return { ...run, tiles }
}

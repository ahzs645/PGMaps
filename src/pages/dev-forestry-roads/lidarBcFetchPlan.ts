/**
 * Which LidarBC tiles **Download and load** fetches in PGMaps Desktop, where the app downloads them
 * itself (`src/lib/desktop/contract.ts`). One terrain read joins tiles of one acquisition only
 * (`localDemWindow.ts`), so the plan takes one: the newest 1:2,500 survey with tiles that can hold
 * elevations here, else the newest 1:20,000 sheets. Tiles the area check finds likely empty are left
 * out. On the web, the dialog lists the tiles to download instead.
 *
 * What the 1 m DEM is for: it places the road's crossings and the flow paths under the trees.
 * Catchment areas come from the regional DEM, and stream widths from crews' measurements
 * (`docs/research/lidar-water-features-2026-12-16.md`).
 *
 * Pure.
 */
import { LIDAR_BC_FETCH_MAX_TILES } from '@/lib/desktop/contract'
import type { LidarBcDemTile } from './lidarBcDem'
import type { LidarBcDemEvidence } from './lidarBcDemEvidence'

export interface LidarBcFetchPlan {
  tiles: LidarBcDemTile[]
  /** From the products' median sizes; `null` when a product has none. */
  estimatedBytes: number | null
  /** "1:2,500 · 2024 · LidarBC Program". */
  label: string
  /** Tiles listed but left out: likely empty here, another acquisition, or past the limit. */
  leftOut: number
}

export function lidarBcFetchPlan(
  tiles: readonly LidarBcDemTile[],
  evidence: ReadonlyMap<string, LidarBcDemEvidence> | null,
): LidarBcFetchPlan | null {
  const usable = tiles.filter((tile) => evidence?.get(tile.url)?.verdict !== 'likely-empty')
  const groups = new Map<string, LidarBcDemTile[]>()
  for (const tile of usable) {
    const key = `${tile.productId}|${tile.year}|${tile.project}`
    groups.set(key, [...(groups.get(key) ?? []), tile])
  }
  const best = [...groups.values()].sort(
    (a, b) =>
      Number(b[0].productId === 'dem2500') - Number(a[0].productId === 'dem2500') ||
      b[0].year - a[0].year ||
      b.length - a.length,
  )[0]
  if (!best) return null
  const chosen = best.slice(0, LIDAR_BC_FETCH_MAX_TILES)
  const sizes = chosen.map((t) => t.estimatedBytes)
  return {
    tiles: chosen,
    estimatedBytes: sizes.every((s) => s != null) ? sizes.reduce((sum, s) => sum + s!, 0) : null,
    label: `${chosen[0].grid} · ${chosen[0].year} · ${chosen[0].project}`,
    leftOut: tiles.length - chosen.length,
  }
}

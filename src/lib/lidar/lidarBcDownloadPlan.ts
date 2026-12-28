/**
 * Which LidarBC files to download for an area, for one kind of data. The index lists every tile that
 * touches the area, from every survey and on two or three grids, and some of them hold nothing there
 * (`lidarBcAreaCoverage.ts`). The plan takes the newest survey first and, within it, the finest grid
 * first (a 6.5 MB 1:2,500 DEM tile before a 600 MB 1:20,000 sheet covering the same ground), and keeps a
 * file only while it adds ground that can hold its data and that no file already chosen holds. Files
 * likely empty under the area are left out and listed.
 *
 * *Every survey* keeps every file that can hold data, older surveys over the same ground included, for
 * a reader comparing surveys (a change between flights).
 *
 * No DOM and no network.
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import { area, manyUnion, robust } from '@/lib/geo/albersOverlay'
import { productById, type LidarBcProductId } from './bcLidarIndex'
import type { AreaCoverage, TileCoverage } from './lidarBcAreaCoverage'
import { pickedBytes } from './lidarBcSelection'

export type DataKind = 'dem' | 'dsm' | 'pointcloud'

export const DATA_KINDS: readonly { id: DataKind; label: string; products: readonly LidarBcProductId[] }[] = [
  { id: 'dem', label: 'Bare-earth DEM', products: ['dem2500', 'dem20000'] },
  { id: 'dsm', label: 'Surface model', products: ['dsm2500', 'dsm10000', 'dsm20000'] },
  { id: 'pointcloud', label: 'Point cloud', products: ['pointcloud'] },
]

export type PlanMode = 'newest' | 'every'

/**
 * A file joins the plan only when it adds at least this much ground (100 cells of a 1 m DEM) and this
 * share of the area: a 600 MB sheet that only grazes the edge of a block is not worth its download.
 */
export const PLAN_MIN_GAIN_M2 = 100
export const PLAN_MIN_GAIN_SHARE = 0.001

export interface PlanFile {
  row: TileCoverage
  /** Ground that can hold data which this file adds to the files before it, m². */
  gainM2: number
  /** `gainM2` as a share of the area. */
  gainShare: number
  /** Its survey has no point clouds in the index: where it holds data cannot be checked. */
  unchecked: boolean
}

export interface DownloadPlan {
  kind: DataKind
  mode: PlanMode
  files: PlanFile[]
  /** Share of the area that the chosen files can hold data over: an upper bound for rasters. */
  coveredShare: number
  /** Part of `coveredShare` that comes from files that cannot be checked. */
  uncheckedShare: number
  /** Listed files left out because they are likely empty under the area. */
  emptySkipped: TileCoverage[]
  /** Files left out because they reach only a sliver of the area (under `PLAN_MIN_GAIN_SHARE`). */
  sliverSkipped: TileCoverage[]
  /** Files left out because newer or finer files already hold their ground. */
  overlapSkipped: TileCoverage[]
  bytes: number
  /** Files whose product has no measured size. */
  unmeasured: number
}

const difference = (a: Geometry, b: Geometry | null): Geometry | null => {
  if (!b) return a
  const g = robust((x, y) => OverlayOp.difference(x, y), a, b)
  return g.isEmpty() ? null : g
}

/** Newest survey first, then the finest grid, then the most ground. */
export function planOrder(a: TileCoverage, b: TileCoverage) {
  const cell = (row: TileCoverage) => productById(row.productId)?.cellKm2 ?? Infinity
  return (
    b.tile.properties.year - a.tile.properties.year ||
    cell(a) - cell(b) ||
    area(b.canHold) - area(a.canHold) ||
    a.tile.properties.OBJECTID - b.tile.properties.OBJECTID
  )
}

export function downloadPlan(coverage: AreaCoverage, kind: DataKind, mode: PlanMode = 'newest'): DownloadPlan {
  const products = DATA_KINDS.find((k) => k.id === kind)!.products
  const rows = coverage.tiles.filter((t) => products.includes(t.productId))
  const least = Math.max(PLAN_MIN_GAIN_M2, PLAN_MIN_GAIN_SHARE * coverage.areaM2)
  // Empty: a raster its survey's point clouds leave out. A sliver: a file that reaches too little.
  const emptySkipped = rows.filter((t) => t.verdict === 'likely-empty' || !t.canHold)
  const sliverSkipped = rows.filter((t) => !emptySkipped.includes(t) && area(t.canHold) < least)
  const candidates = rows.filter((t) => t.canHold && area(t.canHold) >= least).sort(planOrder)
  const files: PlanFile[] = []
  const overlapSkipped: TileCoverage[] = []
  let covered: Geometry | null = null
  for (const row of candidates) {
    const gain = area(difference(row.canHold!, covered))
    if (mode === 'newest' && gain < least) {
      overlapSkipped.push(row)
      continue
    }
    files.push({ row, gainM2: gain, gainShare: gain / coverage.areaM2, unchecked: row.verdict === 'unknown' })
    covered = manyUnion(covered ? [covered, row.canHold!] : [row.canHold!])
  }
  const unchecked = manyUnion(files.filter((f) => f.unchecked).map((f) => f.row.canHold!))
  const { bytes, unmeasured } = pickedBytes(
    files.map((f) => ({ id: f.row.id, productId: f.row.productId, tile: f.row.tile })),
  )
  return {
    kind,
    mode,
    files,
    coveredShare: Math.min(1, area(covered) / coverage.areaM2),
    uncheckedShare: Math.min(1, area(unchecked) / coverage.areaM2),
    emptySkipped,
    sliverSkipped,
    overlapSkipped,
    bytes,
    unmeasured,
  }
}

/**
 * One way to get a kind of data for the area: one survey's files on one grid (a 2024 1:2,500 DEM, a
 * 2019 1:20,000 sheet), or the recommended combination (`downloadPlan`, newest first).
 */
export interface DownloadOption {
  /** `best`, or `<product>|<survey key>`. */
  id: string
  /** True for the recommended combination. */
  recommended: boolean
  productIds: LidarBcProductId[]
  /** Surveys the option draws on, newest first. */
  years: number[]
  project: string
  /** "8 pts/m²", "1 metre", or several joined. */
  detail: string
  files: PlanFile[]
  /** Share of the area the option's files can hold data over (an upper bound for rasters). */
  coveredShare: number
  /** Share of the area its files are listed over. */
  listedShare: number
  uncheckedShare: number
  /** Its listed files left out as likely empty under the area. */
  emptySkipped: TileCoverage[]
  /** Its files left out because they reach only a sliver of the area. */
  sliverSkipped: TileCoverage[]
  bytes: number
  unmeasured: number
}

const detailOf = (rows: TileCoverage[]) =>
  [
    ...new Set(
      rows.map((r) =>
        r.tile.properties.density != null
          ? `${r.tile.properties.density} pts/m²`
          : String(r.tile.properties.spacing ?? '').trim() || 'Cell size not stated',
      ),
    ),
  ].join(', ')

/**
 * Every option for one kind of data under the area: the recommended combination first (when it draws
 * on more than one option, or there is more than one), then each survey's files on each grid, newest
 * first and finest grid first. An option whose files are all likely empty is kept, with nothing to
 * download, so the reader sees why it is not offered.
 */
export function downloadOptions(coverage: AreaCoverage, kind: DataKind): DownloadOption[] {
  const products = DATA_KINDS.find((k) => k.id === kind)!.products
  const rows = coverage.tiles.filter((t) => products.includes(t.productId))
  const groups = new Map<string, TileCoverage[]>()
  for (const row of rows) {
    const key = `${row.productId}|${row.survey}`
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  const single = [...groups.entries()].map(([id, list]): DownloadOption => {
    const planned = downloadPlan({ ...coverage, tiles: list }, kind, 'every')
    return {
      id,
      recommended: false,
      productIds: [list[0].productId],
      years: [list[0].tile.properties.year],
      project: String(list[0].tile.properties.oper_name ?? '').trim(),
      detail: detailOf(list),
      files: planned.files,
      coveredShare: planned.coveredShare,
      // A survey's tiles on one grid do not overlap, so their parts of the area add up.
      listedShare: Math.min(1, list.reduce((sum, r) => sum + r.inAreaM2, 0) / coverage.areaM2),
      uncheckedShare: planned.uncheckedShare,
      emptySkipped: planned.emptySkipped,
      sliverSkipped: planned.sliverSkipped,
      bytes: planned.bytes,
      unmeasured: planned.unmeasured,
    }
  })
  single.sort(
    (a, b) =>
      b.years[0] - a.years[0] ||
      (productById(a.productIds[0])?.cellKm2 ?? 0) - (productById(b.productIds[0])?.cellKm2 ?? 0),
  )
  const best = downloadPlan(coverage, kind, 'newest')
  const usedOptions = new Set(best.files.map((f) => `${f.row.productId}|${f.row.survey}`))
  if (!best.files.length) return single
  // The recommendation is one option's files: mark that option, first, rather than list it twice.
  if (usedOptions.size === 1) {
    const [only] = usedOptions
    const option = single.find((o) => o.id === only)!
    return [{ ...option, recommended: true }, ...single.filter((o) => o !== option)]
  }
  const used = best.files.map((f) => f.row)
  return [
    {
      id: 'best',
      recommended: true,
      productIds: [...new Set(used.map((r) => r.productId))],
      years: [...new Set(used.map((r) => r.tile.properties.year))].sort((a, b) => b - a),
      project: [...new Set(used.map((r) => String(r.tile.properties.oper_name ?? '').trim()))].join(', '),
      detail: detailOf(used),
      files: best.files,
      coveredShare: best.coveredShare,
      listedShare: best.coveredShare,
      uncheckedShare: best.uncheckedShare,
      emptySkipped: best.emptySkipped,
      sliverSkipped: best.sliverSkipped,
      bytes: best.bytes,
      unmeasured: best.unmeasured,
    },
    ...single,
  ]
}

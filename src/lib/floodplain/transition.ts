/**
 * Land-cover change between two classified years, as New Graph Environment's drift R package
 * summarises it (`dft_rast_transition()`, drift 0.20.x): each cell's change coded from × 1000 + to,
 * counted per code, and the summary table of from class, to class, cells, area and share of the
 * cells counted, largest first. Also the tree-cover figures stac-floodplains-bc publishes per
 * watershed group (gross loss: trees in the first year, anything else in the last; gross gain the
 * reverse; net = gain − loss), and drift's small-patch sieve (`patch_area_min`). Ported to
 * TypeScript for PGMaps from drift's R source (MIT, © 2026 New Graph Environment Ltd.;
 * `NOTICE-FLOODED.md`). DOM and network free.
 */
import { labelPatches } from './grid'

export interface LandCoverClass {
  code: number
  name: string
  color: string
}

/**
 * Esri / Impact Observatory 10 m annual land cover (io-lulc-annual-v02), drift's
 * `inst/lulc_classes/io_lulc_v02.csv`. The data are CC BY 4.0 (Esri, Impact Observatory).
 */
export const IO_LULC_CLASSES: readonly LandCoverClass[] = [
  { code: 0, name: 'No Data', color: '#000000' },
  { code: 1, name: 'Water', color: '#419bdf' },
  { code: 2, name: 'Trees', color: '#397d49' },
  { code: 4, name: 'Flooded Vegetation', color: '#7a87c6' },
  { code: 5, name: 'Crops', color: '#e49635' },
  { code: 7, name: 'Built Area', color: '#c4281b' },
  { code: 8, name: 'Bare Ground', color: '#a59b8f' },
  { code: 9, name: 'Snow/Ice', color: '#a8ebff' },
  { code: 10, name: 'Clouds', color: '#616161' },
  { code: 11, name: 'Rangeland', color: '#e3e2c3' },
]
export const TREES = 2

export const transitionCode = (from: number, to: number) => from * 1000 + to
export const transitionFrom = (code: number) => Math.floor(code / 1000)
export const transitionTo = (code: number) => code % 1000

/** Cells per transition code. */
export type TransitionCounts = Map<number, number>

export const addCount = (counts: TransitionCounts, code: number, n = 1) => counts.set(code, (counts.get(code) ?? 0) + n)

/** Adds another tally's counts into `into`. */
export function mergeCounts(into: TransitionCounts, other: TransitionCounts) {
  for (const [code, n] of other) addCount(into, code, n)
  return into
}

/**
 * Counts already-coded cells (a transition raster such as stac-floodplains-bc's
 * `transition_2017_2023`), skipping `nodata` and cells `include` turns down.
 */
export function tallyCodes(
  codes: ArrayLike<number>,
  options: { nodata?: number | null; include?: (i: number) => boolean; into?: TransitionCounts } = {},
): TransitionCounts {
  const counts = options.into ?? new Map<number, number>()
  const { nodata, include } = options
  for (let i = 0; i < codes.length; i++) {
    const v = codes[i]
    if (v === nodata || Number.isNaN(v) || (include && !include(i))) continue
    addCount(counts, v)
  }
  return counts
}

/** Codes each cell of two classified years (NaN where either has no value or equals `nodata`). */
export function transitionCodes(from: ArrayLike<number>, to: ArrayLike<number>, nodata?: number | null): Float64Array {
  const out = new Float64Array(from.length)
  for (let i = 0; i < out.length; i++) {
    const a = from[i],
      b = to[i]
    out[i] = a === nodata || b === nodata || Number.isNaN(a) || Number.isNaN(b) ? NaN : transitionCode(a, b)
  }
  return out
}

/**
 * drift's `patch_area_min`: changed cells (from ≠ to) in 8-connected patches smaller than
 * `minAreaM2` are dropped (set NaN) in place. Returns the number of cells dropped.
 */
export function sieveChanges(
  codes: Float64Array,
  width: number,
  height: number,
  cellAreaM2: number,
  minAreaM2: number,
) {
  const changed = (i: number) => {
    const v = codes[i]
    return !Number.isNaN(v) && transitionFrom(v) !== transitionTo(v)
  }
  const { labels, sizes } = labelPatches(changed, { width, height }, 8)
  let dropped = 0
  for (let i = 0; i < codes.length; i++)
    if (labels[i] && sizes[labels[i]] * cellAreaM2 < minAreaM2) {
      codes[i] = NaN
      dropped++
    }
  return dropped
}

export interface TransitionRow {
  code: number
  fromClass: string
  toClass: string
  cells: number
  /** Hectares. */
  area: number
  /** Share of all cells counted, percent, rounded to 2 places as drift prints it. */
  pct: number
}

const className = (classes: readonly LandCoverClass[], code: number) =>
  classes.find((c) => c.code === code)?.name ?? `Class ${code}`

/** drift's summary table: one row per transition, largest first. */
export function transitionSummary(
  counts: TransitionCounts,
  cellAreaM2: number,
  classes: readonly LandCoverClass[] = IO_LULC_CLASSES,
): TransitionRow[] {
  let total = 0
  for (const n of counts.values()) total += n
  const rows = [...counts]
    .sort((a, b) => a[0] - b[0])
    .map(([code, cells]) => ({
      code,
      fromClass: className(classes, transitionFrom(code)),
      toClass: className(classes, transitionTo(code)),
      cells,
      area: (cells * cellAreaM2) / 1e4,
      pct: Math.round((cells / total) * 100 * 100) / 100,
    }))
  // A stable sort keeps codes in order within a tie, as R's order() does.
  return rows.sort((a, b) => b.cells - a.cells)
}

export interface TreeChange {
  lossHa: number
  gainHa: number
  netHa: number
  /** Every cell counted, hectares. */
  totalHa: number
  /** Cells whose class changed, hectares. */
  changedHa: number
}

/**
 * stac-floodplains-bc's tree figures (`tree_transition_metrics()`): loss is trees to any other
 * class, gain any other class to trees, net their difference. Unrounded; the catalogue rounds each
 * to 0.1 ha at the end.
 */
export function treeChange(counts: TransitionCounts, cellAreaM2: number): TreeChange {
  let loss = 0,
    gain = 0,
    total = 0,
    changed = 0
  for (const [code, n] of counts) {
    const from = transitionFrom(code),
      to = transitionTo(code)
    total += n
    if (from !== to) changed += n
    if (from === TREES && to !== TREES) loss += n
    if (to === TREES && from !== TREES) gain += n
  }
  const ha = (n: number) => (n * cellAreaM2) / 1e4
  return { lossHa: ha(loss), gainHa: ha(gain), netHa: ha(gain - loss), totalHa: ha(total), changedHa: ha(changed) }
}

export interface ClassBalance {
  code: number
  name: string
  color: string
  /** Hectares in the class in the first year and the last. */
  fromHa: number
  toHa: number
  /** Hectares that left the class and that joined it. */
  lostHa: number
  gainedHa: number
}

/** Area per class in each year and what moved in and out of it, the "areas changed by class" view. */
export function classBalance(
  counts: TransitionCounts,
  cellAreaM2: number,
  classes: readonly LandCoverClass[] = IO_LULC_CLASSES,
): ClassBalance[] {
  const ha = (n: number) => (n * cellAreaM2) / 1e4
  const rows = new Map<number, ClassBalance>()
  const row = (code: number) => {
    let r = rows.get(code)
    if (!r) {
      const known = classes.find((c) => c.code === code)
      r = {
        code,
        name: known?.name ?? `Class ${code}`,
        color: known?.color ?? '#888888',
        fromHa: 0,
        toHa: 0,
        lostHa: 0,
        gainedHa: 0,
      }
      rows.set(code, r)
    }
    return r
  }
  for (const [code, n] of counts) {
    const from = transitionFrom(code),
      to = transitionTo(code)
    row(from).fromHa += ha(n)
    row(to).toHa += ha(n)
    if (from !== to) {
      row(from).lostHa += ha(n)
      row(to).gainedHa += ha(n)
    }
  }
  return [...rows.values()].sort((a, b) => a.code - b.code)
}

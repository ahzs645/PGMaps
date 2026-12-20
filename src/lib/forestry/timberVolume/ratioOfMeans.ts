/**
 * Ground plots against the inventory: the ratio of means (ROM) of a ground measurement to the
 * inventory's projection at the same plots, its 95% confidence limits and the region-of-practical-
 * equivalence (ROPE) test. A port of the closed-form estimator in bcgov/mature_inventory
 * (`shiny_app/serverscripts/react.R`, `lead_vol_dat1`–`lead_vol_dat4`; limits in `global.R`),
 * Apache-2.0, Province of British Columbia; see `NOTICE-MATURE-INVENTORY.md` beside this file.
 *
 * For n plots with ground values y and inventory values x:
 *   ROM = ȳ / x̄,  var(ROM) = Σ (yᵢ − ROM·xᵢ)² / (n (n − 1) x̄²),
 *   limits = ROM ± t(0.975, n − 1) · √var(ROM),
 * the classical ratio estimator's variance for a simple random sample without finite-population
 * correction (Cochran 1977, Sampling Techniques, ch. 6). As in the source, n counts plots with a ground value, ȳ is their
 * mean, x̄ is the mean of every inventory value present, and the sum of squares skips a plot missing
 * either. The source reports limits only where n ≥ 8 (`stat.R`); `MIN_REPORTED_N` keeps that.
 *
 * ROPE (as `react.R`'s `sigrope_*`): a practical difference (`Y`) when the limits lie wholly outside
 * [lower, upper], none (`N`) when wholly inside, inconclusive (`I`) otherwise. The code's limits are
 * 0.9 and 1.1 (`global.R`); its own help text says 0.95 to 1.05. `DEFAULT_ROPE` follows the code.
 *
 * Not ported: Fraser TSA's stratified, bootstrap-weighted estimate (`svyratio` with 1,000 replicates),
 * which the source uses for that TSA's PHASE2 plots alone.
 *
 * DOM- and network-free.
 */
import { studentTQuantile } from './studentT'

export interface PlotPair {
  /** The ground measurement (e.g. NVAF-adjusted net merchantable m³/ha); null if not measured. */
  ground: number | null
  /** The inventory's value projected to the measurement year; null if none. */
  inventory: number | null
}

export interface Rope {
  lower: number
  upper: number
}

/** `global.R`'s `lwr_limit` and `upr_limit`. */
export const DEFAULT_ROPE: Rope = { lower: 0.9, upper: 1.1 }

/** `stat.R` prints limits and the ROPE test only from this many plots. */
export const MIN_REPORTED_N = 8

export type RopeVerdict = 'Y' | 'N' | 'I'

export interface RatioOfMeans {
  /** Plots with a ground value. */
  n: number
  groundMean: number
  inventoryMean: number
  rom: number
  /** Null below two plots. */
  variance: number | null
  ci95: [number, number] | null
  /** `sigrom`: 'Y' when the limits exclude 1. */
  differsFromOne: 'Y' | 'N' | null
  rope: RopeVerdict | null
  /** Whether the source would print the limits (n ≥ `MIN_REPORTED_N`). */
  reported: boolean
  /** The sampling design the interval assumes. */
  design: string
}

const DESIGN =
  'Plots read as a simple random sample of the unit; no finite-population correction (classical ratio estimator).'

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

export function ropeVerdict([lo, hi]: [number, number], rope: Rope = DEFAULT_ROPE): RopeVerdict {
  if (lo > rope.upper || hi < rope.lower) return 'Y'
  if (lo > rope.lower && hi < rope.upper) return 'N'
  return 'I'
}

/** The ratio of means of ground to inventory over `pairs`; null with no ground value or a zero inventory mean. */
export function ratioOfMeans(pairs: readonly PlotPair[], rope: Rope = DEFAULT_ROPE): RatioOfMeans | null {
  const ys = pairs.flatMap((p) => (p.ground === null || !Number.isFinite(p.ground) ? [] : [p.ground]))
  const xs = pairs.flatMap((p) => (p.inventory === null || !Number.isFinite(p.inventory) ? [] : [p.inventory]))
  const n = ys.length
  if (!n || !xs.length) return null
  const inventoryMean = mean(xs)
  if (inventoryMean === 0) return null
  const groundMean = mean(ys)
  const rom = groundMean / inventoryMean
  let ss = 0
  for (const p of pairs)
    if (p.ground !== null && p.inventory !== null && Number.isFinite(p.ground) && Number.isFinite(p.inventory))
      ss += (p.ground - rom * p.inventory) ** 2
  const variance = n >= 2 ? ss / (n * (n - 1) * inventoryMean ** 2) : null
  const half = variance === null ? null : studentTQuantile(0.975, n - 1) * Math.sqrt(variance)
  const ci95: [number, number] | null = half === null ? null : [rom - half, rom + half]
  return {
    n,
    groundMean,
    inventoryMean,
    rom,
    variance,
    ci95,
    differsFromOne: ci95 ? (ci95[0] < 1 && ci95[1] > 1 ? 'N' : 'Y') : null,
    rope: ci95 ? ropeVerdict(ci95, rope) : null,
    reported: n >= MIN_REPORTED_N,
    design: DESIGN,
  }
}

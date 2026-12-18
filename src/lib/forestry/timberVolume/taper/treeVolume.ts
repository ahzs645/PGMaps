/**
 * Tree volume from BC's Kozak (2002) BEC taper equations, ported from FAIBBase's `treeVolCalculator`
 * and `DIB_ICalculator` (Province of British Columbia, Apache License 2.0;
 * https://github.com/bcgov/FAIBBase). Inside-bark diameter is taken every 10 cm from the stump up and
 * the slices summed by Smalian's formula, exactly as FAIBBase does, including its fuzzy comparisons
 * and its rules at the tip, so the results match it to rounding (`treeVolume.test.ts`). Coefficients:
 * `kbec.json`, extracted from FAIBBase's source by `scripts/timber-volume-validation/extract_kbec.py`.
 * DOM and network free.
 */
import kbec from './kbec.json'

/** FAIBBase's species groups (SP0) and BEC zones with a taper equation. */
export const TAPER_SPECIES = kbec.species as readonly string[]
export const TAPER_BEC_ZONES = kbec.bec as readonly string[]
export const TAPER_SOURCE = `${kbec.source}; ${kbec.licence}`

const COEFFICIENTS = kbec.coefficients as Record<string, Record<string, number[]>>
/** fpCompare's tolerance, which FAIBBase's `%>=%`, `%<<%` and the rest use. */
const TOL = Math.sqrt(Number.EPSILON)
const VCONS = Math.PI * (1 / (2 * 100) ** 2)

/**
 * A BC species code (`PLI`, `SX`, `FDI`, `CW`, `ACT`…) as FAIBBase's species group, or null where no
 * equation covers it. Leading letters decide, as the inventory's SP0 groups do.
 */
export function taperSpecies(code: string): string | null {
  const c = code.trim().toUpperCase()
  if (!c) return null
  if (TAPER_SPECIES.includes(c)) return c
  const two = c.slice(0, 2)
  if (['PA', 'PW', 'PY', 'PL', 'MB', 'AC', 'AT'].includes(two)) return two
  if (two === 'PJ' || two === 'PF') return 'PL'
  if (two === 'YC') return 'Y'
  if (two === 'DR') return 'D'
  if (two === 'CW') return 'C'
  if (two === 'EP' || two === 'EA' || two === 'EW') return 'E'
  const one = c[0]
  return ['B', 'C', 'D', 'E', 'F', 'H', 'L', 'S', 'Y'].includes(one) ? one : null
}

/** Inside-bark diameter (cm) at `heightI` metres, FAIBBase's KBEC `DIB_ICalculator`. */
export function insideBarkDiameter(coef: readonly number[], dbh: number, height: number, heightI: number) {
  if (Math.abs(heightI - height) - 0.1 < -TOL) return 0
  if (heightI - (height + 0.1) > TOL) return null
  const [b1, b2, b3, b4, b5, b6, b7, b8, b9, err] = coef
  const f1 = b1 * dbh ** b2
  const f2 = height ** b3
  const zi = heightI / height
  const dh = dbh / height
  const p = 1.3 / height
  const qi = 1 - zi ** (1 / 3)
  const xi = qi / (1 - p ** (1 / 3))
  const ex = b4 * zi ** 4 + b5 / Math.exp(dh) + b6 * xi ** 0.1 + b7 / dbh + b8 * height ** qi + b9 * xi
  return err * f1 * f2 * xi ** ex
}

export interface TreeVolumeInput {
  /** FAIBBase species group or any BC species code (`taperSpecies`). */
  species: string
  /** BEC zone code, e.g. `SBS`. */
  bec: string
  dbhCm: number
  heightM: number
  stumpM?: number
  /** Merchantable top, inside bark (cm). */
  topDibCm?: number
  /** A tree whose merchantable length is shorter than this log carries no merchantable volume. */
  minLogM?: number
}

export interface TreeVolume {
  /** Whole stem, stump included (m³). */
  wholeStemM3: number
  /** Stump to the merchantable top (m³), 0 when the merchantable length is under one log. */
  merchantableM3: number
  aboveTopM3: number
  stumpM3: number
  /** Height of the merchantable top (m), null when the stem never reaches the top diameter. */
  topHeightM: number | null
}

/** Why a tree has no volume: FAIBBase's checks plus a missing equation. Null when it has one. */
export function treeVolumeProblem(t: Pick<TreeVolumeInput, 'species' | 'bec' | 'dbhCm' | 'heightM'>) {
  if (!Number.isFinite(t.heightM) || t.heightM > 90 || t.heightM <= 1.4) return 'height missing or outside 1.4–90 m'
  if (!Number.isFinite(t.dbhCm) || t.dbhCm > 1000 || t.dbhCm <= 1) return 'DBH missing or outside 1–1000 cm'
  const sp = taperSpecies(t.species)
  if (!sp) return `no taper equation for species ${t.species || '(blank)'}`
  if (!COEFFICIENTS[sp]?.[t.bec.toUpperCase()]) return `no taper equation for BEC zone ${t.bec || '(blank)'}`
  return null
}

/** One tree's volumes, FAIBBase's `treeVolCalculator` without broken tops or log lengths. */
export function treeVolume(
  { species, bec, dbhCm: dbh, heightM: height, stumpM = 0.3, topDibCm = 10, minLogM = 3 }: TreeVolumeInput,
  onSlice?: (heightM: number, endCm: number, volumeM3: number) => void,
): TreeVolume | null {
  if (treeVolumeProblem({ species, bec, dbhCm: dbh, heightM: height })) return null
  const coef = COEFFICIENTS[taperSpecies(species)!][bec.toUpperCase()]
  const dib = (h: number) => insideBarkDiameter(coef, dbh, height, h) as number
  const dibBh = dib(1.3)
  let hi = stumpM
  let d = Math.max(dib(hi), dibBh)
  const stump = VCONS * hi * d * d
  let wsv = stump,
    below = 0,
    above = 0,
    topHeight: number | null = null,
    last = d
  // FAIBBase steps 10 cm at a time until the slice reaches the tip (`HT_I %>=% HT`).
  for (;;) {
    hi += 0.1
    d = dib(hi)
    if (hi < 1.3 && dibBh > d) d = dibBh
    const v = (VCONS * 0.1 * (last * last + d * d)) / 2
    onSlice?.(hi, d, v)
    wsv += v
    last = d
    if (d + TOL > topDibCm) {
      below += v
      topHeight = hi
    } else if (topDibCm - d > TOL) above += v
    if (hi + TOL > height) break
  }
  if (topHeight === null || stumpM + minLogM - topHeight > TOL) below = 0
  return { wholeStemM3: wsv, merchantableM3: below, aboveTopM3: above, stumpM3: stump, topHeightM: topHeight }
}

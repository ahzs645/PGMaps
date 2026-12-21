import { treeVolume, type TreeVolumeInput } from './treeVolume'

export interface Product {
  sort: string
  lengthM: number
  trimM: number
  minEndCm: number
  cadPerM3: number
}
/** Illustrative CAD, not an appraisal schedule. */
export const exampleSorts: readonly Product[] = [
  { sort: 'Long', lengthM: 16.4, trimM: 0.1, minEndCm: 18, cadPerM3: 135 },
  { sort: 'Saw', lengthM: 8.2, trimM: 0.1, minEndCm: 14, cadPerM3: 100 },
  { sort: 'Pulp', lengthM: 3, trimM: 0.1, minEndCm: 10, cadPerM3: 45 },
]
type Stem = Pick<TreeVolumeInput, 'dbhCm' | 'heightM' | 'species' | 'bec'>
const steps = (v: number) => Math.round(10 * v)
const onGrid = (v: number) => Number.isFinite(v) && Math.abs(steps(v) - 10 * v) < 1e-8
/** Optimal contiguous cuts from a 30 cm stump. Each paid log needs its own unpriced trim. */
export function buck(tree: Stem, sorts: readonly Product[] = exampleSorts) {
  const ids = new Set<string>()
  for (const p of sorts) {
    if (
      !p.sort.trim() ||
      ids.has(p.sort) ||
      !onGrid(p.lengthM) ||
      p.lengthM < 3 ||
      !onGrid(p.trimM) ||
      p.trimM < 0 ||
      !Number.isFinite(p.minEndCm) ||
      p.minEndCm < 10 ||
      !Number.isFinite(p.cadPerM3) ||
      p.cadPerM3 < 0
    )
      throw new Error(
        'Provide unique product names, lengths ≥3 m, nonnegative trim on a 0.1 m grid, tops ≥10 cm and nonnegative prices',
      )
    ids.add(p.sort)
  }
  const volume = [0],
    end = [0]
  let stopped = false
  const totals = treeVolume({ ...tree, stumpM: 0.3, minLogM: 3, topDibCm: 10 }, (_, d, v) => {
    if (d + Math.sqrt(Number.EPSILON) <= 10) stopped = true
    if (!stopped) {
      volume.push(volume[volume.length - 1] + v)
      end.push(d)
    }
  })
  if (!totals || !Number.isFinite(totals.wholeStemM3)) return null
  const n = totals.merchantableM3 > 0 ? volume.length - 1 : 0
  const value = new Float64Array(n + 1)
  const choice: (Product | undefined)[] = []
  for (let i = n - 1; i >= 0; i--) {
    for (const p of sorts) {
      const j = i + steps(p.lengthM),
        k = j + steps(p.trimM)
      if (k > n || end[j] < p.minEndCm) continue
      const candidate = (volume[j] - volume[i]) * p.cadPerM3 + value[k]
      if (candidate > value[i]) {
        choice[i] = p
        value[i] = candidate
      }
    }
  }
  const logs = []
  let trim = 0,
    paid = 0
  for (let i = 0; choice[i]; ) {
    const p = choice[i]!,
      j = i + steps(p.lengthM),
      k = j + steps(p.trimM)
    const m3 = volume[j] - volume[i],
      trimM3 = volume[k] - volume[j]
    logs.push({
      sort: p.sort,
      fromM: (3 + i) / 10,
      lengthM: p.lengthM,
      smallEndCm: end[j],
      trimM3,
      m3,
      cad: m3 * p.cadPerM3,
    })
    trim += trimM3
    paid += m3
    i = k
  }
  return {
    ...totals,
    paid,
    trim,
    residual: Math.max(0, totals.merchantableM3 - paid - trim),
    nonMerchantable: totals.wholeStemM3 - totals.merchantableM3,
    cad: value[0],
    logs,
  }
}

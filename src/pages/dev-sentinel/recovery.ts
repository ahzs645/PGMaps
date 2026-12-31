import type { AreaGrid, AreaSample } from './areaImagery'

export type Recovery = {
  count: number
  /** Fraction of polygon cell centres usable on all three dates. */
  coverage: number
  nbr: [number, number, number]
  ndvi: [number, number, number]
  /** Percent of the NBR drop regained. Can be negative or exceed 100. */
  regained: number | null
}

/** Compare the same ground on every date, including when cloud masks move. */
export function recovery(grid: AreaGrid, before: AreaSample, after: AreaSample, latest: AreaSample): Recovery | null {
  const { mask, total } = grid
  const samples = [before, after, latest]
  if (
    !(before.date < after.date && after.date < latest.date) ||
    !(before.year < after.year && after.year < latest.year) ||
    total < 10 ||
    samples.some((s) => s.total !== total || s.nbr.length !== mask.length || s.ndvi.length !== mask.length)
  )
    return null

  const cells: number[] = []
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && samples.every((s) => Number.isFinite(s.nbr[i]) && Number.isFinite(s.ndvi[i]))) cells.push(i)
  }
  const count = cells.length
  const coverage = count / total
  if (count < 10 || coverage < 0.6) return null

  function median(values: Float32Array) {
    const sorted = cells.map((i) => values[i]).sort((a, b) => a - b)
    const mid = Math.floor(count / 2)
    return count % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  }
  const nbr: Recovery['nbr'] = [median(before.nbr), median(after.nbr), median(latest.nbr)]
  const ndvi: Recovery['ndvi'] = [median(before.ndvi), median(after.ndvi), median(latest.ndvi)]
  const drop = nbr[0] - nbr[1]
  // Each Float32 ratio in [-1, 1] can round by up to 2⁻²⁵ at the 0.10 boundary.
  const regained = drop >= 0.1 - 2 ** -24 ? (100 * (nbr[2] - nbr[1])) / drop : null
  return { count, coverage, nbr, ndvi, regained }
}

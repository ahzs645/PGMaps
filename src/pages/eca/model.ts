import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js'
import { area, intersection, union, robust, toAlbers, toLngLat, type Shape } from '@/lib/geo/albersOverlay'

export interface Cohort {
  year: number
  kind: string
  ha: number
  geometry: Shape
}
export interface Basin {
  name: string
  ha: number
  geometry: Shape
  rows: Cohort[]
  ref?: string
  source?: string
}
export interface Transfer {
  name: string
  geometry: Shape
  kind: 'block' | 'basin'
}
export { orders, reference, orderLink } from '@/lib/legal/watershedOrders'
export const ha = (geometry: Shape) => area(toAlbers(geometry)) / 10000
export function overlap(a: Shape, b: Shape) {
  return area(intersection(toAlbers(a), toAlbers(b))) / 10000
}

// Remove later events from earlier ones. A harvest takes precedence over a fire in the same year.
export function cohorts(events: Omit<Cohort, 'ha'>[]): Cohort[] {
  const buckets = new Map<string, typeof events>()
  for (const e of events) {
    if (e.year > 2026 || e.year < 1926) continue
    const key = e.year + '-' + e.kind
    const bucket = buckets.get(key) ?? []
    bucket.push(e)
    buckets.set(key, bucket)
  }
  const rows: Cohort[] = []
  let covered: ReturnType<typeof union> = null
  for (const key of [...buckets.keys()].sort().reverse()) {
    const group = buckets.get(key)!
    const all = union(group.map((e) => toAlbers(e.geometry)))
    if (!all) continue
    const unique = covered ? robust((a, b) => OverlayOp.difference(a, b), all, covered) : all
    if (area(unique) > 0)
      rows.push({ kind: group[0].kind, year: group[0].year, ha: area(unique) / 10000, geometry: toLngLat(unique) })
    covered = covered ? union([covered, all]) : all
  }
  return rows
}

export function footprint(b: Basin, block?: Shape) {
  if (!block) return
  const clipped = intersection(toAlbers(b.geometry), toAlbers(block))
  if (!clipped) return { ha: 0, shares: [] }
  const size = area(clipped) / 10000
  let left = size
  const shares = b.rows.map((row) => {
    const value = Math.min(row.ha, left, area(intersection(clipped, toAlbers(row.geometry))) / 10000)
    left -= value
    return value
  })
  return { ha: size, shares }
}
export function estimate(
  b: Basin,
  years: number,
  fire: number,
  proposal: number,
  offset: number,
  mapped?: ReturnType<typeof footprint>,
) {
  const weight = (age: number) => Math.max(0, 1 - age / years)
  let harvest = 0,
    burn = 0,
    replaced = 0
  b.rows.forEach((r, i) => {
    const factor = weight(2026 + offset - r.year) * (r.kind === 'fire' ? fire / 100 : 1)
    if (r.kind === 'fire') burn += r.ha * factor
    else harvest += r.ha * factor
    replaced += (mapped?.shares[i] ?? 0) * factor
  })
  const base = harvest + burn
  const after = base - replaced + proposal * weight(offset)
  return { harvest, burn, base, after, percent: (100 * after) / b.ha, before: (100 * base) / b.ha }
}
export function exceeds(pct: number, target: number, strict: boolean) {
  return strict ? pct >= target : pct > target
}

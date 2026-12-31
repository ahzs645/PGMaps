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
  year?: number
  schedule?: string
  /** The other cuts in the same plan and schedule. */
  others?: PlannedCut[]
  /** Every schedule of the plan with all its cuts, when it has more than one. */
  schedules?: { id: string; name: string; cuts: PlannedCut[] }[]
  scheduleId?: string
}
export interface PlannedCut {
  name: string
  year: number
  geometry: Shape
}
/** A planned cut as it lies in a basin: its hectares there, and the older disturbance it replaces. */
export interface Planned extends PlannedCut {
  ha: number
  shares: number[]
}
export const HISTORY_YEAR = 2026
export { orders, reference, orderLink } from '@/lib/legal/watershedOrders'
export const ha = (geometry: Shape) => area(toAlbers(geometry)) / 10000
export function overlap(a: Shape, b: Shape) {
  return area(intersection(toAlbers(a), toAlbers(b))) / 10000
}

/** Whole basins and nested units may both matter. Keep the snapshot order, whole basin first. */
export function matchingSnapshots(basins: Basin[], block: Shape) {
  const proposed = toAlbers(block)
  return basins.filter((b) => intersection(proposed, toAlbers(b.geometry)) !== null)
}

// Remove later events from earlier ones. A harvest takes precedence over a fire in the same year.
export function cohorts(events: Omit<Cohort, 'ha'>[]): Cohort[] {
  const buckets = new Map<string, typeof events>()
  for (const e of events) {
    if (e.year > HISTORY_YEAR || e.year < 1926) continue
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
/** The other planned cuts that fall in the basin. */
export const plannedIn = (b: Basin, cuts: readonly PlannedCut[] = []): Planned[] =>
  cuts.map((cut) => ({ ...cut, ...footprint(b, cut.geometry)! })).filter((cut) => cut.ha > 0)

const weight = (age: number, years: number) => Math.max(0, 1 - age / years)
/** The share, from 0 to 1, of a past disturbance that still counts as clearcut in a given year. */
export const remaining = (row: Pick<Cohort, 'year' | 'kind'>, at: number, years: number, fire: number) =>
  weight(at - row.year, years) * (row.kind === 'fire' ? fire / 100 : 1)

export function estimate(
  b: Basin,
  years: number,
  fire: number,
  proposal: number,
  offset: number,
  mapped?: ReturnType<typeof footprint>,
  harvestYear = HISTORY_YEAR,
  planned: readonly Planned[] = [],
) {
  const at = harvestYear + offset
  let harvest = 0,
    burn = 0,
    replaced = 0
  b.rows.forEach((r, i) => {
    // Historical events age until the scheduled cut. The proposed cut starts at full effect that year.
    const factor = remaining(r, at, years, fire)
    if (r.kind === 'fire') burn += r.ha * factor
    else harvest += r.ha * factor
    replaced += (mapped?.shares[i] ?? 0) * factor
  })
  // Another planned cut counts from its own year, and replaces what was left on its ground.
  const others = planned.reduce((sum, cut) => {
    if (cut.year > at) return sum
    const older = b.rows.reduce((left, r, i) => left + (cut.shares[i] ?? 0) * remaining(r, at, years, fire), 0)
    return sum + cut.ha * weight(at - cut.year, years) - older
  }, 0)
  const base = harvest + burn + others
  const after = base - replaced + proposal * weight(offset, years)
  return { harvest, burn, others, base, after, percent: (100 * after) / b.ha, before: (100 * base) / b.ha }
}
export function projectClearing(
  basin: Basin,
  settings: { years: number; fire: number; proposal: number },
  mapped: ReturnType<typeof footprint>,
  scheduledYear?: number,
  planned: readonly Planned[] = [],
) {
  const year = Math.max(HISTORY_YEAR, scheduledYear ?? HISTORY_YEAR)
  const proposal = mapped?.ha ?? settings.proposal
  const rows = [0, 5, 10, 20, 30, 40, 60, 100].map((offset) => ({
    year: year + offset,
    ...estimate(basin, settings.years, settings.fire, proposal, offset, mapped, year, planned),
  }))
  const now = rows[0]
  const valid = proposal <= basin.ha && now.after <= basin.ha + 1e-6 && (!mapped || proposal > 0)
  return { year, proposal, mapped, rows, now, valid }
}

export function exceeds(pct: number, target: number, strict: boolean) {
  return strict ? pct >= target : pct > target
}

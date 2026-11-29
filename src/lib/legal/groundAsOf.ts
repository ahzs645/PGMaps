/**
 * A ground catalogue layer read as the ground stood on an earlier date (the layer's `asOf`,
 * `groundInstruments.ts`). The block planner reads *On this ground* for a review's date when that
 * date is before the day of the read, so a block reviewed at its permit date is not read against
 * today's map without saying so.
 *
 * Each record is held, later, ended or undated on the date: later when its first day is after it,
 * ended when its last day is before it (or it carries an ended status dated before it), undated when
 * the layer dates records but this one's dates do not settle it. Held and undated records stay on
 * the block (an undated one counted), later ones are left off and listed by id (on a layer that keeps
 * only today's records, a record made or amended since may have had an earlier form that is not
 * held), and ended ones are left off and counted. A layer with no `asOf` is read as today's map, and
 * the read says so. Nothing here reads the network or the DOM.
 */
import type { Condition, GroundInstrument, GroundLayer, LayerAsOf } from './groundInstruments'

export type AsOfState = 'held' | 'later' | 'ended' | 'undated'

/** How a layer's records relate to a date: read as it stood, only today's records by their dates, or today's map. */
export type LayerDating = 'as-it-stood' | 'today-dated' | 'today'

export const LAYER_DATING_LABELS: Record<LayerDating, string> = {
  'as-it-stood': 'Read as it stood',
  'today-dated': "Today's records, by their dates",
  today: "Today's map, not dated",
}

export const layerDating = (layer: Pick<GroundLayer, 'asOf'>): LayerDating =>
  !layer.asOf ? 'today' : layer.asOf.keeps === 'ended' ? 'as-it-stood' : 'today-dated'

/** A DataBC date ("2019-11-21Z", "2019-11-21T00:00:00Z") as YYYY-MM-DD; `null` when it is not one. */
export function dayOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim())
  return m ? m[1] : null
}

const dayBefore = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

const text = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null)

/** Whether a record was on the ground on `date`, by the layer's dates. */
export function asOfState(asOf: LayerAsOf, properties: Record<string, unknown>, date: string): AsOfState {
  let undated = false
  if (asOf.starts) {
    const start = dayOf(properties[asOf.starts])
    if (!start) undated = true
    else if (start > date) return 'later'
  }
  const lastDays: string[] = []
  for (const end of asOf.ends ?? []) {
    const day = dayOf(properties[end.field])
    if (day) lastDays.push(end.through ? day : dayBefore(day))
  }
  if (asOf.ended) {
    const status = text(properties[asOf.ended.field])
    if (status !== null && asOf.ended.in.includes(status)) {
      const on = asOf.ended.on ? dayOf(properties[asOf.ended.on]) : null
      if (on) lastDays.push(dayBefore(on))
      else undated = true
    }
  }
  if (lastDays.some((d) => d < date)) return 'ended'
  return undated ? 'undated' : 'held'
}

const sameCondition = (a: Condition, b: Condition) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The instruments as a dated read asks for them: a condition that holds only today's records
 * (`asOf.status`) is widened, dropped, or leaves its instrument out of the read.
 */
export function datedInstruments(layer: GroundLayer, instruments: readonly GroundInstrument[]): GroundInstrument[] {
  const swaps = layer.asOf?.status ?? []
  if (!swaps.length) return [...instruments]
  return instruments.flatMap((x) => {
    let dropped = false
    const where = x.where.flatMap((c) => {
      const swap = swaps.find((s) => sameCondition(s.current, c))
      if (!swap) return [c]
      if (swap.dated === false) dropped = true
      return swap.dated ? [swap.dated] : []
    })
    return dropped ? [] : [{ ...x, where }]
  })
}

/** What a dated read of one layer left off the block and kept undated. */
export interface LayerAsOfTally {
  /** Records whose first day is after the date, by id: left off the block. */
  later: string[]
  /** Records ended before the date: left off. */
  ended: number
  /** Amendments a later one replaced on or before the date (`asOf.latest`): left off. */
  superseded: number
  /** Amendments made after the date to a plan held on it (`asOf.latest`): left off, counted. */
  amendedSince: number
  /** Records kept whose dates do not settle whether they held on the date. */
  undated: number
}

/**
 * The records of one layer on `date`: held and undated ones kept, in their order, with the tally of
 * the rest. `id` names a record as the read prints it. A layer without `asOf` keeps every record.
 */
export function rowsAsOf<R extends { properties: Record<string, unknown> }>(
  layer: GroundLayer,
  rows: readonly R[],
  date: string,
  id: (row: R) => string,
): { rows: R[]; tally: LayerAsOfTally } {
  const tally: LayerAsOfTally = { later: [], ended: 0, superseded: 0, amendedSince: 0, undated: 0 }
  const asOf = layer.asOf
  if (!asOf) return { rows: [...rows], tally }
  const kept: { row: R; state: AsOfState }[] = []
  const laterRows: R[] = []
  for (const row of rows) {
    const state = asOfState(asOf, row.properties, date)
    if (state === 'later') laterRows.push(row)
    else if (state === 'ended') tally.ended++
    else kept.push({ row, state })
  }
  let held = kept
  if (asOf.latest) {
    const { by, date: field, of } = asOf.latest
    const group = (r: R) => JSON.stringify(by.map((f) => r.properties[f] ?? null))
    const dayIn = (r: R) => dayOf(r.properties[field]) ?? ''
    const newest = new Map<string, R>()
    for (const { row } of kept) {
      const g = group(row)
      const best = newest.get(g)
      if (!best || dayIn(row) > dayIn(best)) newest.set(g, row)
    }
    held = kept.filter(({ row }) => {
      const latest = newest.get(group(row))!
      // A group none of whose records is dated keeps them all, each counted as undated.
      const same = of ? row.properties[of] === latest.properties[of] : dayIn(row) === dayIn(latest)
      if (!dayIn(latest) || same) return true
      tally.superseded++
      return false
    })
    // A later amendment of a plan held on the date is the plan amended since, not a plan made since.
    const heldGroups = new Set(held.map(({ row }) => group(row)))
    tally.amendedSince = laterRows.filter((r) => heldGroups.has(group(r))).length
    tally.later = laterRows.filter((r) => !heldGroups.has(group(r))).map(id)
  }
  if (!asOf.latest) tally.later = laterRows.map(id)
  tally.later = [...new Set(tally.later)]
  tally.undated = held.filter((k) => k.state === 'undated').length
  return { rows: held.map((k) => k.row), tally }
}

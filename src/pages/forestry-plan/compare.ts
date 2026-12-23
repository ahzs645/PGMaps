/**
 * The plan's schedules set beside each other, and one schedule as a timeline. Both are worked out
 * from the plan, what was read for its blocks and the checks kept for them, and never stored.
 *
 * DOM- and network-free.
 */
import type { Plan } from '../block-planning/plan'
import { shapeSignature } from '../block-planning/records'
import { overall, type Given } from './answers'
import { basinCuts } from './auto/notes'
import {
  basinLimit,
  ecaPercent,
  factsFor,
  grownFrom,
  isYoung,
  leaveUntil,
  overLimit,
  sameBasin,
  type BasinFacts,
  type BlockFacts,
  type Neighbour,
} from './auto/facts'
import { volumeOf, yearsOf } from './sales/saleFacts'
import { selection, type Note } from './selection'

/** A basin at its most cleared, from the first cut planned in any schedule. */
export interface Peak {
  basin: string
  year: number
  percent: number
  /** The order's limit, where one names this basin and can be held against the whole of it. */
  limit?: number
  over: boolean
  /** The most this schedule's cutting adds to the basin in any year, in percentage points. */
  added: number
}
export interface ScheduleSummary {
  id: string
  name: string
  cut: number
  years: string
  hectares: number
  /** The sum over blocks with a volume. `unmeasured` counts the others. */
  volume: number
  unmeasured: number
  peak?: Peak
  /** The most cleared watershed of all, when it is not the one in `peak`. */
  highest?: Peak
  /** Blocks cut whose watersheds were not read, so the peak may leave a basin out. */
  unread: number
  /** Blocks cut whose public records were not read, so what they fall short on may be missing. */
  unchecked: number
  short: number
  settle: number
}

const COMPARED_YEARS = 50

/** Each basin the blocks lie in, once, as any of them measured it. */
function basinsOf(
  plan: Plan,
  scheduleIds: readonly string[],
  blockIds: readonly string[],
  facts: readonly BlockFacts[],
) {
  const basins: BasinFacts[] = []
  for (const scheduleId of scheduleIds)
    for (const id of blockIds) {
      const own = factsFor(facts, id, shapeSignature(selection(plan, id, scheduleId)!.shape.geometry))
      for (const basin of own?.basins ?? []) if (!basins.some((b) => sameBasin(b, basin))) basins.push(basin)
    }
  return basins
}

/**
 * Every schedule on the same terms: one watershed and the same years for each, or the figures could
 * not be compared. A schedule that cuts nothing still shows what fires and past cuts leave there.
 */
export function compareSchedules({
  plan,
  rows,
  facts,
  blockIds,
  answers,
  recovery,
}: {
  plan: Plan
  rows: Note[]
  facts: readonly BlockFacts[]
  /** The blocks compared. Others still count towards each watershed. */
  blockIds: readonly string[]
  answers: (scheduleId: string) => ReadonlyMap<string, Given[]>
  recovery: number
}): ScheduleSummary[] {
  const basins = basinsOf(
    plan,
    plan.schedules.map((s) => s.id),
    blockIds,
    facts,
  )
  const firstCuts = plan.schedules.flatMap((s) =>
    blockIds.flatMap((id) => selection(plan, id, s.id)!.active?.year ?? []),
  )
  const from = firstCuts.length ? Math.min(...firstCuts) : plan.area.startYear
  const years = Array.from({ length: COMPARED_YEARS + 1 }, (_, i) => from + i)
  const peaks = basins.map((basin) => {
    const order = basinLimit(basin)
    const limit = order?.comparable ? order : undefined
    return new Map(
      plan.schedules.map((schedule): [string, Peak] => {
        const cuts = basinCuts(plan, schedule.id, facts, basin)
        let top = { year: from, percent: -1 }
        let added = 0
        for (const year of years) {
          const percent = ecaPercent(basin, year, cuts, recovery)
          added = Math.max(added, percent - ecaPercent(basin, year, [], recovery))
          if (percent > top.percent + 1e-9) top = { year, percent }
        }
        const over = Boolean(limit && overLimit(limit, top.percent))
        return [schedule.id, { basin: basin.name, ...top, added, limit: limit?.limit, over }]
      }),
    )
  })
  // The basin nearest its limit under any schedule. Where none has one, the basin the cutting changes most.
  const most = (all: Map<string, Peak>, of: (p: Peak) => number) => Math.max(...[...all.values()].map(of))
  const share = (all: Map<string, Peak>) => most(all, (p) => (p.limit ? p.percent / p.limit : -1))
  const [shown] = [...peaks].sort((a, b) => share(b) - share(a) || most(b, (p) => p.added) - most(a, (p) => p.added))
  const highestIn = (id: string) => {
    const [top] = peaks.flatMap((p) => p.get(id) ?? []).sort((a, b) => b.percent - a.percent)
    return top && top.percent > (shown?.get(id)?.percent ?? 0) + 0.05 ? top : undefined
  }
  return plan.schedules.map((schedule) => {
    const cut = blockIds.flatMap((id) => {
      const { active } = selection(plan, id, schedule.id)!
      return active ? [{ id, ...active, volume: volumeOf(plan, rows, id, schedule.id) }] : []
    })
    const given = answers(schedule.id)
    const checked = (b: (typeof cut)[number]) => Boolean(factsFor(facts, b.id, shapeSignature(b.geometry)))
    const verdicts = cut.map((b) => ({ is: overall(given.get(b.id) ?? []).verdict, checked: checked(b) }))
    return {
      id: schedule.id,
      name: schedule.name,
      cut: cut.length,
      years: yearsOf(cut.map((b) => b.year)),
      hectares: cut.reduce((sum, b) => sum + b.hectares, 0),
      volume: cut.reduce((sum, b) => sum + (b.volume ?? 0), 0),
      unmeasured: cut.filter((b) => b.volume === undefined).length,
      peak: shown?.get(schedule.id),
      highest: highestIn(schedule.id),
      unread: cut.filter((b) => !factsFor(facts, b.id, shapeSignature(b.geometry))?.basins).length,
      unchecked: verdicts.filter((v) => !v.checked).length,
      short: verdicts.filter((v) => v.is === 'short').length,
      settle: verdicts.filter((v) => v.is === 'settle' && v.checked).length,
    }
  })
}

export interface Span {
  from: number
  to: number
}
/** Overlapping or touching spans as one. */
export function joinSpans(spans: readonly Span[]): Span[] {
  const joined: Span[] = []
  for (const { from, to } of [...spans].sort((a, b) => a.from - b.from)) {
    const last = joined.at(-1)
    if (last && from <= last.to) last.to = Math.max(last.to, to)
    else joined.push({ from, to })
  }
  return joined
}

export interface TimelineRow {
  id: string
  name: string
  hectares: number
  /** From the cut to when the block counts as grown up. Absent when it is not cut. */
  own?: Span
  /** When any opening beside it, already cut or planned here, counts as not grown up. */
  beside: Span[]
  /** Openings beside it that are not grown up in the year it is cut. */
  youngAtCut: { mapped: number; planned: string[] }
  /** The first year from the cut with none left. */
  clear?: number
  /** The year treated stands on the block are asked to be left until, when it is cut before that is over. */
  leaveUntil?: number
  /** Neighbouring openings were read. */
  read: boolean
}
/** One schedule's blocks in the order they are cut, each with the openings beside it. */
export function timeline(
  plan: Plan,
  scheduleId: string,
  blockIds: readonly string[],
  facts: readonly BlockFacts[],
  gap: (a: string, b: string) => number,
  { beside, greenUp }: { beside: number; greenUp: number },
): { rows: TimelineRow[]; span: Span } {
  const chosen = new Map(plan.blocks.map((b) => [b.id, selection(plan, b.id, scheduleId)!]))
  const grows = (o: Pick<Neighbour, 'year' | 'trees'>): Span => ({ from: o.year, to: grownFrom(o, greenUp) })
  const first = plan.area.startYear
  const rows = plan.blocks
    .filter((b) => blockIds.includes(b.id))
    .map((block): TimelineRow => {
      const { year, shape, hectares } = chosen.get(block.id)!
      const own = factsFor(facts, block.id, shapeSignature(shape.geometry))
      const mapped = (own?.neighbours ?? []).filter((n: Neighbour) => n.metres <= beside)
      const planned = plan.blocks.flatMap((other) => {
        const cut = chosen.get(other.id)!.year
        return other.id !== block.id && cut !== null && gap(block.id, other.id) <= beside
          ? [{ name: other.name, year: cut }]
          : []
      })
      const leave = leaveUntil(own?.treated)?.year
      const spans = joinSpans([...mapped, ...planned].map(grows))
      const inTheWay = year === null ? undefined : spans.find((s) => s.from <= year && year < s.to)
      return {
        id: block.id,
        name: block.name,
        hectares,
        own: year === null ? undefined : grows({ year }),
        beside: spans.filter((s) => s.to > first),
        youngAtCut:
          year === null
            ? { mapped: 0, planned: [] }
            : {
                mapped: mapped.filter((o) => isYoung(o, year, greenUp)).length,
                planned: planned.filter((o) => isYoung(o, year, greenUp)).map((o) => o.name),
              },
        clear: inTheWay?.to,
        ...(leave && year !== null && year <= leave ? { leaveUntil: leave } : {}),
        read: Boolean(own?.neighbours),
      }
    })
    .sort((a, b) => (a.own?.from ?? Infinity) - (b.own?.from ?? Infinity))
  const last = Math.max(first + 10, ...rows.flatMap((r) => [...(r.own ? [r.own] : []), ...r.beside]).map((s) => s.to))
  return { rows, span: { from: first, to: last } }
}

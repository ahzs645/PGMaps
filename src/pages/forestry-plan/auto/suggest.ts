/**
 * Suggests a cut year for each block, so the plan breaks fewer limits and cuts a steadier amount each
 * year. It moves years only: never a boundary, a road or a block outside the group chosen.
 *
 * Limits come first and evenness second: the combined size of openings beside each other
 * (FPPR ss. 64 and 65), clearing in each watershed that has a limit, and the date fertilized stands are
 * asked to be left until. Ties keep a block nearest the
 * year it has now. The search is a plain one (place the largest first, then move and swap while it
 * helps), so the same plan always gives the same answer, and it is good rather than provably best.
 *
 * DOM- and network-free.
 */
import { entryOf, requestedEntry } from '../../block-planning/fieldPlan'
import type { Plan } from '../../block-planning/plan'
import { shapeSignature } from '../../block-planning/records'
import { firstCutYear } from '../../block-planning/sales'
import { areaId, areaLabel, type Assumptions, type HomeArea } from '@/lib/forestry/myDefaults/defaults'
import { selection } from '../selection'
import {
  basinLimit,
  cutPercent,
  ecaPercent,
  factsFor,
  isYoung,
  leaveUntil,
  overLimit,
  sameBasin,
  sizeLimit,
  type BasinFacts,
  type BlockFacts,
  type Neighbour,
} from './facts'

export interface SuggestAsk {
  plan: Plan
  scheduleId: string
  /** The blocks whose years may move. The rest keep theirs and still count towards every limit. */
  blockIds: readonly string[]
  start: number
  years: number
  even: 'volume' | 'area'
  /** A ceiling for watersheds no order limits, in percent. */
  ceiling?: number
  facts: readonly BlockFacts[]
  gap: (a: string, b: string) => number
  assume: Assumptions
}
export interface Outcome {
  /** Each limit broken that the group has a part in, in plain words. */
  problems: string[]
  /** What is cut in each year of the window, by the blocks in the group. */
  totals: number[]
}
export interface Suggestion {
  years: { id: string; name: string; now: number; next: number; amount: number }[]
  before: Outcome
  after: Outcome
  /** Blocks left where they are, and why. */
  kept: string[]
}

interface Item {
  id: string
  name: string
  now: number
  ha: number
  amount: number
  free: boolean
  limit?: number
  /** Openings already on the ground beside it. */
  beside: Pick<Neighbour, 'year' | 'ha' | 'trees'>[]
  /** The last year its treated stands are asked to be left. */
  leave?: number
  basins: BasinFacts[]
}
interface Water {
  name: string
  limit: { limit: number; strict?: boolean }
  basin: BasinFacts
  members: { item: number; basin: BasinFacts }[]
}

/** Blocks the suggestion can move: cut in this schedule, with no treatment that fixes the year. */
export function movable(plan: Plan, scheduleId: string, blockId: string) {
  const entry = entryOf(plan, scheduleId, blockId)
  return entry.year !== null && !entry.treatments
}

export function suggestYears(ask: SuggestAsk): Suggestion {
  const { plan, scheduleId, start, years, facts, gap, even, ceiling, assume } = ask
  if (!(Number.isInteger(years) && years > 0 && years <= 40)) throw Error('Choose 1 to 40 years.')
  if (!(Number.isInteger(start) && start >= 1900 && start <= 2200)) throw Error('Choose a start year.')
  const chosen = new Set(ask.blockIds)
  const kept: string[] = []
  const items = plan.blocks.flatMap((block): Item[] => {
    const { year, shape, hectares } = selection(plan, block.id, scheduleId)!
    if (year === null) return []
    const own = factsFor(facts, block.id, shapeSignature(shape.geometry))
    const can = movable(plan, scheduleId, block.id)
    if (chosen.has(block.id) && !can)
      kept.push(block.name + ' keeps its year because its stand treatments depend on it.')
    if (chosen.has(block.id) && !own) kept.push(block.name + ' has not been looked up, so only its size is used.')
    if (even === 'volume' && chosen.has(block.id) && own?.volumeM3 === undefined)
      throw Error('Timber volume is not known for ' + block.name + '. Even out hectares instead.')
    return [
      {
        id: block.id,
        name: block.name,
        now: year,
        ha: hectares,
        amount: chosen.has(block.id) ? (even === 'volume' ? own!.volumeM3! : hectares) : 0,
        free: chosen.has(block.id) && can,
        limit: sizeLimit(own?.place?.region),
        beside: own?.neighbours?.filter((n) => n.metres <= assume.beside) ?? [],
        basins: own?.basins ?? [],
        leave: leaveUntil(own?.treated)?.year,
      },
    ]
  })
  const next = items.map((a) => items.flatMap((b, j) => (a !== b && gap(a.id, b.id) <= assume.beside ? [j] : [])))
  const waters: Water[] = []
  items.forEach((item, i) => {
    for (const basin of item.basins) {
      const known = waters.find((w) => sameBasin(w.basin, basin))
      if (known) known.members.push({ item: i, basin })
      else {
        const order = basinLimit(basin)
        // A limit that counts forest land only cannot be held against the whole basin.
        const limit = order
          ? order.comparable
            ? order
            : undefined
          : ceiling === undefined
            ? undefined
            : { limit: ceiling }
        if (limit) waters.push({ name: basin.name, limit, basin, members: [{ item: i, basin }] })
      }
    }
  })
  const horizon = [...new Set([...Array.from({ length: years }, (_, i) => start + i), ...items.map((i) => i.now)])]
  const background = waters.map((w) => new Map(horizon.map((y) => [y, ecaPercent(w.basin, y, [], assume.recovery)])))
  const added = new Map<string, number>()
  const adds = (w: number, m: number, cut: number, year: number) => {
    const key = [w, m, cut, year].join()
    let value = added.get(key)
    if (value === undefined)
      added.set(key, (value = cutPercent({ year: cut, basin: waters[w].members[m].basin }, year, assume.recovery)))
    return value
  }

  /** Every limit broken by these years: how far over, as a share of the limit, and what to say. */
  function broken(at: readonly number[], say?: (words: string, blocks: number[]) => void) {
    let over = 0
    items.forEach((item, i) => {
      if (!item.limit) return
      if (item.leave && at[i] <= item.leave) {
        over += 1 + (item.leave - at[i]) / 10
        say?.(`${item.name} in ${at[i]}: fertilized, and asked to be left until ${item.leave}.`, [i])
      }
      const with_ = next[i].filter((j) => isYoung({ year: at[j] }, at[i], assume.greenUp))
      const old = item.beside.filter((o) => isYoung(o, at[i], assume.greenUp))
      if (!with_.length && !old.length) return
      const total = item.ha + with_.reduce((sum, j) => sum + items[j].ha, 0) + old.reduce((sum, o) => sum + o.ha, 0)
      if (total <= item.limit) return
      over += 1 + (total - item.limit) / item.limit
      say?.(
        `${item.name} in ${at[i]}: ${total.toFixed(1)} ha with the young openings beside it, over ${item.limit} ha.`,
        [i, ...with_],
      )
    })
    waters.forEach((water, w) => {
      const cuts = [...new Set(water.members.map((m) => at[m.item]))].sort((a, b) => a - b)
      let worst: { year: number; percent: number } | undefined
      for (const year of cuts) {
        let percent = background[w].get(year)!
        water.members.forEach((m, k) => (percent += adds(w, k, at[m.item], year)))
        if (!overLimit(water.limit, percent)) continue
        over += 1 + (percent - water.limit.limit) / Math.max(1, water.limit.limit)
        if (!worst || percent > worst.percent) worst = { year, percent }
      }
      if (worst)
        say?.(
          `${water.name}: ${worst.percent.toFixed(1)}% cleared in ${worst.year}, over ${water.limit.limit}%.`,
          water.members.map((m) => m.item),
        )
    })
    return over
  }
  const total = items.reduce((sum, i) => sum + i.amount, 0)
  const mean = total / years
  const totals = (at: readonly number[]) => {
    const sums = Array<number>(years).fill(0)
    items.forEach((item, i) => {
      if (at[i] >= start && at[i] < start + years) sums[at[i] - start] += item.amount
    })
    return sums
  }
  const cost = (at: readonly number[]) => {
    const uneven = mean > 0 ? totals(at).reduce((sum, t) => sum + ((t - mean) / mean) ** 2, 0) / years : 0
    const shift = at.reduce((sum, year, i) => sum + Math.abs(year - items[i].now), 0)
    return 1000 * broken(at) + uneven + (1e-4 * shift) / years
  }
  const free = items.flatMap((item, i) => (item.free ? [i] : []))
  const window = Array.from({ length: years }, (_, i) => start + i)
  const moved = (at: number[], i: number, year: number) => at.map((y, k) => (k === i ? year : y))
  const improve = (from: number[]) => {
    let at = from
    let best = cost(at)
    for (let pass = 0, better = true; better && pass < 60; pass++) {
      better = false
      const attempt = (trial: number[]) => {
        const c = cost(trial)
        if (c < best - 1e-9) {
          at = trial
          best = c
          better = true
        }
      }
      for (const i of free) for (const year of window) if (year !== at[i]) attempt(moved(at, i, year))
      if (free.length <= 80)
        for (const i of free)
          for (const j of free) if (i < j && at[i] !== at[j]) attempt(moved(moved(at, i, at[j]), j, at[i]))
    }
    return { at, best }
  }
  const now = items.map((i) => i.now)
  const last = start + years - 1
  const inside = now.map((year, i) => (items[i].free ? Math.min(last, Math.max(start, year)) : year))
  // A second start from an even spread, largest first, in case the plan as it stands is a dead end.
  const spread = [...inside]
  const sums = Array<number>(years).fill(0)
  for (const i of [...free].sort((a, b) => items[b].amount - items[a].amount || a - b)) {
    const slot = sums.indexOf(Math.min(...sums))
    spread[i] = start + slot
    sums[slot] += items[i].amount
  }
  const runs = [improve(inside), improve(spread)]
  const { at } = runs[1].best < runs[0].best - 1e-9 ? runs[1] : runs[0]
  const outcome = (years_: readonly number[]): Outcome => {
    const problems: string[] = []
    broken(years_, (words, blocks) => {
      if (blocks.some((i) => chosen.has(items[i].id))) problems.push(words)
    })
    return { problems, totals: totals(years_) }
  }
  return {
    years: free.map((i) => ({
      id: items[i].id,
      name: items[i].name,
      now: now[i],
      next: at[i],
      amount: items[i].amount,
    })),
    before: outcome(now),
    after: outcome(at),
    kept,
  }
}

/** The suggested years for a new schedule: each moved block keeps the footprint it had. */
export const suggestedEntries = (plan: Plan, scheduleId: string, suggestion: Suggestion) =>
  suggestion.years.map(({ id, next }) => ({ id, entry: { ...requestedEntry(plan, scheduleId, id), year: next } }))

export interface BlockGroup {
  id: string
  label: string
  /** Absent for a timber sale. */
  area?: HomeArea
  blockIds: string[]
  /** The first year these blocks can be cut: a sale's, once it has been offered. */
  from?: number
}
/** The groups a plan's blocks fall into, for a suggestion or a list: areas, then timber sales. */
export function groupsOf(plan: Plan, scheduleId: string, facts: readonly BlockFacts[]) {
  const groups = new Map<string, BlockGroup>()
  for (const block of plan.blocks) {
    const place = factsFor(
      facts,
      block.id,
      shapeSignature(selection(plan, block.id, scheduleId)!.shape.geometry),
    )?.place
    const areas: HomeArea[] = []
    if (place?.tsa) areas.push({ kind: 'tsa', name: place.tsa })
    if (place?.operatingArea) areas.push({ kind: 'bcts', name: place.operatingArea, office: place.office })
    for (const area of areas) {
      const id = areaId(area)
      const group = groups.get(id) ?? { id, label: areaLabel(area), area, blockIds: [] }
      group.blockIds.push(block.id)
      groups.set(id, group)
    }
  }
  const sales = (plan.sales ?? []).map(
    (sale): BlockGroup => ({
      id: 'sale:' + sale.id,
      label: 'Timber sale ' + sale.name,
      blockIds: plan.blocks.filter((b) => b.sale === sale.id).map((b) => b.id),
      ...(sale.offer ? { from: firstCutYear(sale.offer) } : {}),
    }),
  )
  return [
    ...[...groups.values()].sort((a, b) => b.blockIds.length - a.blockIds.length || a.label.localeCompare(b.label)),
    ...sales.filter((s) => s.blockIds.length),
  ]
}

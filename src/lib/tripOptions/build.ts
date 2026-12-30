/**
 * Turns a planner that can price one plan at a time into a trip-options file that can price any of them. The planner is
 * asked about combinations of its own options; the builder finds which decisions each day depends on, stores one value
 * a distinct result, and then checks random whole plans against the planner before giving the file back.
 *
 * Run it again when prices or bookings change: pass the last file as `previous` and its choices, notes and added
 * options carry over (`carryWork`). Pure and DOM-free.
 */
import {
  TRIP_OPTIONS_FORMAT,
  TRIP_OPTIONS_VERSION,
  readTripOptions,
  type CalendarDay,
  type CostItem,
  type DayPlan,
  type Lookup,
  type TripOptions,
  type TripWork,
} from './model'
import { resolveTrip } from './resolve'

export interface EvaluatedDay {
  plan: DayPlan
  /** Costs by table, in the order to show them. A key is letters, digits, `-`, `_` or `.`. */
  costs: Record<string, CostItem[]>
}

export interface TripSource extends Partial<Omit<TripOptions, 'format' | 'version' | 'calendar' | 'work'>> {
  id: string
  title: string
  startDate: string
  decisions: TripOptions['decisions']
}

export interface BuildInput {
  source: TripSource
  /** Choices a new file starts with. */
  chosen: Record<string, string>
  /** The days of one whole plan: an option id for every decision. Must give the same answer every time. */
  evaluate: (chosen: Record<string, string>) => EvaluatedDay[]
  /** The file this replaces, to keep the work done in it. */
  previous?: unknown
  /** Random plans to try when looking for what a day depends on, and when checking the result. */
  probes?: number
  checks?: number
}

export interface CarriedWork {
  work: TripWork
  /** What no longer exists in the new source, in words. */
  dropped: string[]
}

/** The work of an old file on a new source. A choice whose option is gone is dropped and said, never guessed. */
export function carryWork(previous: TripOptions, next: TripOptions): CarriedWork {
  const dropped: string[] = []
  const { work } = previous
  const added = new Set(work.decisions.map(({ id }) => id))
  const known = new Map(
    [...next.decisions, ...work.decisions].map((decision) => [
      decision.id,
      new Set([...decision.options, ...(work.options[decision.id] ?? [])].map(({ id }) => id)),
    ]),
  )
  const chosen: Record<string, string> = {}
  for (const [decision, option] of Object.entries(work.chosen)) {
    if (known.get(decision)?.has(option)) chosen[decision] = option
    else dropped.push(`Choice of ${option} for ${decision}: no longer offered`)
  }
  const options = Object.fromEntries(
    Object.entries(work.options).flatMap(([decision, list]) => {
      if (!known.has(decision)) {
        dropped.push(`${list.length} added option(s) for ${decision}: the decision is gone`)
        return []
      }
      const ids = known.get(decision)
      const kept = list.map((option) => {
        if (!option.basedOn || added.has(decision) || ids?.has(option.basedOn)) return option
        dropped.push(`${option.id} was based on ${option.basedOn}, which is gone: its days are empty`)
        return option
      })
      return [[decision, kept]]
    }),
  )
  for (const key of Object.keys(work.bookings)) {
    const [decision, option] = key.split('/')
    if (decision !== 'buy' && !known.get(decision)?.has(option))
      dropped.push(`The booking of ${option} for ${decision} is kept, but the option is no longer offered`)
  }
  return { work: { ...work, chosen: { ...next.work.chosen, ...chosen }, options }, dropped }
}

/** mulberry32: the same probes on every run, so a build is repeatable. */
function randomFrom(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function buildTripOptions({ source, chosen, evaluate, previous, probes = 40, checks = 400 }: BuildInput): {
  trip: TripOptions
  dropped: string[]
  stats: { evaluated: number; checked: number; needs: Record<string, string[]> }
} {
  const decisions = source.decisions
  for (const { id, options } of decisions)
    if (!options.some((option) => option.id === chosen[id])) throw Error(`The starting plan has no option for ${id}.`)
  const random = randomFrom(20270)
  const anyPlan = () =>
    Object.fromEntries(decisions.map(({ id, options }) => [id, options[Math.floor(random() * options.length)].id]))

  // Results are compared and stored as text, so equal days are one value.
  const seen = new Map<string, Record<string, string>[]>()
  const ask = (plan: Record<string, string>) => {
    const key = decisions.map(({ id }) => plan[id]).join('|')
    let days = seen.get(key)
    if (!days) {
      days = evaluate(plan).map((day) => ({
        plan: JSON.stringify(day.plan),
        ...Object.fromEntries(
          Object.entries(day.costs).map(([name, items]) => ['cost:' + name, JSON.stringify(items)]),
        ),
      }))
      seen.set(key, days)
    }
    return days
  }

  const parts = ask(chosen).map((day) => Object.keys(day))
  const needs = parts.map((names) => Object.fromEntries(names.map((name) => [name, new Set<string>()])))
  for (let probe = 0; probe < probes; probe++) {
    const plan = probe ? anyPlan() : chosen
    const before = ask(plan)
    for (const { id, options } of decisions)
      for (const option of options) {
        if (option.id === plan[id]) continue
        ask({ ...plan, [id]: option.id }).forEach((day, index) => {
          for (const name of parts[index]) if (day[name] !== before[index][name]) needs[index][name].add(id)
        })
      }
  }

  const table = <T>(index: number, name: string): Lookup<T> => {
    const depends = decisions.filter(({ id }) => needs[index][name].has(id))
    const values: string[] = []
    const at = new Map<string, number>()
    const pick: Record<string, number> = {}
    const walk = (depth: number, plan: Record<string, string>, key: string[]) => {
      if (depth < depends.length) {
        const { id, options } = depends[depth]
        for (const option of options) walk(depth + 1, { ...plan, [id]: option.id }, [...key, option.id])
        return
      }
      const value = ask(plan)[index][name]
      if (!at.has(value)) at.set(value, values.push(value) - 1)
      pick[key.join('|')] = at.get(value) as number
    }
    walk(0, chosen, [])
    return { needs: depends.map(({ id }) => id), pick, values: values.map((value) => JSON.parse(value) as T) }
  }
  const calendar = parts.map(
    (names, index): CalendarDay => ({
      plan: table<DayPlan>(index, 'plan'),
      costs: Object.fromEntries(
        names.filter((name) => name.startsWith('cost:')).map((name) => [name.slice(5), table<CostItem[]>(index, name)]),
      ),
    }),
  )

  const file = readTripOptions({
    ...source,
    format: TRIP_OPTIONS_FORMAT,
    version: TRIP_OPTIONS_VERSION,
    dayCount: source.dayCount ?? calendar.length,
    calendar,
    work: { chosen },
  })
  for (let check = 0; check < checks; check++) {
    const plan = check ? anyPlan() : chosen
    const want = evaluate(plan)
    const got = resolveTrip(file, plan)
    want.forEach((day, index) => {
      const total = Object.values(day.costs)
        .flat()
        .reduce((n, item) => n + item.amount, 0)
      const found = got.days[index]
      const clocks = (steps: { from: string; to: string }[] = []) => steps.map(({ from, to }) => from + to).join()
      if (Math.abs(found.total - total) > 0.005)
        throw Error(
          `Day ${index + 1} does not match the planner for ${JSON.stringify(plan)}: ${found.total}, not ${total}.`,
        )
      if (clocks(found.plan?.timeline) !== clocks(day.plan.timeline))
        throw Error(`The times of day ${index + 1} do not match the planner for ${JSON.stringify(plan)}.`)
    })
  }

  const old = previous === undefined ? null : readTripOptions(previous)
  const carried = old ? carryWork(old, file) : { work: file.work, dropped: [] }
  return {
    trip: { ...file, work: carried.work },
    dropped: carried.dropped,
    stats: {
      evaluated: seen.size,
      checked: checks,
      needs: Object.fromEntries(
        needs.flatMap((day, index) =>
          Object.entries(day).map(([name, ids]) => [`day ${index + 1} ${name.replace('cost:', '')}`, [...ids]]),
        ),
      ),
    },
  }
}

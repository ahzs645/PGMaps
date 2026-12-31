/**
 * Turns a planner that can price one plan at a time into a trip-options file that can price any of them. The planner is
 * asked about combinations of its own options; the builder finds which decisions each day depends on, stores one value
 * a distinct result, and then checks random whole plans against the planner before giving the file back.
 *
 * Run it again when prices or bookings change: pass the last file as `previous` and its choices, notes and added
 * options carry over (`carryWork`). Pure and DOM-free.
 */
import {
  MAX_DECISIONS,
  MAX_JOURNEYS,
  MAX_OPTIONS,
  MAX_PLACES,
  MAX_THINGS,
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
import { readResearch } from './research'
import { resolveTrip } from './resolve'
import { isThingsFile, readThings } from './thingEdits'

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
  /**
   * The days of one whole plan: an option id for every decision, never one that is `basedOn` another. Must give the
   * same answer every time.
   */
  evaluate: (chosen: Record<string, string>) => EvaluatedDay[]
  /**
   * Research files (`research.ts`, `thingEdits.ts`): decisions priced by rules, which no day depends on and the planner
   * never hears of, and things to do.
   */
  research?: unknown[]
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
  // A decision added by hand that the source now brings itself is the source's from here on.
  const own = new Map(next.decisions.map(({ id, options }) => [id, new Set(options.map((option) => option.id))]))
  const work: TripWork = {
    ...previous.work,
    decisions: previous.work.decisions.filter(({ id }) => !own.has(id)),
    options: Object.fromEntries(
      Object.entries(previous.work.options).map(([decision, options]) => [
        decision,
        options.filter(({ id }) => !own.get(decision)?.has(id)),
      ]),
    ),
  }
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
  const onMap = (id: string) => Object.hasOwn(next.places, id) || Object.hasOwn(work.places, id)
  const wants = work.wants.filter((id) => onMap(id) || (dropped.push(`Wanted ${id}: the place is gone`), false))
  const journeys = work.journeys.filter(
    ({ from, to, title }) =>
      (onMap(from) && onMap(to)) || (dropped.push(`Added way ${title}: one of its places is gone`), false),
  )
  const things = work.things.filter(({ id }) => !next.things.some((thing) => thing.id === id))
  const names = new Map(previous.things.map(({ id, title }) => [id, title]))
  const todo = new Set([...next.things, ...things].map(({ id }) => id))
  const placed = Object.fromEntries(
    Object.entries(work.placed).filter(([id]) => {
      if (todo.has(id)) return true
      dropped.push(`The day of ${names.get(id) ?? id}: it is no longer something to do`)
      return false
    }),
  )
  const wantThings = work.wantThings.filter((id) => todo.has(id))
  // What the file has booked since the last thing done here is news, such as a room the others took.
  const since = previous.work.log.at(-1)?.at ?? ''
  const booked = Object.entries(next.work.bookings).filter(([, { at }]) => at > since)
  return {
    work: {
      ...work,
      chosen: { ...next.work.chosen, ...chosen },
      options,
      wants,
      journeys,
      things,
      wantThings,
      placed,
      bookings: { ...work.bookings, ...Object.fromEntries(booked) },
      ways: work.ways ?? next.work.ways,
      payers: work.payers ?? next.work.payers,
      paidBy: work.paidBy || next.work.paidBy ? { ...next.work.paidBy, ...work.paidBy } : undefined,
    },
    dropped,
  }
}

/** A file is read with limits, so what is over them is said here and never cut off in silence. */
function checkSize({ decisions, places = {}, journeys = [], paths = [], things = [] }: TripSource) {
  const over = [
    [decisions.length, MAX_DECISIONS, 'decisions'],
    ...decisions.map(({ id, options }) => [options.length, MAX_OPTIONS, `options for ${id}`] as const),
    [Object.keys(places).length, MAX_PLACES, 'places'],
    [journeys.length, MAX_JOURNEYS, 'journeys'],
    [paths.length, MAX_JOURNEYS, 'paths'],
    [things.length, MAX_THINGS, 'things to do'],
  ] as const
  for (const [count, most, what] of over)
    if (count > most) throw Error(`This trip has ${count} ${what}. A file holds up to ${most}.`)
}

/** The most combinations one table may hold: the reader stops at this many, and a build past it would take minutes. */
const MAX_COMBINATIONS = 50_000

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

export function buildTripOptions({
  source,
  chosen,
  evaluate,
  research = [],
  previous,
  probes = 40,
  checks = 400,
}: BuildInput): {
  trip: TripOptions
  dropped: string[]
  stats: { evaluated: number; checked: number; needs: Record<string, string[]> }
} {
  checkSize(source)
  // An option that borrows the days of another is priced by its own costs, so the planner is never asked about it.
  const decisions = source.decisions.map((decision) => {
    const own = decision.options.filter(({ basedOn }) => !basedOn)
    for (const { id, basedOn, costs, rules } of decision.options)
      if (basedOn && (!own.some((option) => option.id === basedOn) || !(costs ?? rules)))
        throw Error(
          `${decision.id}/${id} is based on ${basedOn}: that must be an option with days, and it needs costs.`,
        )
    return { ...decision, options: own }
  })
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
    const combinations = depends.reduce((n, { options }) => n * options.length, 1)
    if (combinations > MAX_COMBINATIONS)
      throw Error(
        `Day ${index + 1} ${name.replace('cost:', '')} changes with ${depends.map(({ id }) => id).join(', ')}: ` +
          `${combinations} combinations, over ${MAX_COMBINATIONS}. Give costs that change with different decisions ` +
          'their own names in `costs`, so each table depends on fewer.',
      )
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

  // Evaluating the days may have added to these.
  checkSize(source)
  let file = readTripOptions({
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

  if (research.length) {
    for (const entry of research.filter(isThingsFile)) {
      const found = readThings(file, entry)
      file = { ...file, things: [...file.things, ...found.things], places: { ...file.places, ...found.places } }
    }
    const trip = file
    const found = research.filter((entry) => !isThingsFile(entry)).map((entry) => readResearch(entry, trip))
    const all = [...file.decisions, ...found]
    const twice = all.find(({ id }, index) => all.findIndex((other) => other.id === id) !== index)
    if (twice) throw Error(`Two decisions are called ${twice.id}. Give the research another id.`)
    checkSize({ ...source, decisions: all })
    file = { ...file, decisions: all }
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

/**
 * Things to do on the days of a trip. The file's days say which of their steps and costs belong to which thing, and
 * people put things on other days, add more or drop them. This works out the days that gives: what a dropped thing
 * takes with it, where a new one fits between what is there, and what it costs. Pure and DOM-free.
 */
import { changesBed, goesFrom, stopOn, type Bed, type Stop } from './drives'
import type { CostItem, DayPlan, TimelineStep, TripOptions, TripThing } from './model'
import { couplesOf } from './party'
import { guessMinutes, kmBetween, reach, tripPlaces, waysBetween } from './places'
import { ruleCosts } from './rules'

export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
export const clockOf = (minutes: number) =>
  [Math.floor(minutes / 60), Math.round(minutes % 60)].map((part) => String(part).padStart(2, '0')).join(':')

export const tripThings = (trip: TripOptions): TripThing[] => [...trip.things, ...trip.work.things]
export const findThing = (trip: TripOptions, id: string) => tripThings(trip).find((thing) => thing.id === id)

export type { Bed } from './drives'

export interface PlacedThing {
  id: string
  title: string
  /** When it starts and ends, without getting there and back. Empty when the file has it on the day without hours. */
  arrive: string
  leave: string
  /** Minutes it takes with getting there and back. */
  needs: number
  /** Set when there is no room for it: the longest stretch that is free for it that day. */
  short?: { free: number }
  /** A stop on the drive between two nights, and what it adds to that. */
  stop?: { detour: number }
}

const FULL_DAY = 6 * 60
const HALF_DAY = 3 * 60
/** "Whole day", "Half a day", "A few hours". */
export const lengthWords = (minutes: number) =>
  minutes >= FULL_DAY ? 'Whole day' : minutes >= HALF_DAY ? 'Half a day' : 'A few hours'

/** Days start and end about here, unless the file's own hours say otherwise. */
const FROM = 7 * 60
const MORNING = 9 * 60
const TO = 23 * 60
const STEP = 5

export interface ThingTrip {
  minutes: number
  fare?: number
  /** Journeys of the file there and back, where it has them. */
  out?: number
  back?: number
  how: 'known' | 'said' | 'guess'
}

/** One way from a bed to a thing: a journey the trip has, what the thing says itself, or a guess by distance. */
export function wayTo(trip: TripOptions, thing: TripThing, bed: Bed | null | undefined): ThingTrip {
  const place = thing.place ? tripPlaces(trip)[thing.place] : undefined
  const found = bed && thing.place && place ? reach(trip, bed, thing.place) : null
  if (found?.how === 'known') {
    const way = (from?: string, to?: string) => {
      // One that stands in for another is taken by hand, not because it is quicker.
      const best = from && to ? waysBetween(trip, from, to).find(({ journey }) => !journey.replaces) : undefined
      return best && !best.back && best.index < trip.journeys.length ? best.index : undefined
    }
    const [out, back] = [way(bed?.place, thing.place), way(thing.place, bed?.place)]
    return {
      minutes: out === undefined ? found.minutes : trip.journeys[out].minutes,
      how: 'known',
      ...(found.fare === undefined ? {} : { fare: found.fare }),
      ...(out === undefined ? {} : { out }),
      ...(back === undefined ? {} : { back }),
    }
  }
  // Of a stop on the way it is how far off the road it is, which says nothing about a day out to it.
  if (thing.travel && !thing.onTheWay) {
    const { minutes, fare } = thing.travel
    return { minutes, how: 'said', ...(fare === undefined ? {} : { fare }) }
  }
  if (found) return { minutes: found.minutes, how: 'guess', ...(found.fare === undefined ? {} : { fare: found.fare }) }
  const at = thing.at ?? place?.at
  return { minutes: at && bed?.at ? guessMinutes(trip, kmBetween(bed.at, at)) : 30, how: 'guess' }
}

/** The nights before and after a day, and which of them a thing can be done from. */
export function bedsAround(trip: TripOptions, beds: (Bed | null)[], day: number, thing?: TripThing) {
  const [before, after] = [beds[day - 1] ?? null, beds[day] ?? null]
  const moving = changesBed(before, after)
  const [early, late] = [goesFrom(trip, thing, before), goesFrom(trip, thing, after)]
  const stop = thing && stopOn(trip, thing, beds, day)
  return {
    before,
    after,
    moving,
    early,
    late,
    bed: early ? before : late ? after : (after ?? before),
    /** Set when it is on the road of that day. */
    stop: stop && !stop.off ? stop : null,
    /** Set when that day has a road and this is too far from it. */
    offRoad: !!stop?.off,
  }
}

interface Block {
  id: string
  title: string
  steps: TimelineStep[]
  journeys: NonNullable<DayPlan['journeys']>
  /** Whether its hours were set by the file, which it keeps if they are free. */
  own: boolean
}

const startOf = ({ steps }: Block) => minutesOf(steps[0].from)
const endOf = ({ steps }: Block) => Math.max(...steps.map(({ to }) => minutesOf(to)))
const visits = (steps: TimelineStep[]) => {
  const there = steps.filter(({ kind }) => kind === 'visit')
  return there.length ? there : steps
}

function newBlock(trip: TripOptions, thing: TripThing, bed: Bed | null): Block {
  const way = wayTo(trip, thing, bed)
  const about = way.how === 'known' ? '' : ', about'
  const step = (from: number, long: number, kind: TimelineStep['kind'], label: string): TimelineStep => ({
    from: clockOf(from),
    to: clockOf(from + long),
    kind,
    label,
    thing: thing.id,
    ...(kind === 'visit' && thing.place ? { place: thing.place } : {}),
  })
  const leave = way.minutes + thing.minutes
  return {
    id: thing.id,
    title: thing.title,
    own: false,
    steps: [
      ...(way.minutes ? [step(0, way.minutes, 'travel', `To ${thing.title}${about} ${way.minutes} min`)] : []),
      step(way.minutes, thing.minutes, 'visit', thing.title),
      ...(way.minutes ? [step(leave, way.minutes, 'travel', `Back${about} ${way.minutes} min`)] : []),
    ],
    journeys: [
      ...(way.out === undefined ? [] : [{ journey: way.out, depart: clockOf(0), thing: thing.id }]),
      ...(way.back === undefined ? [] : [{ journey: way.back, depart: clockOf(leave), thing: thing.id }]),
    ],
  }
}

const moved = (block: Block, by: number): Block => {
  const shift = (time: string) => clockOf(minutesOf(time) + by)
  return {
    ...block,
    steps: block.steps.map((step) => ({ ...step, from: shift(step.from), to: shift(step.to) })),
    journeys: block.journeys.map((leg) => ({ ...leg, depart: shift(leg.depart) })),
  }
}

/** Puts a block where it fits between the steps of a day, or where it would go if there were room. */
function fitIn(block: Block, thing: TripThing | undefined, busy: [number, number][], from: number, to: number) {
  const start = startOf(block)
  const length = endOf(block) - start
  const there = visits(block.steps)
  const lead = minutesOf(there[0].from) - start
  const stay = minutesOf(there[there.length - 1].to) - start
  // The file's own hours may have a queue before the doors open.
  const opens = thing?.open ? minutesOf(thing.open) : 0
  const open = block.own ? Math.min(opens, minutesOf(there[0].from)) : opens
  const close = thing?.close ? minutesOf(thing.close) : 36 * 60
  const last = thing?.last ? minutesOf(thing.last) : close
  const fits = (at: number) =>
    at >= from &&
    at + length <= to &&
    at + lead >= open &&
    at + lead <= last &&
    at + stay <= close &&
    busy.every(([a, b]) => at + length <= a || at >= b)
  const usual = Math.max(MORNING - (length >= FULL_DAY ? lead : 0), open - lead, FROM)
  const best = thing?.best ? minutesOf(thing.best) - lead : undefined
  const wish = block.own ? start : (best ?? usual)
  const up = (first: number) => {
    for (let at = first; at + length <= to; at += STEP) if (fits(at)) return at
    return undefined
  }
  const at = up(wish) ?? up(usual) ?? up(Math.max(from, open - lead))
  if (at !== undefined) return { block: moved(block, at - start), length }
  // The longest stretch nothing is on, inside its hours.
  const [low, high] = [Math.max(from, open - lead), Math.min(to, close + (length - stay))]
  let [free, edge] = [0, low]
  for (const [a, b] of [...busy].sort((x, y) => x[0] - y[0])) {
    free = Math.max(free, Math.min(a, high) - edge)
    edge = Math.max(edge, b)
  }
  return { block: moved(block, wish - start), length, short: { free: Math.max(free, high - edge, 0) } }
}

/** One name that has an "&" already leaves the others to commas. */
const joined = (names: string[]) =>
  names.length < 2 || names.some((name) => name.includes('&'))
    ? names.join(', ')
    : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`

const placedOf = (id: string, title: string, steps: TimelineStep[]): PlacedThing => {
  const there = visits(steps)
  return {
    id,
    title,
    arrive: there[0]?.from ?? '',
    leave: there[there.length - 1]?.to ?? '',
    needs: steps.length ? Math.max(...steps.map(({ to }) => minutesOf(to))) - minutesOf(steps[0].from) : 0,
  }
}

/**
 * Stops on the longest drive of a day that is nobody's own way to somewhere. The drive is cut where each stop is, and
 * what comes after gets later. Null when the day has no drive.
 */
function stopAlong(
  timeline: TimelineStep[],
  stops: { thing: TripThing; stop: Stop }[],
): { timeline: TimelineStep[]; things: PlacedThing[] } | null {
  const long = ({ from, to }: TimelineStep) => minutesOf(to) - minutesOf(from)
  const drive = timeline
    .filter(({ kind, thing }) => kind === 'travel' && !thing)
    .reduce<TimelineStep | null>((best, step) => (best && long(best) >= long(step) ? best : step), null)
  if (!drive) return null
  const inOrder = [...stops].sort((a, b) => a.stop.share - b.stop.share)
  const lay = (early: number) => {
    const start = minutesOf(drive.from) - early
    let [clock, done] = [start, 0]
    const steps: TimelineStep[] = []
    const things: PlacedThing[] = []
    for (const { thing, stop } of inOrder) {
      const along = Math.round((stop.share * long(drive)) / STEP) * STEP
      const arrive = clock + along - done + stop.detour / 2
      const leave = arrive + thing.minutes
      const hours = { from: clockOf(arrive), to: clockOf(leave) }
      steps.push({ from: clockOf(clock), to: hours.from, kind: 'travel', label: `Drive to ${thing.title}` })
      steps.push({
        ...hours,
        kind: 'visit',
        label: thing.title,
        thing: thing.id,
        ...(thing.place ? { place: thing.place } : {}),
      })
      things.push({
        id: thing.id,
        title: thing.title,
        arrive: hours.from,
        leave: hours.to,
        needs: thing.minutes + stop.detour,
        stop: { detour: stop.detour },
      })
      ;[clock, done] = [leave + stop.detour / 2, along]
    }
    const end = clock + long(drive) - done
    steps.push({ ...drive, from: clockOf(clock), to: clockOf(end) })
    const late = end - minutesOf(drive.to)
    const rest = timeline
      .filter((step) => step !== drive)
      .map((step) =>
        minutesOf(step.from) < minutesOf(drive.to)
          ? step
          : { ...step, from: clockOf(minutesOf(step.from) + late), to: clockOf(minutesOf(step.to) + late) },
      )
    const last = Math.max(...[...rest, ...steps].map(({ to }) => minutesOf(to)))
    const open = things.every(({ arrive, leave }, i) => {
      const { open: from, close, last: entry } = inOrder[i].thing
      return (!from || arrive >= from) && (!close || leave <= close) && (!entry || arrive <= entry)
    })
    return { timeline: [...rest, ...steps], things, last, open }
  }
  // Setting off earlier is only free when the drive is the first thing of the day.
  const first = timeline.every((step) => step === drive || minutesOf(step.from) >= minutesOf(drive.to))
  const early = first ? [0, -60, 60, 120].filter((by) => minutesOf(drive.from) - by >= FROM) : [0]
  const tries = early.map(lay)
  const good = tries.find(({ last, open }) => last <= TO && open) ?? tries.find(({ last }) => last <= TO) ?? tries[0]
  const free = Math.max(0, TO - (good.last - good.things.reduce((n, { needs }) => n + needs, 0)))
  return {
    timeline: good.timeline,
    things: good.last <= TO ? good.things : good.things.map((item) => ({ ...item, short: { free } })),
  }
}

export interface LaidDays {
  plans: (DayPlan | null)[]
  costs: CostItem[]
  things: PlacedThing[][]
}

/**
 * The days with everything where somebody put it. `costs` are the file's for these choices, each with its day, as it
 * prices them for its own party.
 */
export function layDays(
  trip: TripOptions,
  plans: (DayPlan | null)[],
  costs: CostItem[],
  beds: (Bed | null)[],
  chosen: Record<string, string>,
  /** What the file itself has on its days for these choices, and so has priced. */
  priced: Set<string>,
): LaidDays {
  const known = new Map(tripThings(trip).map((thing) => [thing.id, thing]))
  const titleOf = (id: string) => known.get(id)?.title ?? id
  // Where the file has each: on more than one day when it is named on more than one.
  const filed = new Map<string, number[]>()
  const note = (id: string | undefined, day: number) => {
    if (id && !filed.get(id)?.includes(day)) filed.set(id, [...(filed.get(id) ?? []), day])
  }
  plans.forEach((plan, day) => plan?.timeline.forEach(({ thing }) => note(thing, day)))
  for (const { thing, day } of costs) note(thing, day ?? 0)

  // Only what moves, comes or goes. What was put where the file has it anyway stays as it is.
  const changes = new Map(
    Object.entries(trip.work.placed).filter(([id, day]) => {
      const now = filed.get(id)
      if (!now && !known.has(id)) return false
      if (day === null) return !!now
      return day < plans.length && !(now?.length === 1 && now[0] === day)
    }),
  )
  const stays = (id: string | undefined, day: number) => !id || !changes.has(id) || changes.get(id) === day
  const inOrder = (steps: TimelineStep[], day: number) =>
    [
      ...new Set([
        ...steps.flatMap(({ thing }) => thing ?? []),
        // Paid for on this day, with no hours of its own.
        ...costs.flatMap(({ thing, day: on }) => (thing && on === day ? [thing] : [])),
      ]),
    ]
      .filter((id) => stays(id, day))
      .map((id) =>
        placedOf(
          id,
          titleOf(id),
          steps.filter(({ thing }) => thing === id),
        ),
      )
  // What the file does not price is paid on the day it is on, whether it was put there or written there by hand.
  const costsAdded = (things: PlacedThing[][]) =>
    things.flatMap((list, day) =>
      list.flatMap(({ id }) => {
        const thing = priced.has(id) ? undefined : known.get(id)
        if (!thing) return []
        const { bed, stop } = bedsAround(trip, beds, day, thing)
        return costsOfThing(trip, thing, stop ? null : bed, chosen).map((item) => ({ ...item, day }))
      }),
    )
  if (!changes.size) {
    const things = plans.map((plan, day) => inOrder(plan?.timeline ?? [], day))
    return { plans, costs: [...costs, ...costsAdded(things)], things }
  }

  const comes = plans.map((): Block[] => [])
  for (const [id, day] of changes) {
    const now = filed.get(id)
    if (day === null || now?.includes(day)) continue
    const from = now?.find((other) => plans[other]?.timeline.some(({ thing }) => thing === id))
    const thing = known.get(id)
    if (from !== undefined) {
      const own = plans[from]!
      comes[day].push({
        id,
        title: titleOf(id),
        own: true,
        steps: own.timeline.filter((step) => step.thing === id),
        journeys: (own.journeys ?? []).filter((leg) => leg.thing === id),
      })
    } else if (thing) {
      const { bed } = bedsAround(trip, beds, day, thing)
      comes[day].push(newBlock(trip, thing, bed))
    }
  }

  const things: PlacedThing[][] = []
  const laid = plans.map((plan, day): DayPlan | null => {
    const before = plan?.timeline ?? []
    const kept = before.filter(({ thing }) => stays(thing, day))
    const left = new Set(before.flatMap(({ thing }) => (thing && !stays(thing, day) ? [thing] : [])))
    const here = inOrder(kept, day)
    things.push(here)
    if (!comes[day].length && !left.size) return plan
    let timeline = [...kept]
    const journeys = (plan?.journeys ?? []).filter(({ thing }) => stays(thing, day))
    // What has the fewest places to go is put down first: the file's own hours, then the longest.
    const blocks = [...comes[day]].sort(
      (a, b) => Number(b.own) - Number(a.own) || endOf(b) - startOf(b) - (endOf(a) - startOf(a)),
    )
    // Stops on the drive of the day first: everything after them gets later.
    const stops = blocks.flatMap((block) => {
      const thing = known.get(block.id)
      const { stop } = bedsAround(trip, beds, day, thing)
      return thing && stop ? [{ thing, stop }] : []
    })
    const drive = stops.length ? stopAlong(timeline, stops) : null
    if (drive) {
      timeline = drive.timeline
      here.push(...drive.things)
    }
    for (const block of blocks) {
      if (drive?.things.some(({ id }) => id === block.id)) continue
      const thing = known.get(block.id)
      const { before: morning, moving, early, late } = bedsAround(trip, beds, day, thing)
      // On a day between two areas a thing is done before leaving the first or after getting to the second.
      const fixed = kept.filter((step) => !step.thing)
      let [from, to] = [Math.min(FROM, block.own ? startOf(block) : FROM), TO + 60]
      if (fixed.length && (moving || !morning || !beds[day])) {
        if (late && !early) from = Math.max(...fixed.map((step) => minutesOf(step.to)))
        else if (early && !late) to = minutesOf(fixed[0].from)
      }
      const busy = timeline.map((step): [number, number] => [minutesOf(step.from), minutesOf(step.to)])
      const { block: put, length, short } = fitIn(block, thing, busy, from, to)
      timeline.push(...put.steps)
      journeys.push(...put.journeys)
      here.push({ ...placedOf(put.id, put.title, put.steps), needs: length, ...(short ? { short } : {}) })
    }
    here.sort((a, b) => a.arrive.localeCompare(b.arrive))
    const names = here.map(({ title }) => title)
    const title = left.size || !plan ? joined([...(plan?.bare ? [plan.bare] : []), ...names]) : undefined
    const more = comes[day].map((block) => block.title)
    return {
      ...plan,
      title: title ?? joined([plan?.title ?? '', ...more].filter(Boolean)),
      // The note was written for the day as it was.
      note: left.size ? undefined : plan?.note,
      timeline: timeline.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)),
      journeys: journeys.length ? journeys.sort((a, b) => a.depart.localeCompare(b.depart)) : undefined,
    }
  })
  return {
    plans: laid,
    things,
    costs: [
      ...costs.flatMap((item): CostItem[] => {
        const to = item.thing === undefined ? undefined : changes.get(item.thing)
        if (to === null) return []
        const days = filed.get(item.thing ?? '') ?? []
        // Named on several days, only those of one of them come along.
        if (to !== undefined && item.day !== (days.includes(to) ? to : days[0])) return []
        return [to === undefined ? item : { ...item, day: to }]
      }),
      ...costsAdded(things),
    ],
  }
}

/** What a thing the file does not price costs its own party: its rules, and getting there and back. */
export function costsOfThing(
  trip: TripOptions,
  thing: TripThing,
  bed: Bed | null,
  chosen: Record<string, string> = trip.work.chosen,
): CostItem[] {
  const tickets = ruleCosts(trip, thing.rules ?? [], 'Activities', couplesOf(trip.party), chosen)
  // Without a bed it is a stop on the way, which has no fare there and back.
  const fare = bed ? wayTo(trip, thing, bed).fare : undefined
  return [
    ...tickets.map(
      (item): CostItem => ({
        ...item,
        label: tickets.length > 1 || !item.label.includes(thing.title) ? `${thing.title} · ${item.label}` : item.label,
        thing: thing.id,
        ...(thing.ahead && item.amount ? { buy: thing.id } : {}),
      }),
    ),
    ...(fare
      ? [
          {
            category: 'Transport',
            label: `${thing.title} · there and back`,
            amount: 2 * fare * trip.party,
            basis: 'estimate' as const,
            thing: thing.id,
          },
        ]
      : []),
  ]
}

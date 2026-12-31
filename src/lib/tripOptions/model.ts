/**
 * Trip options: a trip still being decided. Decisions (which hotel, which order) each hold options, and the calendar
 * says what each day looks like and costs for the options taken (docs/trip-options.md).
 *
 * A file has two halves. Everything outside `work` is the source: written by hand, or generated from another planner by
 * `buildTripOptions` and safe to generate again. `work` is what people and agents did with it: choices, notes, added
 * options and days. Regenerating replaces the first and keeps the second.
 *
 * Pure and DOM-free: the page, the WebMCP tools and the command line (`scripts/trip-options`) share it.
 */
import { asRecord, cleanText, randomId } from '../library/model'

export const TRIP_OPTIONS_FORMAT = 'trip-options'
export const TRIP_OPTIONS_VERSION = 1
/** The file's name inside a package, whatever folder it is in. */
export const TRIP_OPTIONS_FILE = 'trip-options.json'

export const MAX_DAYS = 60
export const MAX_PARTY = 100
export const MAX_DECISIONS = 60
export const MAX_OPTIONS = 200
export const MAX_PLACES = 5000
export const MAX_THINGS = 500
export const MAX_JOURNEYS = 20_000
export const MAX_NOTES = 500
export const MAX_LOG = 300
export const MAX_NOTE_LENGTH = 2000
const TITLE = 200
const TEXT = 4000

export type LngLat = [number, number]
export type DecisionKind = 'stay' | 'transport' | 'activity' | 'order' | 'other'
export const DECISION_KINDS: readonly DecisionKind[] = ['stay', 'transport', 'activity', 'order', 'other']
export type DecisionStatus = 'open' | 'settled'
export type OptionMark = 'shortlist' | 'out'
/** `stay` is somewhere to sleep, and `sight` anything to go to that is none of the others. */
export type PlaceKind = 'sight' | 'food' | 'shop' | 'station' | 'pier' | 'stay'
export const PLACE_KINDS: readonly PlaceKind[] = ['sight', 'food', 'shop', 'station', 'pier', 'stay']
export type Vehicle = 'train' | 'bus' | 'tram' | 'boat' | 'car' | 'bike' | 'plane'
export const VEHICLES: readonly Vehicle[] = ['train', 'bus', 'tram', 'boat', 'car', 'bike', 'plane']

export interface TripLink {
  title: string
  url: string
}

export interface TripPhoto {
  /** A path inside the package, or an https address. */
  src: string
  title: string
  credit?: string
  source?: string
}

/** The currency an amount was found in, when it is not the trip's, and its rate that day as a last resort. */
export interface MoneyIn {
  currency?: string
  rate?: number
}

/** A rate kept with the trip: what one of the currency costs in the trip's. */
export interface KeptRate {
  rate: number
  date: string
  by: string
  /** Somebody typed it, so the daily rates leave it alone. */
  set?: true
}

/** Money for the whole party (`TripOptions.party`), in the trip's currency unless it says another. */
export interface CostItem extends MoneyIn {
  category: string
  label: string
  amount: number
  /** `estimate` for a guess or an allowance. Left out, the amount is a price somebody saw. */
  basis?: 'estimate'
  /**
   * How many people one of it is for: 1 a ticket or a meal, 5 a car. It decides how the amount grows with the party.
   * Left out, it is what the option of its decision sleeps, and 1 without either.
   */
  covers?: number
  /** Something to buy or reserve ahead. Costs with the same id are one purchase. */
  buy?: string
  paid?: number
  link?: string
  note?: string
  /** The decision this cost belongs to, such as the room of a stay. */
  decision?: string
  /** Day it falls on, from 0. Only read on an option's own costs. */
  day?: number
  /** The thing to do it is paid for. It goes where that goes, and is gone when that is dropped. */
  thing?: string
}

/** An amount that follows the trip: so much, for every so many of one of its facts, such as each day or each 30 days. */
export interface Quantity {
  amount: number
  /** The name of a fact (`tripFacts`): `days`, `nights`, `nights:Coast`. Left out, it is a single amount. */
  per?: string
  /** One of it does for this many of them, and a part counts as a whole: a 15-day pass on a 20-day trip is two. */
  every?: number
}

/** A price worked out from the trip, so it is right again when the days or the people change. */
export interface CostRule extends Quantity, MoneyIn {
  label: string
  /** One each when left out, one for everyone, or one for everyone but one person. */
  who?: 'each' | 'party' | 'others'
  /** With one each, how many people one is for. */
  covers?: number
  category?: string
  basis?: 'estimate'
  link?: string
}

/** Something an option should give each person: 1 GB a day, or simply a local phone number. */
export interface DecisionNeed extends Partial<Quantity> {
  id: string
  label: string
  unit?: string
  /** Good to have. An option without it still fits. */
  wish?: true
}
/** What an option gives for a need: an amount, all there is of it, or yes or no. */
export type Given = Quantity | 'unlimited' | boolean

export interface TripOption {
  id: string
  title: string
  /** What tells it from others with the same title: a room, a rate, a seller. */
  detail?: string
  /** Options that are rates of one thing share a group. */
  group?: string
  badge?: string
  summary?: string
  note?: string
  at?: LngLat
  /** For a stay, where it is when that is not where the others are: a choice between two towns. */
  area?: string
  /** Key into `places`, so its journeys to everything else are known. */
  place?: string
  links?: TripLink[]
  photos?: TripPhoto[]
  facts?: [string, string][]
  /** Cancellation terms in words, and the last date that costs nothing. */
  cancel?: string
  freeUntil?: string
  /** When the price was seen. */
  checked?: string
  booked?: boolean
  /** For a stay, how many people one of it sleeps: 1 for a pod or a dorm bed, 2 for a double. The whole party, left out. */
  sleeps?: number
  /** How many people its own costs are for, when that is not the number of the file. */
  pricedFor?: number
  /** What one of it is called: `room` when left out, or `pod`, `cabin`, `site`. */
  unit?: string
  /** Its own costs, for a trip without generated day tables or an option someone added. */
  costs?: CostItem[]
  /** Its costs as rules over the trip's facts, in place of `costs`. */
  rules?: CostRule[]
  /** What it gives, by the id of the decision's need. */
  gives?: Record<string, Given>
  /** An option the planner has no days for borrows those of this one, and brings its own `costs` or `rules`. */
  basedOn?: string
  /** What the planner that made the file calls this choice. Opaque here. */
  set?: Record<string, unknown>
}

/** Seen but not worked into the days: a name, a price and why. */
export interface ConsideredOption {
  title: string
  price?: number
  per?: string
  note?: string
  at?: LngLat
  url?: string
  photos?: TripPhoto[]
}

/** How far to trust a finding: read at the source, only reported by somebody, or still to be checked. */
export const CERTAINTIES = ['confirmed', 'reported', 'check'] as const
export type Certainty = (typeof CERTAINTIES)[number]

/** Something learned about a decision that is not a price or a fact of one option. */
export interface TripFinding {
  text: string
  sure?: Certainty
  url?: string
}

export interface AppliesWhen {
  decision: string
  options: string[]
}

export interface TripDecision {
  id: string
  title: string
  kind: DecisionKind
  question?: string
  /** First day it touches, from 0, and for a stay its nights. */
  day?: number
  nights?: number
  /** The part of the trip it is in, such as a city: the same word its places have. */
  area?: string
  status?: DecisionStatus
  /** Only matters while another decision has one of these options, or any one of several decisions. */
  appliesWhen?: AppliesWhen | AppliesWhen[]
  /** Only matters for these numbers of people, such as how two people split between two areas. */
  onlyForParty?: number[]
  deadlines?: { date: string; label: string }[]
  /** What its options are held against. */
  needs?: DecisionNeed[]
  /** The heading its costs fall under, when it is not that of its kind. */
  category?: string
  /** What research found that goes for all of its options, and where. */
  note?: string
  links?: TripLink[]
  findings?: TripFinding[]
  /** Opens in a window of its own at once, for a choice that needs room for pictures. */
  window?: true
  options: TripOption[]
  considered?: ConsideredOption[]
  /** A thing to do it only matters for: a tour of one place. Its own costs fall on the day of that thing. */
  thing?: string
}

export type StepKind = 'visit' | 'travel'

export interface TimelineStep {
  from: string
  to: string
  kind: StepKind
  label: string
  /** Key into `places`. */
  place?: string
  /** The thing to do it is part of, getting there and back included. What has none stays whatever is planned. */
  thing?: string
}

export interface DayPlan {
  title: string
  /** What the day is called when its things to do are taken off it: "Coast to town". */
  bare?: string
  note?: string
  timeline: TimelineStep[]
  /** Indexes into `journeys`, with when each leaves. */
  journeys?: { journey: number; depart: string; thing?: string }[]
  links?: TripLink[]
}

/**
 * A value that depends on some decisions: `pick` maps their options, joined by `|` in the order of `needs`, to an index
 * in `values`. Many combinations give the same day, so values are stored once.
 */
export interface Lookup<T> {
  needs: string[]
  pick: Record<string, number>
  values: T[]
}

export interface CalendarDay {
  plan?: Lookup<DayPlan>
  costs?: Record<string, Lookup<CostItem[]>>
}

export interface JourneyStep {
  mode: 'walk' | 'wait' | 'ride'
  label: string
  minutes: number
  line?: string
  colour?: string
  vehicle?: Vehicle
  /** The stations or piers of a ride: keys into `places`. */
  from?: string
  to?: string
  /** Index into `paths`. */
  path?: number
}

export interface TripJourney {
  from: string
  to: string
  minutes: number
  km?: number
  url?: string
  /** What to call this way of going, when its lines do not say it. */
  title?: string
  /** One way for one adult, in the trip's currency. */
  fare?: number
  /** When it leaves, for something that does not run every few minutes, and on which days in `note`. */
  departures?: string[]
  note?: string
  /** Only on one that somebody added here. */
  id?: string
  steps: JourneyStep[]
}

export interface TripPlace {
  name: string
  at: LngLat
  kind?: PlaceKind
  /** The part of the trip it is in, such as a city. Places and stays with the same area are weighed together. */
  area?: string
  note?: string
  url?: string
  photo?: TripPhoto
}

/** When a thing can be done. Hours are of the day itself; weekdays count from 0, Sunday. */
export interface ThingTimes {
  open?: string
  close?: string
  /** Last entry, when it is before closing. */
  last?: string
  /** When to be there if there is a choice, such as 18:00 for a bath after dinner. */
  best?: string
  closedWeekdays?: number[]
  closedDates?: string[]
  /** The only dates it happens on. */
  onlyDates?: string[]
}

/**
 * Something to do that can go on a day, move to another or be left out: a theme park, a bath, an afternoon in a
 * neighbourhood. One the file's own days have is named by their steps and costs; any other brings its price as rules.
 */
export interface TripThing extends ThingTimes {
  id: string
  title: string
  /** What it is listed under, such as "Theme park" or "Bath". */
  category: string
  /** Minutes there, without getting there. */
  minutes: number
  /** It can be seen on the drive from one night to the next. `travel` is then how far off the road it is. */
  onTheWay?: true
  /** Areas it is a day out from. Without any, it goes on every day. */
  areas?: string[]
  /** A place of the trip, or where it is. */
  place?: string
  at?: LngLat
  /** One way from where the trip sleeps in its areas, for when no journey there is known. */
  travel?: { minutes: number; fare?: number; from?: string }
  rules?: CostRule[]
  /** It has to be bought or booked before the day. */
  ahead?: true
  badge?: string
  summary?: string
  note?: string
  facts?: [string, string][]
  links?: TripLink[]
  photos?: TripPhoto[]
  findings?: TripFinding[]
  checked?: string
}

/** One of the things weighed against each other in a comparison. */
export interface ComparisonItem {
  id: string
  title: string
  badge?: string
  summary?: string
  good?: string[]
  bad?: string[]
  /** "Choose it if", "Leave it if". */
  choose?: string
  leave?: string
  /** By criterion: 1 to 5, 5 being best, and the reason in a few words. */
  scores?: Record<string, { score: number; words?: string }>
  /** The whole trip with it, by the id of a scenario. */
  scenario?: string
  facts?: [string, string][]
  at?: LngLat
  links?: TripLink[]
  photos?: TripPhoto[]
  /** It is what the plan has now. */
  planned?: true
}

/** Things to weigh by what speaks for and against them, that are not options to take: towns, or versions of a trip. */
export interface TripComparison {
  id: string
  title: string
  question?: string
  note?: string
  criteria?: { id: string; label: string }[]
  items: ComparisonItem[]
}

/** A whole other trip, priced and described but not a combination of the decisions. */
export interface TripScenario {
  id: string
  group: string
  title: string
  note?: string
  total?: number
  travelMinutes?: number
  stays?: { place: string; nights: number; name?: string; at?: LngLat }[]
  days?: string[]
  /** What the total is made of. */
  parts?: { label: string; amount: number }[]
}

/** A named set of choices, such as the plan already booked. */
export interface TripPreset {
  id: string
  title: string
  note?: string
  chosen: Record<string, string>
}

export interface TripNote {
  id: string
  at: string
  by: string
  text: string
  /** A decision id, or `decision/option`. Left out for the trip as a whole. */
  about?: string
  /** Set on a note that is something found out, and where. */
  sure?: Certainty
  url?: string
}

/** A booking somebody recorded here, over what the file says. */
export interface Booking extends MoneyIn {
  /** What it costs in all, what of that is paid, and for how many people. */
  price: number
  paid: number
  party: number
  /** Rooms booked, when it is not what that many people usually take. */
  units?: number
  at: string
  by: string
  /** The booking in the file was cancelled and its money came back. */
  cancelled?: true
}

/** A price somebody checked for one number of people. */
export interface CheckedPrice extends MoneyIn {
  amount: number
  at: string
  by: string
  link?: string
}

export interface TripWork {
  /** How many are travelling, when it is not the number the prices were checked for. */
  party?: number
  /** Who shares a room, as the size of each group: [2, 1] is a couple and a single. Couples when left out. */
  groups?: number[]
  /** By `decision/option`, or `buy/id` for a purchase. */
  bookings: Record<string, Booking>
  /** By `decision/option`, then by the number of people, or `3x3` for three people in three rooms. */
  prices: Record<string, Record<string, CheckedPrice>>
  chosen: Record<string, string>
  status: Record<string, DecisionStatus>
  marks: Record<string, Record<string, OptionMark>>
  notes: TripNote[]
  /** Decisions and options people added, kept apart from generated ones. */
  decisions: TripDecision[]
  options: Record<string, TripOption[]>
  /** Places people added, those they want to go to, and ways to travel they added. */
  places: Record<string, TripPlace>
  wants: string[]
  journeys: TripJourney[]
  /** Things to do people added, those they would like to do, and the day each was put on: null when it was dropped. */
  things: TripThing[]
  wantThings: string[]
  placed: Record<string, number | null>
  /** Headings people gave to areas. They come before those of the file. */
  areas?: AreaGroup[]
  /** By `decision/need`, how much people want of it instead of what the research took. */
  needs?: Record<string, number>
  /** Days written or rewritten by hand, by index. */
  days: Record<string, DayPlan>
  reserve?: number
  /** Exchange rates by currency, and the day the daily ones were last asked for. */
  rates?: Record<string, KeptRate>
  ratesOn?: string
  /** The currency to show everything in, when it is not the trip's. */
  show?: string
  log: { at: string; by: string; text: string }[]
}

/** A heading over areas, such as a region, an island or a country. It only groups them. */
export interface AreaGroup {
  name: string
  within: string
}

export interface TripOptions {
  format: typeof TRIP_OPTIONS_FORMAT
  version: typeof TRIP_OPTIONS_VERSION
  id: string
  title: string
  description?: string
  startDate: string
  dayCount: number
  /** How many people the prices in the file are for. */
  party: number
  currency: string
  /** A second currency for reading: `rate` of the trip's currency buys one of it. */
  exchange?: { currency: string; rate: number }
  reserve: number
  /** When prices were last looked up, and what wrote the source half. */
  checked?: string
  generator?: string
  decisions: TripDecision[]
  calendar: CalendarDay[]
  places: Record<string, TripPlace>
  journeys: TripJourney[]
  paths: LngLat[][]
  presets: TripPreset[]
  scenarios: TripScenario[]
  things: TripThing[]
  /** The headings its areas are under, where it has any. */
  areas?: AreaGroup[]
  /** It goes by car, so a distance nobody looked up is a drive. */
  byCar?: true
  comparisons: TripComparison[]
  sources: TripLink[]
  work: TripWork
}

export const emptyWork = (): TripWork => ({
  bookings: {},
  prices: {},
  chosen: {},
  status: {},
  marks: {},
  notes: [],
  decisions: [],
  options: {},
  places: {},
  wants: [],
  journeys: [],
  things: [],
  wantThings: [],
  placed: {},
  days: {},
  log: [],
})

export interface NewTrip {
  title: string
  startDate?: string
  dayCount?: number
  party?: number
  currency?: string
  byCar?: boolean
}

/** A trip with nothing decided: the blank template. */
export function createTripOptions({
  title,
  startDate = '',
  dayCount = 3,
  party = 2,
  currency = 'CAD',
  byCar,
}: NewTrip) {
  const read = readTripOptions({
    format: TRIP_OPTIONS_FORMAT,
    version: TRIP_OPTIONS_VERSION,
    id: randomId(20),
    title,
    startDate,
    dayCount,
    party,
    currency,
    byCar,
  })
  return read
}

// --- Reading untrusted values --------------------------------------------------------------------

const list = (value: unknown, limit: number): unknown[] =>
  Array.isArray(value) ? (value as unknown[]).slice(0, limit) : []
const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const inside = (value: unknown, low: number, high: number): number | undefined => {
  const number = finite(value)
  return number === undefined || number < low || number > high ? undefined : number
}
const whole = (value: unknown, low: number, high: number) => {
  const number = inside(value, low, high)
  return number === undefined ? undefined : Math.round(number)
}
const text = (value: unknown, max = TEXT) => cleanText(value, max, true) || undefined
const title = (value: unknown) => cleanText(value, TITLE)
export const isKey = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[\w.-]{1,80}$/.test(value) &&
  !['__proto__', 'constructor', 'prototype'].includes(value)
const clock = (value: unknown) =>
  typeof value === 'string' && /^([01]\d|2[0-3]|3[0-5]):[0-5]\d$/.test(value) ? value : undefined

export function readDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return undefined
  const time = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : undefined
}

export function readLngLat(value: unknown): LngLat | undefined {
  const [lng, lat] = list(value, 2)
  const at = [inside(lng, -180, 180), inside(lat, -85, 85)]
  return at[0] === undefined || at[1] === undefined ? undefined : [at[0], at[1]]
}

/** Only a web address: a file may come from anyone, and its links are offered to click. */
export function readUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 4000) return undefined
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol) ? value : undefined
  } catch {
    return undefined
  }
}

/** Drops the fields that came out undefined, so a file says only what it knows. */
function filled<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as T
}
const some = <T>(items: T[]): T[] | undefined => (items.length ? items : undefined)
const readAll = <T>(value: unknown, limit: number, read: (entry: Record<string, unknown>) => T | null): T[] =>
  list(value, limit).flatMap((entry) => {
    const record = asRecord(entry)
    const item = record && read(record)
    return item ? [item] : []
  })
function readMap<T>(value: unknown, limit: number, read: (entry: unknown, key: string) => T | undefined) {
  const out: Record<string, T> = {}
  for (const [key, entry] of Object.entries(asRecord(value) ?? {}).slice(0, limit)) {
    const item = isKey(key) ? read(entry, key) : undefined
    if (item !== undefined) out[key] = item
  }
  return out
}

const readLinks = (value: unknown, limit = 20) =>
  readAll<TripLink>(value, limit, (link) => {
    const url = readUrl(link.url)
    return url ? { title: title(link.title) || new URL(url).hostname, url } : null
  })

function readPhoto(photo: Record<string, unknown>): TripPhoto | null {
  const src = typeof photo.src === 'string' ? photo.src : ''
  const inPackage = /^[^:?#\\]+\.(jpe?g|png|webp|gif|avif)$/i.test(src) && !src.split('/').includes('..')
  if (!inPackage && !/^https:\/\//.test(src)) return null
  return filled({ src, title: title(photo.title), credit: text(photo.credit, TITLE), source: readUrl(photo.source) })
}

const readMoneyIn = (value: Record<string, unknown>): MoneyIn => ({
  currency: readCurrency(value.currency),
  rate: inside(value.rate, 1e-6, 1e6),
})

export function readCost(cost: Record<string, unknown>): CostItem | null {
  const amount = inside(cost.amount, -1e10, 1e10)
  const label = title(cost.label)
  if (amount === undefined || !label) return null
  return filled<CostItem>({
    category: title(cost.category) || 'Other',
    label,
    amount,
    ...readMoneyIn(cost),
    basis: cost.basis === 'estimate' ? 'estimate' : undefined,
    covers: whole(cost.covers, 1, MAX_PARTY),
    buy: isKey(cost.buy) ? cost.buy : undefined,
    paid: inside(cost.paid, 0, 1e10),
    link: readUrl(cost.link),
    note: text(cost.note),
    decision: isKey(cost.decision) ? cost.decision : undefined,
    day: whole(cost.day, 0, MAX_DAYS - 1),
    thing: isKey(cost.thing) ? cost.thing : undefined,
  })
}

const readFacts = (value: unknown) =>
  some(
    list(value, 20).flatMap((fact): [string, string][] => {
      const [label, words] = list(fact, 2).map((part) => cleanText(part, 500))
      return label && words ? [[label, words]] : []
    }),
  )

export function readOption(option: Record<string, unknown>): TripOption | null {
  const name = title(option.title)
  if (!isKey(option.id) || !name) return null
  return filled({
    id: option.id,
    title: name,
    detail: text(option.detail, TITLE),
    group: isKey(option.group) ? option.group : undefined,
    badge: text(option.badge, 60),
    summary: text(option.summary),
    note: text(option.note),
    at: readLngLat(option.at),
    area: text(option.area, 60),
    place: isKey(option.place) ? option.place : undefined,
    links: some(readLinks(option.links)),
    photos: some(readAll(option.photos, 30, readPhoto)),
    facts: readFacts(option.facts),
    cancel: text(option.cancel),
    freeUntil: readDate(option.freeUntil),
    checked: readDate(option.checked),
    booked: option.booked === true || undefined,
    sleeps: whole(option.sleeps, 1, MAX_PARTY),
    pricedFor: whole(option.pricedFor, 1, MAX_PARTY),
    unit: text(option.unit, 40),
    costs: some(readAll(option.costs, 40, readCost)),
    rules: some(readAll(option.rules, 20, readRule)),
    gives: ((given) => (Object.keys(given).length ? given : undefined))(readMap(option.gives, 20, readGiven)),
    basedOn: isKey(option.basedOn) ? option.basedOn : undefined,
    set: asRecord(option.set) ?? undefined,
  })
}

const readQuantity = (value: Record<string, unknown>): Quantity | undefined => {
  const amount = inside(value.amount, 0, 1e10)
  return amount === undefined
    ? undefined
    : filled<Quantity>({ amount, per: text(value.per, 80), every: inside(value.every, 1e-3, 1e6) })
}

function readRule(rule: Record<string, unknown>): CostRule | null {
  const [quantity, label] = [readQuantity(rule), title(rule.label)]
  if (!quantity || !label) return null
  return filled<CostRule>({
    label,
    ...quantity,
    ...readMoneyIn(rule),
    who: rule.who === 'party' || rule.who === 'others' ? rule.who : undefined,
    covers: whole(rule.covers, 1, MAX_PARTY),
    category: text(rule.category, TITLE),
    basis: rule.basis === 'estimate' ? 'estimate' : undefined,
    link: readUrl(rule.link),
  })
}

const readGiven = (value: unknown): Given | undefined => {
  if (value === 'unlimited' || typeof value === 'boolean') return value
  if (typeof value === 'number') return readQuantity({ amount: value })
  const record = asRecord(value)
  return record ? readQuantity(record) : undefined
}

function unique<T extends { id: string }>(items: T[], used = new Set<string>()): T[] {
  return items.filter(({ id }) => !used.has(id) && used.add(id))
}

export const MAX_FINDINGS = 40
export const readSure = (value: Record<string, unknown>): Pick<TripFinding, 'sure' | 'url'> => ({
  sure: CERTAINTIES.find((sure) => sure === value.sure),
  url: readUrl(value.url),
})

export function readDecision(decision: Record<string, unknown>): TripDecision | null {
  const name = title(decision.title)
  if (!isKey(decision.id) || !name) return null
  const when = (Array.isArray(decision.appliesWhen) ? list(decision.appliesWhen, 20) : [decision.appliesWhen]).flatMap(
    (entry): AppliesWhen[] => {
      const rule = asRecord(entry)
      return rule && isKey(rule.decision)
        ? [{ decision: rule.decision, options: list(rule.options, MAX_OPTIONS).filter(isKey) }]
        : []
    },
  )
  return filled<TripDecision>({
    id: decision.id,
    title: name,
    kind: DECISION_KINDS.find((kind) => kind === decision.kind) ?? 'other',
    question: text(decision.question),
    day: whole(decision.day, 0, MAX_DAYS - 1),
    nights: whole(decision.nights, 1, MAX_DAYS),
    area: text(decision.area, 60),
    status: decision.status === 'settled' ? 'settled' : undefined,
    appliesWhen: some(when),
    onlyForParty: some(
      list(decision.onlyForParty, 20).flatMap((entry) => {
        const people = whole(entry, 1, MAX_PARTY)
        return people ? [people] : []
      }),
    ),
    deadlines: some(
      readAll(decision.deadlines, 20, (deadline) => {
        const date = readDate(deadline.date)
        return date ? { date, label: title(deadline.label) } : null
      }),
    ),
    needs: some(
      unique(
        readAll(decision.needs, 20, (need) =>
          isKey(need.id) && title(need.label)
            ? filled<DecisionNeed>({
                id: need.id,
                label: title(need.label),
                ...readQuantity(need),
                unit: text(need.unit, 40),
                wish: need.wish === true || undefined,
              })
            : null,
        ),
      ),
    ),
    category: text(decision.category, TITLE),
    note: text(decision.note),
    links: some(readLinks(decision.links, 40)),
    findings: readFindings(decision.findings),
    thing: isKey(decision.thing) ? decision.thing : undefined,
    window: decision.window === true || undefined,
    options: unique(readAll(decision.options, MAX_OPTIONS, readOption)),
    considered: some(
      readAll(decision.considered, 60, (item) => {
        const considered = title(item.title)
        return considered
          ? filled({
              title: considered,
              price: inside(item.price, 0, 1e10),
              per: text(item.per, 60),
              note: text(item.note),
              at: readLngLat(item.at),
              url: readUrl(item.url),
              photos: some(readAll(item.photos, 30, readPhoto)),
            })
          : null
      }),
    ),
  })
}

const readFindings = (value: unknown) =>
  some(
    readAll(value, MAX_FINDINGS, (finding) => {
      const words = text(finding.text)
      return words ? filled<TripFinding>({ text: words, ...readSure(finding) }) : null
    }),
  )

const dates = (value: unknown) => some(list(value, 100).flatMap((entry) => readDate(entry) ?? []))

const readAreaGroups = (value: unknown) =>
  some(
    readAll(value, 200, (group): AreaGroup | null => {
      const [name, within] = [text(group.name, 60), text(group.within, 60)]
      return name && within ? { name, within } : null
    }),
  )

export function readThing(thing: Record<string, unknown>): TripThing | null {
  const name = title(thing.title)
  const minutes = whole(thing.minutes, 5, 24 * 60)
  if (!isKey(thing.id) || !name || !minutes) return null
  const travel = asRecord(thing.travel)
  const away = whole(travel?.minutes, 0, 24 * 60)
  return filled<TripThing>({
    id: thing.id,
    title: name,
    category: text(thing.category, 60) ?? 'Things to do',
    minutes,
    onTheWay: thing.onTheWay === true || undefined,
    areas: some(list(thing.areas, 20).flatMap((area) => text(area, 60) ?? [])),
    place: isKey(thing.place) ? thing.place : undefined,
    at: readLngLat(thing.at),
    travel:
      away === undefined
        ? undefined
        : filled({ minutes: away, fare: inside(travel?.fare, 0, 1e8), from: text(travel?.from, TITLE) }),
    open: clock(thing.open),
    close: clock(thing.close),
    last: clock(thing.last),
    best: clock(thing.best),
    closedWeekdays: some(list(thing.closedWeekdays, 7).flatMap((day) => whole(day, 0, 6) ?? [])),
    closedDates: dates(thing.closedDates),
    onlyDates: dates(thing.onlyDates),
    rules: some(readAll(thing.rules, 20, readRule)),
    ahead: thing.ahead === true || undefined,
    badge: text(thing.badge, 60),
    summary: text(thing.summary),
    note: text(thing.note),
    facts: readFacts(thing.facts),
    links: some(readLinks(thing.links)),
    photos: some(readAll(thing.photos, 30, readPhoto)),
    findings: readFindings(thing.findings),
    checked: readDate(thing.checked),
  })
}

function readComparison(value: Record<string, unknown>): TripComparison | null {
  const name = title(value.title)
  if (!isKey(value.id) || !name) return null
  const reasons = (entry: unknown) => some(list(entry, 20).flatMap((reason) => text(reason) ?? []))
  return filled<TripComparison>({
    id: value.id,
    title: name,
    question: text(value.question),
    note: text(value.note),
    criteria: some(
      unique(
        readAll(value.criteria, 12, (item) =>
          isKey(item.id) && title(item.label) ? { id: item.id, label: title(item.label) } : null,
        ),
      ),
    ),
    items: unique(
      readAll(value.items, 60, (item) =>
        isKey(item.id) && title(item.title)
          ? filled<ComparisonItem>({
              id: item.id,
              title: title(item.title),
              badge: text(item.badge, 60),
              summary: text(item.summary),
              good: reasons(item.good),
              bad: reasons(item.bad),
              choose: text(item.choose),
              leave: text(item.leave),
              scores: readMap(item.scores, 12, (entry) => {
                const given = asRecord(entry)
                const score = whole(given?.score, 1, 5)
                return given && score ? filled({ score, words: text(given.words, TITLE) }) : undefined
              }),
              scenario: isKey(item.scenario) ? item.scenario : undefined,
              facts: readFacts(item.facts),
              at: readLngLat(item.at),
              links: some(readLinks(item.links)),
              photos: some(readAll(item.photos, 30, readPhoto)),
              planned: item.planned === true || undefined,
            })
          : null,
      ),
    ),
  })
}

export function readDayPlan(value: unknown): DayPlan | undefined {
  const plan = asRecord(value)
  if (!plan) return undefined
  return filled({
    title: title(plan.title),
    bare: text(plan.bare, TITLE),
    note: text(plan.note),
    timeline: readAll<TimelineStep>(plan.timeline, 120, (step) => {
      const [from, label] = [clock(step.from), title(step.label)]
      if (!from || !label) return null
      return filled<TimelineStep>({
        from,
        to: clock(step.to) ?? from,
        kind: step.kind === 'travel' ? 'travel' : 'visit',
        label,
        place: isKey(step.place) ? step.place : undefined,
        thing: isKey(step.thing) ? step.thing : undefined,
      })
    }),
    journeys: some(
      readAll(plan.journeys, 40, (leg) => {
        const journey = whole(leg.journey, 0, 1e6)
        const depart = clock(leg.depart)
        return journey === undefined || !depart
          ? null
          : filled({ journey, depart, thing: isKey(leg.thing) ? leg.thing : undefined })
      }),
    ),
    links: some(readLinks(plan.links, 40)),
  })
}

function readLookup<T>(value: unknown, read: (entry: unknown) => T | undefined): Lookup<T> | undefined {
  const lookup = asRecord(value)
  if (!lookup) return undefined
  const values = list(lookup.values, 20_000).map(read)
  if (values.some((entry) => entry === undefined)) return undefined
  const pick: Record<string, number> = {}
  for (const [key, entry] of Object.entries(asRecord(lookup.pick) ?? {}).slice(0, 200_000)) {
    const index = whole(entry, 0, values.length - 1)
    if (index !== undefined && /^[\w.|-]*$/.test(key)) pick[key] = index
  }
  return { needs: list(lookup.needs, 12).filter(isKey), pick, values: values as T[] }
}

/** Entries under `decision/option` or `buy/id`, which a plain key cannot be. */
function readPairs<T>(value: unknown, read: (entry: Record<string, unknown>) => T | undefined): Record<string, T> {
  const out: Record<string, T> = {}
  for (const [key, entry] of Object.entries(asRecord(value) ?? {}).slice(0, 2000)) {
    const parts = key.split('/')
    const record = asRecord(entry)
    const item = parts.length === 2 && parts.every(isKey) && record ? read(record) : undefined
    if (item !== undefined) out[key] = item
  }
  return out
}

function readAmounts(value: unknown): Record<string, number> {
  return Object.fromEntries(
    Object.entries(asRecord(value) ?? {})
      .slice(0, 500)
      .flatMap(([key, entry]) => {
        const amount = inside(entry, 0, 1e10)
        return amount !== undefined && key.split('/').length === 2 && key.split('/').every(isKey) ? [[key, amount]] : []
      }),
  )
}

const signature = (entry: Record<string, unknown>) => ({
  at: text(entry.at, 40) ?? '',
  by: title(entry.by) || 'Someone',
})

export function readBooking(booking: Record<string, unknown>): Booking | undefined {
  const [price, paid] = [inside(booking.price, 0, 1e10), inside(booking.paid, 0, 1e10)]
  const party = whole(booking.party, 1, MAX_PARTY)
  if (price === undefined || paid === undefined || !party) return undefined
  return filled<Booking>({
    price: Math.max(price, paid),
    paid,
    party,
    units: whole(booking.units, 1, MAX_PARTY),
    ...readMoneyIn(booking),
    ...signature(booking),
    cancelled: booking.cancelled === true || undefined,
  })
}

const readPrices = (prices: Record<string, unknown>) =>
  readMap(prices, MAX_PARTY, (entry, people): CheckedPrice | undefined => {
    const price = asRecord(entry)
    const amount = inside(price?.amount, 0, 1e10)
    return price && amount !== undefined && /^\d{1,3}(x\d{1,3})?$/.test(people)
      ? filled<CheckedPrice>({ amount, ...readMoneyIn(price), ...signature(price), link: readUrl(price.link) })
      : undefined
  })

export function readPlace(value: unknown): TripPlace | undefined {
  const place = asRecord(value)
  const at = readLngLat(place?.at)
  const photo = asRecord(place?.photo)
  return place && at
    ? filled<TripPlace>({
        name: title(place.name),
        at,
        kind: PLACE_KINDS.find((kind) => kind === place.kind),
        area: text(place.area, 60),
        note: text(place.note),
        url: readUrl(place.url),
        photo: (photo && readPhoto(photo)) ?? undefined,
      })
    : undefined
}

export function readJourney(value: unknown): TripJourney {
  const journey = asRecord(value) ?? {}
  return filled<TripJourney>({
    from: isKey(journey.from) ? journey.from : '',
    to: isKey(journey.to) ? journey.to : '',
    minutes: inside(journey.minutes, 0, 1e5) ?? 0,
    km: inside(journey.km, 0, 1e5),
    url: readUrl(journey.url),
    title: text(journey.title, TITLE),
    fare: inside(journey.fare, 0, 1e8),
    departures: some(list(journey.departures, 200).flatMap((time) => clock(time) ?? [])),
    note: text(journey.note),
    id: isKey(journey.id) ? journey.id : undefined,
    steps: readAll<JourneyStep>(journey.steps, 80, (step) =>
      filled<JourneyStep>({
        mode: step.mode === 'walk' || step.mode === 'wait' ? step.mode : 'ride',
        label: title(step.label),
        minutes: inside(step.minutes, 0, 1e5) ?? 0,
        line: text(step.line, TITLE),
        colour: typeof step.colour === 'string' && /^#[\da-f]{6}$/i.test(step.colour) ? step.colour : undefined,
        vehicle: VEHICLES.find((vehicle) => vehicle === step.vehicle),
        from: isKey(step.from) ? step.from : undefined,
        to: isKey(step.to) ? step.to : undefined,
        path: whole(step.path, 0, 1e6),
      }),
    ),
  })
}

/** The groups that share rooms, or nothing when they do not add up to the people travelling. */
function readGroups(value: unknown, party: number): number[] | undefined {
  const groups = list(value, MAX_PARTY).map((size) => whole(size, 1, MAX_PARTY) ?? 0)
  return groups.length && groups.every(Boolean) && groups.reduce((n, size) => n + size, 0) === party
    ? groups.sort((a, b) => b - a)
    : undefined
}

function readRates(value: unknown): Record<string, KeptRate> {
  return readMap(value, 200, (entry, currency): KeptRate | undefined => {
    const kept = asRecord(entry)
    const rate = inside(kept?.rate, 1e-6, 1e6)
    return kept && rate && readCurrency(currency)
      ? filled<KeptRate>({
          rate,
          date: readDate(kept.date) ?? '',
          by: title(kept.by) || 'Someone',
          set: kept.set === true || undefined,
        })
      : undefined
  })
}

function readWork(value: unknown, filed: number, exchange: string | undefined): TripWork {
  const work = asRecord(value) ?? {}
  const party = whole(work.party, 1, MAX_PARTY)
  // A file from before there were several currencies has one rate, that of the file's second currency.
  const typed = inside(work.rate, 1e-6, 1e6)
  const old = exchange && typed ? { [exchange]: { rate: typed, date: '', by: 'You', set: true } } : {}
  const rates = readRates({ ...old, ...asRecord(work.rates) })
  return filled<TripWork>({
    party,
    groups: readGroups(work.groups, party ?? filed),
    bookings: readPairs(work.bookings, readBooking),
    prices: readPairs(work.prices, readPrices),
    chosen: readMap(work.chosen, MAX_DECISIONS, (id) => (isKey(id) ? id : undefined)),
    status: readMap(work.status, MAX_DECISIONS, (status) =>
      status === 'open' || status === 'settled' ? status : undefined,
    ),
    marks: readMap(work.marks, MAX_DECISIONS, (marks) =>
      readMap(marks, MAX_OPTIONS, (mark) => (mark === 'shortlist' || mark === 'out' ? mark : undefined)),
    ),
    notes: readAll(work.notes, MAX_NOTES, (note) => {
      const words = cleanText(note.text, MAX_NOTE_LENGTH, true)
      return words
        ? filled({
            id: isKey(note.id) ? note.id : randomId(8),
            at: text(note.at, 40) ?? '',
            by: title(note.by) || 'Someone',
            text: words,
            about: text(note.about, 170),
            ...readSure(note),
          })
        : null
    }),
    decisions: unique(readAll(work.decisions, MAX_DECISIONS, readDecision)),
    options: readMap(work.options, MAX_DECISIONS, (options) => some(unique(readAll(options, MAX_OPTIONS, readOption)))),
    places: readMap(work.places, MAX_PLACES, readPlace),
    wants: [...new Set(list(work.wants, MAX_PLACES).filter(isKey))],
    journeys: list(work.journeys, 2000)
      .map(readJourney)
      .filter(({ id, from, to }) => id && from && to),
    needs: ((needs) => (Object.keys(needs).length ? needs : undefined))(readAmounts(work.needs)),
    things: unique(readAll(work.things, MAX_THINGS, readThing)),
    wantThings: [...new Set(list(work.wantThings, MAX_THINGS).filter(isKey))],
    placed: readMap(work.placed, MAX_THINGS, (day) => (day === null ? null : whole(day, 0, MAX_DAYS - 1))),
    areas: readAreaGroups(work.areas),
    days: readMap(work.days, MAX_DAYS, readDayPlan),
    reserve: inside(work.reserve, 0, 1e10),
    rates: Object.keys(rates).length ? rates : undefined,
    ratesOn: readDate(work.ratesOn),
    show: readCurrency(work.show),
    log: readAll(list(work.log, 10_000).slice(-MAX_LOG), MAX_LOG, (entry) => ({
      at: text(entry.at, 40) ?? '',
      by: title(entry.by) || 'Someone',
      text: title(entry.text),
    })),
  })
}

/** A trip from a file or storage, checked and clamped. Throws with what is wrong when it is not one. */
export function readTripOptions(value: unknown): TripOptions {
  const file = asRecord(value)
  if (file?.format !== TRIP_OPTIONS_FORMAT) throw Error('This file is not a trip-options file.')
  if (file.version !== TRIP_OPTIONS_VERSION) throw Error('This trip-options file is from a newer version of PGMaps.')
  const name = title(file.title)
  if (!name) throw Error('This trip has no title.')
  const calendar = list(file.calendar, MAX_DAYS).map((entry): CalendarDay => {
    const day = asRecord(entry) ?? {}
    const costs = readMap(day.costs, 20, (lookup) =>
      readLookup(lookup, (items) => (Array.isArray(items) ? readAll(items, 200, readCost) : undefined)),
    )
    return filled({
      plan: readLookup(day.plan, readDayPlan),
      costs: Object.keys(costs).length ? costs : undefined,
    })
  })
  const exchange = asRecord(file.exchange)
  const party = whole(file.party, 1, MAX_PARTY) ?? 1
  const rate = inside(exchange?.rate, 1e-6, 1e6)
  return filled({
    format: TRIP_OPTIONS_FORMAT,
    version: TRIP_OPTIONS_VERSION,
    id: isKey(file.id) ? file.id : randomId(20),
    title: name,
    description: text(file.description),
    startDate: readDate(file.startDate) ?? '',
    dayCount: whole(file.dayCount, 1, MAX_DAYS) ?? Math.max(1, calendar.length),
    party,
    currency: readCurrency(file.currency) ?? 'CAD',
    exchange: exchange && rate ? { currency: readCurrency(exchange.currency) ?? 'CAD', rate } : undefined,
    reserve: inside(file.reserve, 0, 1e10) ?? 0,
    checked: readDate(file.checked),
    generator: text(file.generator, TITLE),
    decisions: unique(readAll(file.decisions, MAX_DECISIONS, readDecision)),
    calendar,
    places: readMap(file.places, MAX_PLACES, readPlace),
    // Kept one for one: a day names its journeys, and a journey its paths, by position.
    journeys: list(file.journeys, MAX_JOURNEYS).map(readJourney),
    paths: list(file.paths, MAX_JOURNEYS).map((path) =>
      list(path, 20_000).flatMap((point) => {
        const at = readLngLat(point)
        return at ? [at] : []
      }),
    ),
    presets: unique(
      readAll(file.presets, 40, (preset) =>
        isKey(preset.id) && title(preset.title)
          ? filled({
              id: preset.id,
              title: title(preset.title),
              note: text(preset.note),
              chosen: readMap(preset.chosen, MAX_DECISIONS, (id) => (isKey(id) ? id : undefined)),
            })
          : null,
      ),
    ),
    scenarios: unique(
      readAll(file.scenarios, 200, (scenario) =>
        isKey(scenario.id) && title(scenario.title)
          ? filled({
              id: scenario.id,
              group: title(scenario.group),
              title: title(scenario.title),
              note: text(scenario.note),
              total: inside(scenario.total, 0, 1e10),
              travelMinutes: inside(scenario.travelMinutes, 0, 1e6),
              stays: some(
                readAll(scenario.stays, MAX_DAYS, (stay) =>
                  title(stay.place)
                    ? filled({
                        place: title(stay.place),
                        nights: whole(stay.nights, 1, MAX_DAYS) ?? 1,
                        name: text(stay.name, TITLE),
                        at: readLngLat(stay.at),
                      })
                    : null,
                ),
              ),
              days: some(list(scenario.days, MAX_DAYS).map(title)),
              parts: some(
                readAll(scenario.parts, 20, (part) => {
                  const amount = inside(part.amount, 0, 1e10)
                  return title(part.label) && amount !== undefined ? { label: title(part.label), amount } : null
                }),
              ),
            })
          : null,
      ),
    ),
    things: unique(readAll(file.things, MAX_THINGS, readThing)),
    areas: readAreaGroups(file.areas),
    byCar: file.byCar === true || undefined,
    comparisons: unique(readAll(file.comparisons, 20, readComparison)),
    sources: readLinks(file.sources, 100),
    work: readWork(file.work, party, exchange && rate ? (readCurrency(exchange.currency) ?? 'CAD') : undefined),
  })
}

export const readCurrency = (value: unknown) =>
  typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : undefined

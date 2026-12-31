/**
 * Changes to a trip's `work`, each a new trip and a line in its log saying who did what. The page, the WebMCP tools and
 * the command line all go through these, so a person and an agent leave the same record. Pure and DOM-free.
 */
import { asRecord, cleanText, randomId } from '../library/model'
import { localDayOf } from '../localDay'
import { newKey } from './keys'
import {
  CERTAINTIES,
  MAX_DAYS,
  MAX_PARTY,
  MAX_DECISIONS,
  MAX_LOG,
  MAX_NOTES,
  MAX_NOTE_LENGTH,
  MAX_OPTIONS,
  MAX_PLACES,
  readBooking,
  readCurrency,
  readDayPlan,
  readDecision,
  readJourney,
  readOption,
  readPlace,
  readSure,
  readUrl,
  type Booking,
  type CostItem,
  type DecisionStatus,
  type LngLat,
  type OptionMark,
  type TripDecision,
  type TripOption,
  type TripOptions,
  type TripPlace,
  type TripWork,
  type Vehicle,
} from './model'
import {
  groupsOf,
  optionKey,
  partyOf,
  peopleIn,
  priceKey,
  sharingWords,
  sleepsOf,
  unitsFor,
  withSharing,
  type Sharing,
} from './party'
import { roundMoney } from './round'
import { keptIn, rateOf, type RateTable } from './currency'
import { ruleProblems } from './rules'
import { nearestArea, placeOf, tripPlaces } from './places'
import { CATEGORY, findOption, resolveTrip, tripDecisions } from './resolve'

export interface Author {
  by: string
  /** ISO time; now by default. */
  at?: string
}

export function edited(trip: TripOptions, work: Partial<TripWork>, { by, at }: Author, text: string): TripOptions {
  const entry = { at: at ?? new Date().toISOString(), by, text: text.slice(0, 200) }
  const next = { ...trip.work, ...work, log: [...trip.work.log, entry].slice(-MAX_LOG) }
  // A new choice needs its own answer, even when it came from a preset. A reservation always takes priority.
  if (next.noBooking) {
    const keep = next.noBooking.filter((key) => {
      const [id] = key.split('/')
      return (
        (id === 'buy' || next.chosen[id] === trip.work.chosen[id]) &&
        (!next.bookings[key] || next.bookings[key].cancelled)
      )
    })
    if (keep.length) next.noBooking = keep
    else delete next.noBooking
  }
  return { ...trip, work: next }
}

export const without = <T>(record: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([entry]) => entry !== key))

export function requireDecision(trip: TripOptions, id: string): TripDecision {
  const decisions = tripDecisions(trip)
  const found = decisions.find((decision) => decision.id === id)
  if (!found)
    throw Error(`No decision "${id}". Decisions: ${decisions.map((item) => item.id).join(', ') || 'none yet'}.`)
  return found
}

export function requireOption(decision: TripDecision, id: string): TripOption {
  const found = findOption(decision, id)
  if (!found)
    throw Error(
      `No option "${id}" for ${decision.id}. Options: ${decision.options.map((item) => item.id).join(', ') || 'none yet'}.`,
    )
  return found
}

export const optionName = (option: TripOption) => option.title + (option.detail ? ` · ${option.detail}` : '')

/** Takes an option, or with null leaves the decision undecided. */
export function chooseOption(trip: TripOptions, decisionId: string, optionId: string | null, author: Author) {
  const decision = requireDecision(trip, decisionId)
  if (optionId === null)
    return edited(trip, { chosen: without(trip.work.chosen, decision.id) }, author, `${decision.title}: undecided`)
  const option = requireOption(decision, optionId)
  if (trip.work.chosen[decision.id] === option.id) return trip
  const chosen = { ...trip.work.chosen, [decision.id]: option.id }
  return edited(trip, { chosen }, author, `${decision.title}: ${optionName(option)}`)
}

/** Several choices at once, checked together, so an unknown one changes nothing. */
export function chooseAll(trip: TripOptions, choices: Record<string, string>, label: string, author: Author) {
  for (const [decision, option] of Object.entries(choices)) requireOption(requireDecision(trip, decision), option)
  return edited(trip, { chosen: { ...trip.work.chosen, ...choices } }, author, label)
}

export function setStatus(trip: TripOptions, decisionId: string, status: DecisionStatus, author: Author) {
  const decision = requireDecision(trip, decisionId)
  const next = { ...trip.work.status, [decision.id]: status }
  return edited(trip, { status: next }, author, `${decision.title}: ${status === 'settled' ? 'settled' : 'reopened'}`)
}

export function markOption(
  trip: TripOptions,
  decisionId: string,
  optionId: string,
  mark: OptionMark | null,
  author: Author,
) {
  const decision = requireDecision(trip, decisionId)
  const option = requireOption(decision, optionId)
  const before = trip.work.marks[decision.id] ?? {}
  const marks = mark ? { ...before, [option.id]: mark } : without(before, option.id)
  const words = mark === 'shortlist' ? 'shortlisted' : mark === 'out' ? 'ruled out' : 'mark cleared'
  return edited(
    trip,
    { marks: { ...trip.work.marks, [decision.id]: marks } },
    author,
    `${optionName(option)}: ${words}`,
  )
}

/** `about` is a decision id or `decision/option`; left out, the note is on the trip. */
/** A note, or with `found` something found out: how sure that is, and where it was read. */
export function addNote(
  trip: TripOptions,
  text: string,
  about: string | undefined,
  author: Author,
  found: { sure?: string; url?: string } = {},
) {
  const words = cleanText(text, MAX_NOTE_LENGTH, true)
  if (!words) throw Error('Write something in the note.')
  if (trip.work.notes.length >= MAX_NOTES) throw Error(`A trip holds up to ${MAX_NOTES} notes.`)
  const { sure, url } = readSure(found)
  if (found.sure && !sure) throw Error(`How sure it is must be one of ${CERTAINTIES.join(', ')}.`)
  if (found.url && !url) throw Error('The source must be a web address.')
  let where = trip.title
  if (about) {
    const [decisionId, optionId] = about.split('/')
    const decision = requireDecision(trip, decisionId)
    where = optionId ? optionName(requireOption(decision, optionId)) : decision.title
  }
  const at = author.at ?? new Date().toISOString()
  const note = {
    id: randomId(8),
    at,
    by: author.by,
    text: words,
    ...(about ? { about } : {}),
    ...(sure ? { sure } : {}),
    ...(url ? { url } : {}),
  }
  return edited(trip, { notes: [...trip.work.notes, note] }, author, `${sure ? 'Finding' : 'Note'} on ${where}`)
}

export const removeNote = (trip: TripOptions, id: string, author: Author) =>
  edited(trip, { notes: trip.work.notes.filter((note) => note.id !== id) }, author, 'Note removed')

/** What a person or an agent gives for a new option: `price` is one cost for the whole party. */
export type OptionDraft = Partial<Omit<TripOption, 'id'>> & {
  title: string
  price?: number
  paid?: number
  currency?: string
}

/**
 * An option the file did not come with. Where days come from tables it borrows those of `basedOn`, by default the
 * option chosen now, so a hotel on the next street changes the price and not the day.
 */
export function addOption(trip: TripOptions, decisionId: string, draft: OptionDraft, author: Author) {
  const decision = requireDecision(trip, decisionId)
  if (decision.options.length >= MAX_OPTIONS) throw Error(`A decision holds up to ${MAX_OPTIONS} options.`)
  const { price, paid, currency, ...given } = draft
  const like = given.basedOn ?? trip.work.chosen[decision.id] ?? decision.options[0]?.id
  const base = like ? requireOption(decision, like) : undefined
  for (const problem of ruleProblems(trip, given.rules, given.gives)) throw Error(problem)
  const costs =
    given.costs ??
    (price === undefined
      ? undefined
      : [
          {
            category: decision.category ?? CATEGORY[decision.kind],
            label: given.title,
            amount: price,
            paid,
            ...keptIn(trip, currency),
          },
        ])
  const option = readOption({
    ...given,
    id: newKey(
      given.title,
      decision.options.map(({ id }) => id),
    ),
    costs,
    basedOn: trip.decisions.some(({ id }) => id === decision.id) ? (base?.basedOn ?? base?.id) : undefined,
    pricedFor: given.pricedFor ?? (partyOf(trip) === trip.party ? undefined : partyOf(trip)),
    checked: given.checked ?? (author.at ?? new Date().toISOString()).slice(0, 10),
  } satisfies Record<keyof TripOption, unknown> | Record<string, unknown>)
  if (!option) throw Error('An option needs a title.')
  if (!option.costs && !option.rules) throw Error('Give the option a price for the whole party, 0 when it is free.')
  const options = { ...trip.work.options, [decision.id]: [...(trip.work.options[decision.id] ?? []), option] }
  return { trip: edited(trip, { options }, author, `${decision.title}: added ${optionName(option)}`), option }
}

/** Only an added option can go; one that came with the file is ruled out instead. */
export function removeOption(trip: TripOptions, decisionId: string, optionId: string, author: Author) {
  const added = trip.work.options[decisionId]?.find(({ id }) => id === optionId)
  if (!added) throw Error('Only options added here can be removed. Rule it out instead.')
  const { chosen, marks } = trip.work
  return edited(
    trip,
    {
      options: { ...trip.work.options, [decisionId]: trip.work.options[decisionId].filter((o) => o !== added) },
      chosen: chosen[decisionId] === optionId ? without(chosen, decisionId) : chosen,
      marks: { ...marks, [decisionId]: without(marks[decisionId] ?? {}, optionId) },
      notes: trip.work.notes.filter((note) => note.about !== `${decisionId}/${optionId}`),
      bookings: without(trip.work.bookings, optionKey(decisionId, optionId)),
      prices: without(trip.work.prices, optionKey(decisionId, optionId)),
    },
    author,
    `Removed ${optionName(added)}`,
  )
}

export type DecisionDraft = Partial<Omit<TripDecision, 'id' | 'options'>> & {
  title: string
  /** The region, island or country its area is in. */
  within?: string
}

export function addDecision(trip: TripOptions, draft: DecisionDraft, author: Author) {
  const taken = tripDecisions(trip).map(({ id }) => id)
  if (taken.length >= MAX_DECISIONS) throw Error(`A trip holds up to ${MAX_DECISIONS} decisions.`)
  if (draft.day !== undefined && draft.day >= trip.dayCount) throw Error(`This trip has ${trip.dayCount} days.`)
  const decision = readDecision({ ...draft, id: newKey(draft.title, taken), options: [] })
  if (!decision) throw Error('A decision needs a title.')
  const { area } = decision
  const within = cleanText(draft.within, 60)
  const areas =
    area && within
      ? { areas: [{ name: area, within }, ...(trip.work.areas ?? []).filter(({ name }) => name !== area)] }
      : {}
  return {
    trip: edited(
      trip,
      { decisions: [...trip.work.decisions, decision], ...areas },
      author,
      `Added decision: ${decision.title}`,
    ),
    decision,
  }
}

export function removeDecision(trip: TripOptions, id: string, author: Author) {
  const added = trip.work.decisions.find((decision) => decision.id === id)
  if (!added) throw Error('Only decisions added here can be removed.')
  const { decisions, options, chosen, marks, status, notes, bookings, prices } = trip.work
  const others = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).filter(([key]) => key.split('/')[0] !== id))
  return edited(
    trip,
    {
      decisions: decisions.filter((decision) => decision !== added),
      options: without(options, id),
      chosen: without(chosen, id),
      marks: without(marks, id),
      status: without(status, id),
      noBooking: trip.work.noBooking?.filter((key) => key.split('/')[0] !== id),
      notes: notes.filter((note) => note.about?.split('/')[0] !== id),
      bookings: others(bookings),
      prices: others(prices),
    },
    author,
    `Removed decision: ${added.title}`,
  )
}

/** Writes a day by hand, or with null goes back to the day that came with the file. */
export function setDay(trip: TripOptions, index: number, plan: unknown, author: Author) {
  if (!Number.isInteger(index) || index < 0 || index >= Math.min(trip.dayCount, MAX_DAYS))
    throw Error(`Day must be from 1 to ${trip.dayCount}.`)
  if (plan === null)
    return edited(trip, { days: without(trip.work.days, String(index)) }, author, `Day ${index + 1} reset`)
  const read = asRecord(plan) && readDayPlan(plan)
  if (!read) throw Error('A day needs a title and a timeline.')
  return edited(trip, { days: { ...trip.work.days, [index]: read } }, author, `Day ${index + 1} written`)
}

export const setAssumption = (trip: TripOptions, patch: Pick<TripWork, 'reserve'>, author: Author) =>
  edited(trip, patch, author, 'Reserve changed')

// --- Currencies ----------------------------------------------------------------------------------

const today = (author: Partial<Author>) => author.at?.slice(0, 10) ?? localDayOf()

/** What one of a currency costs in the trip's, typed by hand. Null goes back to the daily rate. */
export function setRate(trip: TripOptions, currency: string, rate: number | null, author: Author) {
  if (!readCurrency(currency) || currency === trip.currency) throw Error('Name another currency, such as USD.')
  if (rate !== null && !(rate >= 1e-6 && rate <= 1e6)) throw Error('A rate is a number above 0.')
  const { [currency]: before, ...rest } = trip.work.rates ?? {}
  if (rate === null)
    // Asking again the same day fills in the daily one.
    return before?.set
      ? edited(trip, { rates: rest, ratesOn: undefined }, author, `Exchange rate of ${currency}: the daily one`)
      : trip
  const rates = { ...rest, [currency]: { rate, date: today(author), by: author.by, set: true as const } }
  return edited(trip, { rates }, author, `Exchange rate: 1 ${currency} is ${rate} ${trip.currency}`)
}

/** Shows the whole trip in a currency that has a rate. Prices stay as they were found. */
export function showIn(trip: TripOptions, currency: string, author: Author) {
  if (rateOf(trip, { currency }) === undefined)
    throw Error(`No rate for ${currency} yet. Set what 1 ${currency} costs in ${trip.currency}.`)
  const show = currency === trip.currency ? undefined : currency
  return trip.work.show === show ? trip : edited(trip, { show }, author, `Shown in ${currency}`)
}

/** Takes in daily rates. Upkeep and nobody's change, so it is not logged, and a rate typed by hand stays. */
export function takeRates(trip: TripOptions, { worth, date, by }: RateTable, on = today({})): TripOptions {
  const own = worth[trip.currency]
  if (!own) return trip
  const rates = { ...trip.work.rates }
  for (const [currency, value] of Object.entries(worth))
    if (currency !== trip.currency && !rates[currency]?.set)
      rates[currency] = { rate: Number((value / own).toPrecision(8)), date, by }
  return { ...trip, work: { ...trip.work, rates, ratesOn: on } }
}

// --- Party, bookings and prices ------------------------------------------------------------------

/**
 * Any number of people, or who shares a room as group sizes: rooms, tickets and totals follow. A number alone pairs
 * people up, unless everybody already sleeps alone, which stays so.
 */
export function setParty(trip: TripOptions, sharing: Sharing, author: Author) {
  const people = peopleIn(sharing)
  const sizes = typeof sharing === 'number' ? [sharing] : sharing
  if (!sizes.length || !sizes.every((size) => Number.isInteger(size) && size > 0) || people > MAX_PARTY)
    throw Error(`The number of people must be from 1 to ${MAX_PARTY}.`)
  if (sharing === partyOf(trip)) return trip
  const alone = typeof sharing === 'number' && trip.work.groups?.every((size) => size === 1)
  const next = withSharing(trip, alone ? Array<number>(people).fill(1) : sharing)
  if (groupsOf(next).join() === groupsOf(trip).join()) return trip
  const { party, groups } = next.work
  return edited(trip, { party, groups }, author, `Travelling: ${people}, ${sharingWords(groupsOf(next))}`)
}

/** What a booking or a price can be recorded on: an option of a decision, or `buy/id` for something bought ahead. */
function requireThing(
  trip: TripOptions,
  key: string,
): { name: string; amount: number; paid: number; /** For a stay, how many one room sleeps. */ sleeps?: number } {
  const [head, id = '', more] = key.split('/')
  if (more !== undefined || !id) throw Error('Name it as decision/option, or buy/id for a purchase.')
  const own = (now: ReturnType<typeof resolveTrip>, of: (item: CostItem) => boolean) => {
    const items = [...now.days.flatMap((day) => day.costs), ...now.other].filter(of)
    return {
      amount: items.reduce((n, item) => n + item.amount, 0),
      paid: items.reduce((n, item) => n + (item.paid ?? 0), 0),
      items,
    }
  }
  if (head === 'buy') {
    const { amount, paid, items } = own(resolveTrip(trip), (item) => item.buy === id && !item.decision)
    // Bought for something that has left the plan since.
    const { [key]: booking } = trip.work.bookings
    const thing = [...trip.things, ...trip.work.things].find((item) => item.id === id)
    if (!items.length && booking && thing) return { name: thing.title, amount: booking.price, paid: booking.paid }
    if (!items.length) throw Error(`This plan has nothing to buy called "${id}".`)
    return { name: items[0].label, amount, paid }
  }
  const decision = requireDecision(trip, head)
  const option = requireOption(decision, id)
  const taken = resolveTrip(trip, { ...trip.work.chosen, [decision.id]: option.id })
  const { amount, paid } = own(taken, (item) => item.decision === decision.id)
  return { name: optionName(option), amount, paid, ...(decision.kind === 'stay' && { sleeps: sleepsOf(trip, option) }) }
}

/** Records a reservation a person made: what it costs, what is paid of it and for how many. It books nothing itself. */
export function recordBooking(
  trip: TripOptions,
  key: string,
  {
    price,
    paid,
    party = partyOf(trip),
    currency,
  }: { price?: number; paid?: number; party?: number; /** What both amounts are in. */ currency?: string },
  author: Author,
) {
  const thing = requireThing(trip, key)
  const kept = keptIn(trip, currency)
  const cost = price ?? roundMoney(thing.amount / (kept.rate ?? 1), currency ?? trip.currency)
  // Rooms are written down only when these people take more of them than usual.
  const units = thing.sleeps && party === partyOf(trip) ? unitsFor(groupsOf(trip), thing.sleeps) : undefined
  const booking = readBooking({
    price: cost,
    paid: paid ?? cost,
    ...kept,
    party,
    units: thing.sleeps && units !== unitsFor(party, thing.sleeps) ? units : undefined,
    at: author.at ?? new Date().toISOString(),
    by: author.by,
  })
  if (!booking) throw Error('A booking needs a price, what is paid of it, and how many people it is for.')
  if (paid !== undefined && paid > cost) throw Error('More is paid than it costs. Give the full price too.')
  const bookings = { ...trip.work.bookings, [key]: booking }
  return edited(trip, { bookings }, author, `Booked: ${thing.name}`)
}

/** Takes a booking back. One that came with the file is kept as cancelled, with its money returned. */
export function cancelBooking(trip: TripOptions, key: string, author: Author) {
  const { name, amount } = requireThing(trip, key)
  const [head, id] = key.split('/')
  const inFile = head === 'buy' ? false : requireOption(requireDecision(trip, head), id).booked
  const { [key]: recorded, ...rest } = trip.work.bookings
  if (recorded?.cancelled || (!recorded && !inFile)) throw Error(`${name} is not booked.`)
  const cancelled: Booking = {
    price: amount,
    paid: 0,
    party: partyOf(trip),
    at: author.at ?? new Date().toISOString(),
    by: author.by,
    cancelled: true,
  }
  return edited(trip, { bookings: inFile ? { ...rest, [key]: cancelled } : rest }, author, `Booking cancelled: ${name}`)
}

/** Records a price somebody saw for everyone travelling now, in place of the estimate. Null forgets it. */
export function setPrice(
  trip: TripOptions,
  key: string,
  amount: number | null,
  author: Author,
  { link, party, currency }: { link?: string; party?: number; currency?: string } = {},
) {
  const { name, sleeps } = requireThing(trip, key)
  const sharing = party ?? groupsOf(trip)
  const people = priceKey(sharing, sleeps ?? 1)
  const forWhom = people.replace(/x(\d+)$/, ' in $1 rooms')
  const before = trip.work.prices[key] ?? {}
  if (amount === null) {
    const left = without(before, people)
    const prices = Object.keys(left).length ? { ...trip.work.prices, [key]: left } : without(trip.work.prices, key)
    return edited(trip, { prices }, author, `${name}: price for ${forWhom} forgotten`)
  }
  if (!Number.isFinite(amount) || amount < 0) throw Error('The price must be 0 or more.')
  if (link && !readUrl(link)) throw Error('The link must start with https:// or http://.')
  const price = {
    amount,
    ...keptIn(trip, currency),
    at: author.at ?? new Date().toISOString(),
    by: author.by,
    ...(link ? { link } : {}),
  }
  const prices = { ...trip.work.prices, [key]: { ...before, [people]: price } }
  return edited(trip, { prices }, author, `${name}: price for ${forWhom} seen`)
}

// --- Places and ways between them ----------------------------------------------------------------

export type PlaceDraft = Partial<TripPlace> & { name: string; at: LngLat }

/** A place the file did not come with. Without an area it takes that of the places round it. */
export function addPlace(trip: TripOptions, draft: PlaceDraft, author: Author) {
  const places = tripPlaces(trip)
  if (Object.keys(trip.work.places).length >= MAX_PLACES) throw Error(`A trip holds up to ${MAX_PLACES} places.`)
  if (!cleanText(draft.name, 200)) throw Error('A place needs a name.')
  const place = readPlace({ kind: 'sight', ...draft, area: draft.area || nearestArea(trip, draft.at) })
  if (!place) throw Error('A place needs a longitude from -180 to 180 and a latitude from -85 to 85.')
  const id = newKey(place.name, Object.keys(places))
  const work = { places: { ...trip.work.places, [id]: place }, wants: [...trip.work.wants, id] }
  return { trip: edited(trip, work, author, `Added place: ${place.name}`), id, place }
}

export function removePlace(trip: TripOptions, id: string, author: Author) {
  const place = trip.work.places[id]
  if (!place) throw Error('Only places added here can be removed.')
  const { places, wants, journeys } = trip.work
  return edited(
    trip,
    {
      places: without(places, id),
      wants: wants.filter((want) => want !== id),
      journeys: journeys.filter(({ from, to }) => from !== id && to !== id),
    },
    author,
    `Removed place: ${place.name}`,
  )
}

/** Whether people want to go to a place. Stays are weighed by how far they are from these. */
export function wantPlace(trip: TripOptions, id: string, wanted: boolean, author: Author) {
  const { name } = placeOf(trip, id)
  if (trip.work.wants.includes(id) === wanted) return trip
  const wants = wanted ? [...trip.work.wants, id] : trip.work.wants.filter((want) => want !== id)
  return edited(trip, { wants }, author, `${name}: ${wanted ? 'want to go' : 'no longer wanted'}`)
}

export interface WayDraft {
  from: string
  to: string
  title: string
  /** Door to door, one way, and how much of it is waiting or walking. */
  minutes: number
  wait?: number
  walk?: number
  fare?: number
  vehicle?: Vehicle
  departures?: string[]
  note?: string
  url?: string
}

/** A way of travelling the file did not come with, drawn as a straight line. */
export function addWay(trip: TripOptions, draft: WayDraft, author: Author) {
  const [from, to] = [placeOf(trip, draft.from), placeOf(trip, draft.to)]
  const { minutes, wait = 0, walk = 0, vehicle, ...rest } = draft
  if (draft.from === draft.to) throw Error('Give two different places.')
  if (!cleanText(draft.title, 200)) throw Error('Say what it is, such as Ferry.')
  if (!(minutes > 0) || !(wait >= 0) || !(walk >= 0) || wait + walk > minutes)
    throw Error('The minutes must be more than 0, waiting and walking included.')
  if (draft.fare !== undefined && !(draft.fare >= 0)) throw Error('The fare must be 0 or more.')
  if (draft.url && !readUrl(draft.url)) throw Error('The link must start with https:// or http://.')
  const step = { from: draft.from, to: draft.to, vehicle, line: draft.title }
  const journey = readJourney({
    ...rest,
    minutes,
    id: newKey(
      draft.title,
      trip.work.journeys.map(({ id }) => id ?? ''),
    ),
    steps: [
      ...(walk ? [{ mode: 'walk', label: 'Walk', minutes: walk }] : []),
      ...(wait ? [{ mode: 'wait', label: 'Wait and board', minutes: wait }] : []),
      ...(minutes > wait + walk
        ? [{ mode: 'ride', label: `${draft.title} to ${to.name}`, minutes: minutes - wait - walk, ...step }]
        : []),
    ],
  })
  const journeys = [...trip.work.journeys, journey]
  return {
    trip: edited(trip, { journeys }, author, `Added way: ${draft.title}, ${from.name} to ${to.name}`),
    id: journey.id ?? '',
  }
}

export function removeWay(trip: TripOptions, id: string, author: Author) {
  const way = trip.work.journeys.find((journey) => journey.id === id)
  if (!way) throw Error('Only ways added here can be removed.')
  const journeys = trip.work.journeys.filter((journey) => journey !== way)
  return edited(trip, { journeys }, author, `Removed way: ${way.title ?? id}`)
}

/** How much of a need each person wants, in the need's own unit: 2 GB a day instead of 1. */
export function setNeed(trip: TripOptions, decisionId: string, needId: string, amount: number, author: Author) {
  const decision = requireDecision(trip, decisionId)
  const need = decision.needs?.find(({ id }) => id === needId)
  if (need?.amount === undefined) throw Error(`${decision.title} has no amount to set called "${needId}".`)
  if (!(amount >= 0) || amount > 1e10) throw Error('The amount must be 0 or more.')
  const needs = { ...trip.work.needs, [`${decision.id}/${need.id}`]: amount }
  return edited(
    trip,
    { needs },
    author,
    `${decision.title}: ${need.label} ${amount}${need.unit ? ` ${need.unit}` : ''}`,
  )
}

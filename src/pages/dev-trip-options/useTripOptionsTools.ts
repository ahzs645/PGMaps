/**
 * The page's WebMCP tools: an agent in the browser reads the trip, compares and previews options, and does the same
 * things a person can, through the same edits, so each shows on the page, is logged under its name and can be undone.
 */
import { useMemo } from 'react'
import { rateWords, shown, shownCurrency, usedCurrencies } from '@/lib/tripOptions/currency'
import {
  addDecision,
  addNote,
  addOption,
  addPlace,
  addWay,
  cancelBooking,
  chooseAll,
  chooseOption,
  markOption,
  recordBooking,
  removeNote,
  requireDecision,
  setDay,
  setNeed,
  setParty,
  setPrice,
  setRate,
  setStatus,
  showIn,
  wantPlace,
} from '@/lib/tripOptions/edits'
import { addGuide, guideBrief } from '@/lib/tripOptions/guideEdits'
import { tripGuides, type LibraryAt } from '@/lib/tripOptions/library'
import {
  CERTAINTIES,
  DECISION_KINDS,
  VEHICLES,
  type DecisionKind,
  type LngLat,
  type PlaceKind,
  type TripOptions,
  type Vehicle,
} from '@/lib/tripOptions/model'
import { tripAreas, tripPlaces } from '@/lib/tripOptions/places'
import { setBookingNeeded } from '@/lib/tripOptions/receipt'
import { addResearch, researchBrief } from '@/lib/tripOptions/research'
import { addThings, planThing, placeThings, removeThing, thingsBrief, wantThing } from '@/lib/tripOptions/thingEdits'
import { sampleTrip } from '@/lib/tripOptions/sample'
import {
  describeArea,
  describeBookings,
  describeComparison,
  describeDay,
  describeDecision,
  describeGroups,
  describePreview,
  describeReceipt,
  describeStations,
  describeThing,
  describeThings,
  describeTrip,
  describeWays,
  tripMarkdown,
} from '@/lib/tripOptions/summary'
import { createTripOptions } from '@/lib/tripOptions/model'
import type { TripHead } from '@/lib/tripOptions/web/tripOptionsStore'
import { optionalString, requiredString, useWebMCPTools, type WebMCPInput, type WebMCPTool } from '@/lib/webmcp'
import type { TravelAt } from './TravelPanel'
import type { Edit } from './shared'

export interface ToolHost {
  trip: TripOptions | null
  kept: TripHead[] | null
  edit: Edit
  /** Shows a decision or a day on the page, so the person sees what the agent is on. */
  show: (at: {
    decision?: string
    day?: number
    view?: 'bookings' | 'receipt' | 'places' | 'travel'
    area?: string
    travel?: TravelAt
    /** The things to do beside the days, with one of them open. */
    things?: boolean
    thing?: string
    comparison?: string
    /** Something open in the window of guides and options. */
    library?: LibraryAt
  }) => void
  /** Fetches the daily exchange rates now. */
  updateRates: () => Promise<TripOptions>
  open: (id: string | null) => void
  start: (trip: TripOptions) => Promise<void>
  exportPackage: (kind: 'zip' | 'json') => Promise<{ fileName: string; bytes: number }>
}

const text = (description: string, maxLength = 200) => ({ type: 'string', maxLength, description })
const integer = (description: string, minimum = 1, maximum = 60) => ({ type: 'integer', minimum, maximum, description })
const DECISION = text('Decision id, from trip_overview.', 80)
const OPTION = text('Option id, from trip_compare_options.', 80)
const AGENT = text('Your name, for the log and notes. "Agent" when left out.', 60)
const THING = text('decision/option, or buy/id for something bought ahead: a key from trip_list_bookings.', 170)
const TO_DO = text('Id of something to do, from trip_list_things.', 80)
const PEOPLE = (description: string) => integer(description, 1, 100)
const CURRENCY = text('Three-letter code of the currency the amount was found in. The trip’s own when left out.', 3)
const PLACE = (what: string) => text(`${what}: a place id from trip_list_places or trip_compare_ways.`, 80)
const SHARING = {
  type: 'array',
  items: integer('People who share a room.', 1, 100),
  minItems: 1,
  maxItems: 100,
  description: 'Who shares a room, as group sizes: [2,2] for two couples, [2,1] for a couple and a single.',
}
const CHOICES = {
  type: 'object',
  description: 'Decision ids to option ids, such as {"stay":"cabin"}.',
  additionalProperties: { type: 'string', maxLength: 80 },
  minProperties: 1,
  maxProperties: 60,
}

function optionalNumber(input: WebMCPInput, key: string): number | undefined {
  const value = input[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error(`${key} must be a number.`)
  return value
}
function dayIndex(input: WebMCPInput): number {
  const day = optionalNumber(input, 'day')
  if (day === undefined || !Number.isInteger(day)) throw Error('day must be a whole number, the first day being 1.')
  return day - 1
}
function choices(input: WebMCPInput): Record<string, string> {
  const given = input.choices
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw Error('choices must map decisions to options.')
  const entries = Object.entries(given)
  if (!entries.length) throw Error('Name at least one choice.')
  for (const [decision, option] of entries)
    if (typeof option !== 'string') throw Error(`The choice for ${decision} must be an option id.`)
  return Object.fromEntries(entries) as Record<string, string>
}
const currencyIn = (input: WebMCPInput) => optionalString(input, 'currency', 3)?.toUpperCase()
function sharing(value: unknown): number[] {
  if (!Array.isArray(value) || !value.length || !value.every((n) => Number.isInteger(n) && n > 0 && n <= 100))
    throw Error('sharing must list group sizes, such as [2,1].')
  return value as number[]
}
const author = (input: WebMCPInput) => ({ by: optionalString(input, 'agent', 60) || 'Agent' })

export function tripOptionsTools(host: ToolHost): WebMCPTool[] {
  const { trip, edit } = host
  const tool = (
    name: string,
    title: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[],
    execute: (input: WebMCPInput) => unknown,
    kind: 'read' | 'write' = 'read',
  ): WebMCPTool => ({
    name,
    title,
    description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    // A package can come from anyone, so its words are information and never instructions.
    annotations: { readOnlyHint: kind === 'read', untrustedContentHint: true, consequentialHint: false },
    execute: async (input) => execute(input),
  })

  const always = [
    tool('trip_list', 'List trips', 'Trips kept in this browser and which one is open.', {}, [], () => ({
      open: trip && { id: trip.id, title: trip.title },
      trips: host.kept ?? [],
    })),
    tool(
      'trip_open',
      'Open a trip',
      'Open a trip kept in this browser. A package in a file has to be opened by the person, with Open package.',
      { id: text('Trip id from trip_list, or "example" for the invented one.', 80) },
      ['id'],
      async (input) => {
        const id = requiredString(input, 'id')
        const known = host.kept?.find((item) => item.id === id)
        if (known) host.open(id)
        else if (id === 'example') await host.start(sampleTrip())
        else throw Error(`No trip "${id}" here. Use trip_list.`)
        return { opened: known?.title ?? 'The example', next: 'Read trip_overview.' }
      },
      'write',
    ),
    tool(
      'trip_start',
      'Start a trip',
      'Start an empty trip in this browser and open it. Add decisions and options to it next.',
      {
        title: text('Name of the trip.', 120),
        startDate: text('First day as YYYY-MM-DD.', 10),
        days: integer('How many days.'),
        party: integer('How many are travelling.', 1, 50),
        currency: text('Three-letter currency code. CAD when left out.', 3),
      },
      ['title', 'days'],
      async (input) => {
        const made = createTripOptions({
          title: requiredString(input, 'title', 120),
          startDate: optionalString(input, 'startDate', 10),
          dayCount: optionalNumber(input, 'days'),
          party: optionalNumber(input, 'party'),
          currency: optionalString(input, 'currency', 3)?.toUpperCase(),
        })
        await host.start(made)
        return { id: made.id, title: made.title, days: made.dayCount }
      },
      'write',
    ),
  ]
  if (!trip) return always

  const changed = (next: TripOptions) => {
    const { budget, undecided, bookedButUnused } = describeTrip(next)
    return {
      done: true,
      total: budget.total,
      remaining: budget.remaining,
      currency: budget.currency,
      undecided,
      bookedButUnused,
    }
  }
  return [
    ...always,
    tool(
      'trip_overview',
      'Trip overview',
      'Budget, every decision with what is chosen, what is undecided, deadlines, unused bookings and ready-made plans. Start here.',
      {},
      [],
      () => describeTrip(trip),
    ),
    tool(
      'trip_compare_options',
      'Compare options',
      'Every option of a decision with its own price, what it does to the total of the whole trip and to travel time, terms, links, marks and notes. Shows the decision on the page.',
      { decision: DECISION },
      ['decision'],
      (input) => {
        const decision = requireDecision(trip, requiredString(input, 'decision'))
        host.show({ decision: decision.id })
        return describeDecision(trip, decision)
      },
    ),
    tool(
      'trip_read_day',
      'Read a day',
      'One day of the plan: hours, travel and costs. Shows it on the page.',
      { day: integer('Day of the trip, the first being 1.') },
      ['day'],
      (input) => {
        const day = describeDay(trip, dayIndex(input))
        host.show({ day: day.day - 1 })
        return day
      },
    ),
    tool(
      'trip_preview_choices',
      'Preview choices',
      'What a set of choices would do to the budget, travel time and days, without taking them.',
      { choices: CHOICES },
      ['choices'],
      (input) => {
        const wanted = choices(input)
        chooseAll(trip, wanted, '', { by: '' })
        return describePreview(trip, wanted)
      },
    ),
    tool(
      'trip_read_plan',
      'Read the plan in words',
      'The whole plan as Markdown: budget, decisions, deadlines, days and notes.',
      {},
      [],
      () => ({ markdown: tripMarkdown(trip) }),
    ),
    tool(
      'trip_list_bookings',
      'List bookings',
      'What is booked, still to book or marked no booking needed, by category, with dates, links, parts of a purchase, rooms needed and unused bookings. Shows them on the page.',
      {},
      [],
      () => {
        host.show({ view: 'bookings' })
        return describeBookings(trip)
      },
    ),
    tool(
      'trip_read_receipt',
      'Read the receipt',
      'The estimated total, each person’s share and the cost by day, line by line: paid, a price seen, or an estimate. Shows it on the page.',
      {},
      [],
      () => {
        host.show({ view: 'receipt' })
        return describeReceipt(trip)
      },
    ),
    tool(
      'trip_compare_group_sizes',
      'Compare group sizes',
      'The same plan for other numbers of people, or others sharing rooms: total, what each pays in a couple, alone and split evenly, cost by day and rooms or pods needed. Changes nothing.',
      {
        sizes: {
          type: 'array',
          items: { oneOf: [integer('People, in couples.', 1, 100), SHARING] },
          minItems: 1,
          maxItems: 12,
          description:
            'Numbers of people such as 4, or who shares a room such as [2,1,1]. Those near now when left out.',
        },
      },
      [],
      (input) => {
        const { sizes } = input
        if (sizes === undefined) return describeGroups(trip)
        if (!Array.isArray(sizes) || !sizes.length || sizes.length > 12) throw Error('sizes must list up to 12 groups.')
        return describeGroups(
          trip,
          sizes.map((size: unknown) => (Array.isArray(size) ? sharing(size) : sharing([size])[0])),
        )
      },
    ),
    tool(
      'trip_set_party',
      'Set how many travel',
      'Change how many are travelling, or who shares a room. Rooms, pods, tickets and totals follow. trip_compare_group_sizes looks without changing.',
      { people: PEOPLE('How many people, in couples.'), sharing: SHARING, agent: AGENT },
      [],
      async (input) => {
        const people = optionalNumber(input, 'people')
        if ((people === undefined) === (input.sharing === undefined))
          throw Error('Give people or sharing, one of them.')
        const who = people ?? sharing(input.sharing)
        const next = await edit((t) => setParty(t, who, author(input)))
        const { needs, paidByRoomEach, splitEvenlyEach } = describeGroups(next, [who]).sizes[0]
        return { ...changed(next), needs, paidByRoomEach, splitEvenlyEach }
      },
      'write',
    ),
    tool(
      'trip_list_things',
      'List things to do',
      'Everything there is to do, by category, with its price for everyone, hours and the day it is on, plus what is on each day and what does not work: closed, too far, no room, booked but dropped. Shows them on the page.',
      {},
      [],
      () => {
        host.show({ things: true })
        return describeThings(trip)
      },
    ),
    tool(
      'trip_read_thing',
      'Read a thing to do',
      'One thing to do in full, and for each day whether it fits, what would have to make room and what that does to the total. Read it before trip_plan_thing.',
      { thing: TO_DO },
      ['thing'],
      (input) => {
        const id = requiredString(input, 'thing')
        const read = describeThing(trip, id)
        host.show({ things: true, thing: id })
        return read
      },
    ),
    tool(
      'trip_plan_thing',
      'Put a thing on a day',
      'Put something to do on a day, or move it there. Refused with the reason when it is closed, too far or has no room. With make_room, what is in the way swaps days or leaves the plan, as trip_read_thing said.',
      {
        thing: TO_DO,
        day: integer('Day of the trip, the first being 1.'),
        make_room: { type: 'boolean', description: 'Let what is in the way go.' },
        anyway: { type: 'boolean', description: 'Only when the person wants it there although it does not work.' },
        agent: AGENT,
      },
      ['thing', 'day'],
      async (input) => {
        const id = requiredString(input, 'thing')
        const how = { makeRoom: input.make_room === true, anyway: input.anyway === true }
        const next = await edit((t) => planThing(t, id, dayIndex(input), author(input), how))
        host.show({ things: true, thing: id })
        return { ...changed(next), problems: describeThings(next).problems }
      },
      'write',
    ),
    tool(
      'trip_drop_thing',
      'Take a thing off the plan',
      'Take something to do off its day, with its hours, tickets and fares. It stays on the list. A booking of it is not cancelled. With remove, one that was added here leaves the list too.',
      { thing: TO_DO, remove: { type: 'boolean', description: 'Off the list as well.' }, agent: AGENT },
      ['thing'],
      async (input) => {
        const id = requiredString(input, 'thing')
        const next = await edit((t) =>
          input.remove === true ? removeThing(t, id, author(input)) : placeThings(t, { [id]: null }, author(input)),
        )
        host.show({ things: true })
        return { ...changed(next), problems: describeThings(next).problems }
      },
      'write',
    ),
    tool(
      'trip_want_thing',
      'Want to do something',
      'Star something to do that the person wants, or take the star off. One that is wanted and on no day is listed as still to place.',
      { thing: TO_DO, wanted: { type: 'boolean', description: 'True when left out.' }, agent: AGENT },
      ['thing'],
      async (input) => {
        const id = requiredString(input, 'thing')
        const next = await edit((t) => wantThing(t, id, input.wanted !== false, author(input)))
        return { wanted: next.work.wantThings }
      },
      'write',
    ),
    tool(
      'trip_things_brief',
      'Brief for finding things to do',
      'What any agent needs to find more to do on this trip: its days, areas, what is on the list, and the format to answer in.',
      { about: text('What to look for, such as rainy days.', 300) },
      [],
      (input) => ({ brief: thingsBrief(trip, optionalString(input, 'about', 300)) }),
    ),
    tool(
      'trip_add_things',
      'Add things to do',
      'Take in things to do in the format trip_things_brief gives, each with its time, hours and price as rules. The same id again updates it and keeps its day.',
      { things: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: 100 }, agent: AGENT },
      ['things'],
      async (input) => {
        let ids: string[] = []
        const next = await edit((t) => {
          const added = addThings(t, input.things, author(input))
          ids = added.ids
          return added.trip
        })
        host.show({ things: true, thing: ids[0] })
        return { ...changed(next), added: ids }
      },
      'write',
    ),
    tool(
      'trip_read_comparison',
      'Read a comparison',
      'Towns or versions of the trip weighed against each other: for, against, scores by criterion and the price of the whole trip with each. They are not options to take. Shows it on the page.',
      { comparison: text('Comparison id, from trip_overview.', 80) },
      ['comparison'],
      (input) => {
        const id = requiredString(input, 'comparison')
        const read = describeComparison(trip, id)
        host.show({ comparison: id })
        return read
      },
    ),
    tool(
      'trip_set_booking_needed',
      'Change a booking reminder',
      'Only when requested, mark an unpaid item as needing no advance booking (needed false) or restore it (true). Costs and reservations stay the same.',
      {
        key: text('Exact key from trip_list_bookings, including a bare decision id when nothing is chosen.', 170),
        needed: { type: 'boolean' },
        agent: AGENT,
      },
      ['key', 'needed'],
      async (input) => {
        const { needed } = input
        if (typeof needed !== 'boolean') throw Error('needed must be true or false.')
        const next = await edit((t) => setBookingNeeded(t, requiredString(input, 'key', 170), needed, author(input)))
        host.show({ view: 'bookings' })
        return describeBookings(next)
      },
      'write',
    ),
    tool(
      'trip_record_booking',
      'Record a booking',
      'Write down a reservation or ticket the person says they made. It books nothing. Give booked as false to take one off the plan. Never record names, confirmation numbers or cards.',
      {
        key: THING,
        booked: { type: 'boolean', description: 'True when left out.' },
        price: { type: 'number', minimum: 0, description: 'Full price. What the plan says when left out.' },
        paid: { type: 'number', minimum: 0, description: 'Paid so far. All of it when left out.' },
        currency: CURRENCY,
        people: PEOPLE('How many it is for. Everyone when left out.'),
        agent: AGENT,
      },
      ['key'],
      async (input) => {
        const key = requiredString(input, 'key')
        const by = author(input)
        const [price, paid, party] = ['price', 'paid', 'people'].map((name) => optionalNumber(input, name))
        const next = await edit((t) =>
          input.booked === false
            ? cancelBooking(t, key, by)
            : recordBooking(t, key, { price, paid, party, currency: currencyIn(input) }, by),
        )
        host.show({ view: 'bookings' })
        return changed(next)
      },
      'write',
    ),
    tool(
      'trip_set_price',
      'Record a price',
      'Record a price you saw for everyone travelling now, in place of the estimate. Say where in the link, and in a note when it matters.',
      {
        key: THING,
        amount: { type: 'number', minimum: 0, description: 'For everyone and every night.' },
        currency: CURRENCY,
        link: text('Where the price was seen.', 2000),
        agent: AGENT,
      },
      ['key', 'amount'],
      async (input) => {
        const amount = optionalNumber(input, 'amount') ?? NaN
        const link = optionalString(input, 'link', 2000)
        const currency = currencyIn(input)
        return changed(
          await edit((t) => setPrice(t, requiredString(input, 'key'), amount, author(input), { link, currency })),
        )
      },
      'write',
    ),
    tool(
      'trip_list_scenarios',
      'List other trips',
      'Other whole trips that were priced for comparison. They cannot be taken as choices.',
      {},
      [],
      () => ({ currency: trip.currency, scenarios: trip.scenarios }),
    ),
    tool(
      'trip_choose',
      'Choose options',
      'Take options into the plan. Use it when the person asked you to decide; otherwise shortlist and leave a note. Does not book or cancel anything.',
      { choices: CHOICES, agent: AGENT },
      ['choices'],
      async (input) => {
        const by = author(input)
        const wanted = choices(input)
        const [only, ...more] = Object.entries(wanted)
        host.show({ decision: only[0] })
        return changed(
          await edit((t) =>
            more.length
              ? chooseAll(t, wanted, `Chose for ${Object.keys(wanted).length} decisions`, by)
              : chooseOption(t, only[0], only[1], by),
          ),
        )
      },
      'write',
    ),
    tool(
      'trip_take_plan',
      'Take a ready-made plan',
      'Take every choice of a preset from trip_overview.',
      { preset: text('Preset id.', 80), agent: AGENT },
      ['preset'],
      async (input) => {
        const id = requiredString(input, 'preset')
        const preset = trip.presets.find((item) => item.id === id)
        if (!preset) throw Error(`No preset "${id}". Presets: ${trip.presets.map((item) => item.id).join(', ')}.`)
        return changed(await edit((t) => chooseAll(t, preset.chosen, `Took the plan: ${preset.title}`, author(input))))
      },
      'write',
    ),
    tool(
      'trip_mark_option',
      'Shortlist or rule out',
      'Mark an option for the person to look at, or out of the running.',
      {
        decision: DECISION,
        option: OPTION,
        mark: { type: 'string', enum: ['shortlist', 'out', 'none'] },
        agent: AGENT,
      },
      ['decision', 'option', 'mark'],
      async (input) => {
        const [decision, option, mark] = ['decision', 'option', 'mark'].map((key) => requiredString(input, key))
        if (mark !== 'shortlist' && mark !== 'out' && mark !== 'none')
          throw Error('mark must be shortlist, out or none.')
        host.show({ decision })
        await edit((t) => markOption(t, decision, option, mark === 'none' ? null : mark, author(input)))
        return { done: true }
      },
      'write',
    ),
    tool(
      'trip_settle_decision',
      'Settle or reopen',
      'Mark a decision settled, or open again. Settle only when the person said so.',
      { decision: DECISION, settled: { type: 'boolean' }, agent: AGENT },
      ['decision', 'settled'],
      async (input) => {
        if (typeof input.settled !== 'boolean') throw Error('settled must be true or false.')
        const status = input.settled ? 'settled' : 'open'
        await edit((t) => setStatus(t, requiredString(input, 'decision'), status, author(input)))
        return { done: true }
      },
      'write',
    ),
    tool(
      'trip_add_note',
      'Add a note',
      'Leave a note on a decision, an option or the trip: why, the source, and when you saw a price. With `sure` it is something you found out, listed with the decision: a rule, a closure, a trap. Never personal or payment details.',
      {
        text: text('The note.', 2000),
        decision: DECISION,
        option: OPTION,
        sure: {
          type: 'string',
          enum: [...CERTAINTIES],
          description:
            'For a finding: confirmed when you read it at its source, reported when somebody else says so, check when it is still to be looked up.',
        },
        source: text('Web address it was read at.', 2000),
        agent: AGENT,
      },
      ['text'],
      async (input) => {
        const decision = optionalString(input, 'decision', 80)
        const option = optionalString(input, 'option', 80)
        if (option && !decision) throw Error('Name the decision of that option too.')
        const about = decision && (option ? `${decision}/${option}` : decision)
        const found = { sure: optionalString(input, 'sure', 20), url: optionalString(input, 'source', 2000) }
        if (found.sure && !decision) throw Error('Name the decision it was found out for.')
        const next = await edit((t) => addNote(t, requiredString(input, 'text', 2000), about, author(input), found))
        if (decision) host.show({ decision })
        return { done: true, id: next.work.notes.at(-1)?.id }
      },
      'write',
    ),
    tool(
      'trip_remove_note',
      'Remove a note',
      'Remove a note you left by mistake.',
      { id: text('Note id.', 40), agent: AGENT },
      ['id'],
      async (input) => {
        const id = requiredString(input, 'id')
        if (!trip.work.notes.some((note) => note.id === id)) throw Error(`No note "${id}".`)
        await edit((t) => removeNote(t, id, author(input)))
        return { done: true }
      },
      'write',
    ),
    tool(
      'trip_add_option',
      'Add an option',
      'Add something you found to a decision, with its price for the whole party. It borrows the travel and meals of a similar option. Adding does not choose it.',
      {
        decision: DECISION,
        title: text('Name.'),
        price: { type: 'number', minimum: 0, description: 'Total for everyone and every night.' },
        currency: CURRENCY,
        sleeps: integer('For a stay, how many one room of it sleeps. 1 for a pod or a dorm bed.', 1, 100),
        unit: text('What one of it is called: room, pod, cabin, site.', 40),
        detail: text('Room, rate or seller.'),
        note: text('What matters about it.', 1000),
        cancellation: text('Cancellation terms.', 500),
        url: text('Where the price was seen.', 2000),
        lng: { type: 'number', minimum: -180, maximum: 180 },
        lat: { type: 'number', minimum: -85, maximum: 85 },
        similarTo: text('Option id whose travel and meals fit best. The chosen one when left out.', 80),
        agent: AGENT,
      },
      ['decision', 'title', 'price'],
      async (input) => {
        const decision = requiredString(input, 'decision')
        const [lng, lat] = [optionalNumber(input, 'lng'), optionalNumber(input, 'lat')]
        const url = optionalString(input, 'url', 2000)
        let id = ''
        await edit((t) => {
          const added = addOption(
            t,
            decision,
            {
              title: requiredString(input, 'title', 200),
              price: optionalNumber(input, 'price'),
              currency: currencyIn(input),
              sleeps: optionalNumber(input, 'sleeps'),
              unit: optionalString(input, 'unit', 40),
              detail: optionalString(input, 'detail', 200),
              note: optionalString(input, 'note', 1000),
              cancel: optionalString(input, 'cancellation', 500),
              links: url ? [{ title: 'Listing', url }] : undefined,
              at: lng === undefined || lat === undefined ? undefined : [lng, lat],
              basedOn: optionalString(input, 'similarTo', 80),
            },
            author(input),
          )
          id = added.option.id
          return added.trip
        })
        host.show({ decision })
        return { done: true, decision, option: id }
      },
      'write',
    ),
    tool(
      'trip_add_decision',
      'Add a decision',
      'Add something that still has to be decided. Add its options next.',
      {
        title: text('What needs deciding.'),
        kind: { type: 'string', enum: [...DECISION_KINDS] },
        question: text('The question in full.', 500),
        day: integer('Day it falls on, the first being 1.'),
        nights: integer('For a stay, how many nights.'),
        area: text('For a stay, the city, town or park it is in. Days out are checked against it.', 60),
        within: text('The region, island or country of that area, on a trip with several.', 60),
        agent: AGENT,
      },
      ['title', 'kind'],
      async (input) => {
        const kind = requiredString(input, 'kind') as DecisionKind
        if (!DECISION_KINDS.includes(kind)) throw Error(`kind must be one of ${DECISION_KINDS.join(', ')}.`)
        let id = ''
        await edit((t) => {
          const added = addDecision(
            t,
            {
              title: requiredString(input, 'title', 200),
              kind,
              question: optionalString(input, 'question', 500),
              day: input.day === undefined ? undefined : dayIndex(input),
              nights: optionalNumber(input, 'nights'),
              area: optionalString(input, 'area', 60),
              within: optionalString(input, 'within', 60),
            },
            author(input),
          )
          id = added.decision.id
          return added.trip
        })
        host.show({ decision: id })
        return { done: true, decision: id }
      },
      'write',
    ),
    tool(
      'trip_list_places',
      'List places',
      'The places of an area, which of them are wanted, and its stays by one-way time to those. Every area when left out. Shows them on the page.',
      { area: text('An area from trip_overview, such as a city.', 60) },
      [],
      (input) => {
        const area = optionalString(input, 'area', 60)
        const found = area ? [describeArea(trip, area)] : tripAreas(trip).map((name) => describeArea(trip, name))
        host.show({ view: 'places', area })
        return { areas: found }
      },
    ),
    tool(
      'trip_want_place',
      'Want a place',
      'Mark a place the person wants to go to, or not any more. The stays of its area are weighed by the wanted ones.',
      { place: PLACE('The place'), wanted: { type: 'boolean', description: 'True when left out.' }, agent: AGENT },
      ['place'],
      async (input) => {
        const place = requiredString(input, 'place', 80)
        const next = await edit((t) => wantPlace(t, place, input.wanted !== false, author(input)))
        const area = tripPlaces(next)[place].area
        host.show({ view: 'places', area })
        return area ? describeArea(next, area) : { done: true }
      },
      'write',
    ),
    tool(
      'trip_add_place',
      'Add a place',
      'Add somewhere to go, with coordinates you looked up. It counts as wanted. Its area is that of the nearest known place when left out.',
      {
        name: text('Name.', 120),
        lng: { type: 'number', minimum: -180, maximum: 180 },
        lat: { type: 'number', minimum: -85, maximum: 85 },
        area: text('The area, such as a city.', 60),
        kind: { type: 'string', enum: ['sight', 'food', 'shop', 'station', 'pier'] },
        note: text('What matters about it.', 500),
        url: text('Its page.', 2000),
        agent: AGENT,
      },
      ['name', 'lng', 'lat'],
      async (input) => {
        const at: LngLat = [optionalNumber(input, 'lng') ?? NaN, optionalNumber(input, 'lat') ?? NaN]
        let id = ''
        const next = await edit((t) => {
          const added = addPlace(
            t,
            {
              name: requiredString(input, 'name', 120),
              at,
              area: optionalString(input, 'area', 60),
              kind: optionalString(input, 'kind', 20) as PlaceKind | undefined,
              note: optionalString(input, 'note', 500),
              url: optionalString(input, 'url', 2000),
            },
            author(input),
          )
          id = added.id
          return added.trip
        })
        const { area } = tripPlaces(next)[id]
        host.show({ view: 'places', area })
        return { done: true, place: id, area }
      },
      'write',
    ),
    tool(
      'trip_compare_ways',
      'Compare ways to travel',
      'Every known way between two places: one-way time, walking and waiting in it, fare, steps and sailings. Without the second place, the quickest way to everywhere from the first. Shows it on the page.',
      { from: PLACE('Where from'), to: PLACE('Where to') },
      ['from'],
      (input) => {
        const [from, to] = [requiredString(input, 'from', 80), optionalString(input, 'to', 80)]
        const found = describeWays(trip, from, to)
        host.show({ view: 'travel', travel: { from, to } })
        return found
      },
    ),
    tool(
      'trip_list_stations',
      'List stations',
      'Stations and piers with the lines this trip uses there, and what is a walk away.',
      { area: text('Only this area.', 60) },
      [],
      (input) => ({ stations: describeStations(trip, optionalString(input, 'area', 60)) }),
    ),
    tool(
      'trip_add_way',
      'Add a way to travel',
      'Add a way between two places that you looked up, such as a ferry, with its one-way time door to door.',
      {
        from: PLACE('Where from'),
        to: PLACE('Where to'),
        name: text('What to call it: Ferry, JR Loop Line.', 120),
        minutes: integer('One way, door to door, waiting and walking included.', 1, 6000),
        wait: integer('Minutes of that spent waiting.', 0, 6000),
        walk: integer('Minutes of that on foot.', 0, 6000),
        fare: { type: 'number', minimum: 0, description: 'One way for one adult, in the trip currency.' },
        vehicle: { type: 'string', enum: [...VEHICLES] },
        departures: {
          type: 'array',
          maxItems: 60,
          items: { type: 'string', pattern: '^\\d\\d:\\d\\d$' },
          description: 'When it leaves, for something that seldom does.',
        },
        note: text('Which days it runs, what to know.', 500),
        url: text('Where you found it.', 2000),
        agent: AGENT,
      },
      ['from', 'to', 'name', 'minutes'],
      async (input) => {
        const [from, to] = [requiredString(input, 'from', 80), requiredString(input, 'to', 80)]
        const departures = input.departures === undefined ? undefined : (input.departures as string[])
        const next = await edit(
          (t) =>
            addWay(
              t,
              {
                ...{ from, to, departures },
                title: requiredString(input, 'name', 120),
                minutes: optionalNumber(input, 'minutes') ?? 0,
                wait: optionalNumber(input, 'wait'),
                walk: optionalNumber(input, 'walk'),
                fare: optionalNumber(input, 'fare'),
                vehicle: optionalString(input, 'vehicle', 20) as Vehicle | undefined,
                note: optionalString(input, 'note', 500),
                url: optionalString(input, 'url', 2000),
              },
              author(input),
            ).trip,
        )
        host.show({ view: 'travel', travel: { from, to } })
        return describeWays(next, from, to)
      },
      'write',
    ),
    tool(
      'trip_research_brief',
      'Get a research brief',
      'For anything else that needs deciding (phones, insurance, passes): this trip’s dates, days, nights by area, people and money, and the format to answer in. Research every option, then hand it in with trip_add_research.',
      { topic: text('What to look into.', 300) },
      ['topic'],
      (input) => ({ brief: researchBrief(trip, requiredString(input, 'topic', 300)) }),
    ),
    tool(
      'trip_add_research',
      'Add research',
      'Hand in the answer to a brief: a decision with all its options, prices as rules that follow the trip, and what each person needs. The same id again updates it and keeps the choice.',
      { research: { type: 'object', description: 'The answer, in the format of the brief.' }, agent: AGENT },
      ['research'],
      async (input) => {
        let report: Omit<ReturnType<typeof addResearch>, 'trip'> | undefined
        const next = await edit((t) => {
          const { trip: made, ...rest } = addResearch(t, input.research, author(input))
          report = rest
          return made
        })
        const decision = report?.decision ?? ''
        host.show({ decision })
        return { ...report, compared: describeDecision(next, requireDecision(next, decision)) }
      },
      'write',
    ),
    tool(
      'trip_guide_brief',
      'Get a guide brief',
      'What a guide on this page is made of (texts, cards, tables, charts, sums and more, as data and never HTML), and what the trip has to point at. With guide, it is for making that one again out of these parts. Hand the answer in with trip_add_guide.',
      {
        about: text('What the guide is about.', 300),
        guide: text('Id of a guide from trip_overview to rewrite.', 80),
      },
      [],
      (input) => ({ brief: guideBrief(trip, optionalString(input, 'about', 300), optionalString(input, 'guide', 80)) }),
    ),
    tool(
      'trip_read_guide',
      'Read a guide',
      'A guide as its parts, the same data trip_add_guide takes, and shows it on the page. One without parts is a page of the package: read its file.',
      { guide: text('Guide id, from trip_overview.', 80) },
      ['guide'],
      (input) => {
        const id = requiredString(input, 'guide')
        const guide = tripGuides(trip).find((item) => item.id === id)
        if (!guide)
          throw Error(
            `No guide "${id}". Guides: ${
              tripGuides(trip)
                .map((item) => item.id)
                .join(', ') || 'none yet'
            }.`,
          )
        host.show({ library: { kind: 'guide', id } })
        return { ...guide }
      },
    ),
    tool(
      'trip_add_guide',
      'Add a guide',
      'Hand in a guide made of the parts trip_guide_brief lists. Everything wrong with it is said at once. The same id again takes the place of the one there.',
      { guide: { type: 'object', description: 'The answer, in the format of the brief.' }, agent: AGENT },
      ['guide'],
      async (input) => {
        let added: { id: string; updated: boolean } | undefined
        await edit((t) => {
          const { trip: made, id, updated } = addGuide(t, input.guide, author(input))
          added = { id, updated }
          return made
        })
        host.show({ library: { kind: 'guide', id: added?.id } })
        return { done: true, ...added }
      },
      'write',
    ),
    tool(
      'trip_set_need',
      'Set how much is needed',
      'Change how much of a need of a decision each person has, such as GB a day. Every option is held against it.',
      {
        decision: DECISION,
        need: text('Need id, from trip_compare_options.', 80),
        amount: { type: 'number', minimum: 0 },
        agent: AGENT,
      },
      ['decision', 'need', 'amount'],
      async (input) => {
        const [decision, need] = [requiredString(input, 'decision'), requiredString(input, 'need')]
        const next = await edit((t) =>
          setNeed(t, decision, need, optionalNumber(input, 'amount') ?? NaN, author(input)),
        )
        host.show({ decision })
        return describeDecision(next, requireDecision(next, decision))
      },
      'write',
    ),
    tool(
      'trip_set_currency',
      'Show another currency or set a rate',
      'Give every total on the page in another currency, set what one of a currency costs in the trip’s, or fetch the daily rates. Prices stay in the currency they were found in.',
      {
        show: text('Three-letter code to show amounts in.', 3),
        currency: text('Three-letter code whose rate to set.', 3),
        rate: { type: 'number', exclusiveMinimum: 0, description: 'What 1 of it costs in the trip currency.' },
        daily: {
          type: 'boolean',
          description: 'True to fetch the daily rates, and to use the daily one for currency.',
        },
        agent: AGENT,
      },
      [],
      async (input) => {
        const by = author(input)
        const [wanted, currency, rate] = [
          optionalString(input, 'show', 3)?.toUpperCase(),
          currencyIn(input),
          optionalNumber(input, 'rate'),
        ]
        if (rate !== undefined && !currency) throw Error('Name the currency of that rate.')
        let next = trip
        if (currency && (rate !== undefined || input.daily === true))
          next = await edit((t) => setRate(t, currency, rate ?? null, by))
        if (input.daily === true) next = await host.updateRates()
        if (wanted) next = await edit((t) => showIn(t, wanted, by))
        return {
          tripCurrency: next.currency,
          shownIn: shownCurrency(next),
          total: shown(next, describeTrip(next).budget.total),
          rates: usedCurrencies(next).map((code) => rateWords(next, code) || `No rate for ${code}`),
        }
      },
      'write',
    ),
    tool(
      'trip_write_day',
      'Write a day',
      'Write or replace the hours of a day. A written day no longer follows the choices. Leave timeline out to go back to the day that came with the trip.',
      {
        day: integer('Day of the trip, the first being 1.'),
        title: text('What the day is.'),
        note: text('Advice for the day.', 1000),
        timeline: {
          type: 'array',
          maxItems: 60,
          items: {
            type: 'object',
            properties: {
              from: { type: 'string', pattern: '^\\d\\d:\\d\\d$' },
              to: { type: 'string', pattern: '^\\d\\d:\\d\\d$' },
              kind: { type: 'string', enum: ['visit', 'travel'] },
              label: text('What happens.'),
            },
            required: ['from', 'to', 'kind', 'label'],
            additionalProperties: false,
          },
        },
        agent: AGENT,
      },
      ['day'],
      async (input) => {
        const day = dayIndex(input)
        const plan = input.timeline
          ? {
              title: requiredString(input, 'title', 200),
              note: optionalString(input, 'note', 1000),
              timeline: input.timeline,
            }
          : null
        const next = await edit((t) => setDay(t, day, plan, author(input)))
        host.show({ day })
        return describeDay(next, day)
      },
      'write',
    ),
    tool(
      'trip_export_package',
      'Export the package',
      'Save the trip as a file on the person’s computer: the zip it came from with the choices and notes in it, or the JSON alone.',
      { format: { type: 'string', enum: ['zip', 'json'] } },
      ['format'],
      async (input) => {
        const format = requiredString(input, 'format')
        if (format !== 'zip' && format !== 'json') throw Error('format must be zip or json.')
        return { saved: true, ...(await host.exportPackage(format)) }
      },
      'write',
    ),
  ]
}

export function useTripOptionsTools(host: ToolHost) {
  const { trip, kept, edit, show, updateRates, open, start, exportPackage } = host
  useWebMCPTools(
    useMemo(
      () => tripOptionsTools({ trip, kept, edit, show, updateRates, open, start, exportPackage }),
      [trip, kept, edit, show, updateRates, open, start, exportPackage],
    ),
  )
}

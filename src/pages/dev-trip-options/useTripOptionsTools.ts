/**
 * The page's WebMCP tools: an agent in the browser reads the trip, compares and previews options, and does the same
 * things a person can, through the same edits, so each shows on the page, is logged under its name and can be undone.
 */
import { useMemo } from 'react'
import {
  addDecision,
  addNote,
  addOption,
  cancelBooking,
  chooseAll,
  chooseOption,
  markOption,
  recordBooking,
  removeNote,
  requireDecision,
  setDay,
  setParty,
  setPrice,
  setStatus,
} from '@/lib/tripOptions/edits'
import { DECISION_KINDS, type DecisionKind, type TripOptions } from '@/lib/tripOptions/model'
import { sampleTrip } from '@/lib/tripOptions/sample'
import {
  describeBookings,
  describeDay,
  describeDecision,
  describeGroups,
  describePreview,
  describeReceipt,
  describeTrip,
  tripMarkdown,
} from '@/lib/tripOptions/summary'
import { createTripOptions } from '@/lib/tripOptions/model'
import type { TripHead } from '@/lib/tripOptions/web/tripOptionsStore'
import { optionalString, requiredString, useWebMCPTools, type WebMCPInput, type WebMCPTool } from '@/lib/webmcp'
import type { Edit } from './shared'

export interface ToolHost {
  trip: TripOptions | null
  kept: TripHead[] | null
  edit: Edit
  /** Shows a decision or a day on the page, so the person sees what the agent is on. */
  show: (at: { decision?: string; day?: number; view?: 'bookings' | 'receipt' }) => void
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
const PEOPLE = (description: string) => integer(description, 1, 100)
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
      'What is booked, what is still to book, how many rooms or pods each stay takes for everyone travelling, and bookings the plan does not use. Shows them on the page.',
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
      'The same plan for other numbers of people: total, share, cost by day and rooms or pods needed. Changes nothing.',
      {
        sizes: {
          type: 'array',
          items: { type: 'integer', minimum: 1, maximum: 100 },
          minItems: 1,
          maxItems: 12,
          description: 'Numbers of people. The sizes round the one now when left out.',
        },
      },
      [],
      (input) => {
        const { sizes } = input
        if (sizes === undefined) return describeGroups(trip)
        if (
          !Array.isArray(sizes) ||
          !sizes.length ||
          sizes.length > 12 ||
          !sizes.every((n) => Number.isInteger(n) && n > 0 && n <= 100)
        )
          throw Error('sizes must be up to 12 whole numbers from 1 to 100.')
        return describeGroups(trip, sizes as number[])
      },
    ),
    tool(
      'trip_set_party',
      'Set how many travel',
      'Change how many are travelling. Rooms, pods, tickets and totals follow. trip_compare_group_sizes looks without changing.',
      { people: PEOPLE('How many people.'), agent: AGENT },
      ['people'],
      async (input) => {
        const people = optionalNumber(input, 'people') ?? 0
        const next = await edit((t) => setParty(t, people, author(input)))
        return { ...changed(next), needs: describeGroups(next, [people]).sizes[0].needs }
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
        people: PEOPLE('How many it is for. Everyone when left out.'),
        agent: AGENT,
      },
      ['key'],
      async (input) => {
        const key = requiredString(input, 'key')
        const by = author(input)
        const [price, paid, party] = ['price', 'paid', 'people'].map((name) => optionalNumber(input, name))
        const next = await edit((t) =>
          input.booked === false ? cancelBooking(t, key, by) : recordBooking(t, key, { price, paid, party }, by),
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
        amount: { type: 'number', minimum: 0, description: 'For everyone and every night, in the trip currency.' },
        link: text('Where the price was seen.', 2000),
        agent: AGENT,
      },
      ['key', 'amount'],
      async (input) => {
        const amount = optionalNumber(input, 'amount') ?? NaN
        const link = optionalString(input, 'link', 2000)
        return changed(await edit((t) => setPrice(t, requiredString(input, 'key'), amount, author(input), { link })))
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
      'Leave a note on a decision, an option or the trip: why, the source, and when you saw a price. Never personal or payment details.',
      { text: text('The note.', 2000), decision: DECISION, option: OPTION, agent: AGENT },
      ['text'],
      async (input) => {
        const decision = optionalString(input, 'decision', 80)
        const option = optionalString(input, 'option', 80)
        if (option && !decision) throw Error('Name the decision of that option too.')
        const about = decision && (option ? `${decision}/${option}` : decision)
        const next = await edit((t) => addNote(t, requiredString(input, 'text', 2000), about, author(input)))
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
        price: { type: 'number', minimum: 0, description: 'Total for everyone and every night, in the trip currency.' },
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
  const { trip, kept, edit, show, open, start, exportPackage } = host
  useWebMCPTools(
    useMemo(
      () => tripOptionsTools({ trip, kept, edit, show, open, start, exportPackage }),
      [trip, kept, edit, show, open, start, exportPackage],
    ),
  )
}

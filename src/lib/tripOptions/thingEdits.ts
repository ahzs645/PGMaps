/** Changes to the things to do and the days they are on, each logged like every other edit. Pure and DOM-free. */
import { asRecord, cleanText } from '../library/model'
import { tripCurrencies } from './currency'
import { edited, without, type Author } from './edits'
import { shortDate } from './format'
import { newKey } from './keys'
import { MAX_THINGS, isKey, readThing, type TripOptions, type TripPlace, type TripThing } from './model'
import { partyOf } from './party'
import { nearestArea, tripAreas, tripPlaces } from './places'
import { resolveTrip, tripDate } from './resolve'
import { ruleProblems } from './rules'
import { dayChoices, tidyPlaced } from './thingChecks'
import { findThing, tripThings } from './things'

export function requireThing(trip: TripOptions, id: string): TripThing {
  const thing = findThing(trip, id)
  if (!thing)
    throw Error(
      `No thing to do "${id}". Things: ${
        tripThings(trip)
          .map((item) => item.id)
          .join(', ') || 'none yet'
      }.`,
    )
  return thing
}

const dayWords = (trip: TripOptions, day: number | null) =>
  day === null ? 'off the plan' : `on ${shortDate(tripDate(trip, day)) || `day ${day + 1}`}`

/** Puts things on days, or with null takes them off. All at once, so a swap is one change to undo. */
export function placeThings(trip: TripOptions, placed: Record<string, number | null>, author: Author): TripOptions {
  const words = Object.entries(placed).map(([id, day]) => {
    const thing = requireThing(trip, id)
    if (day !== null && (!Number.isInteger(day) || day < 0 || day >= trip.dayCount))
      throw Error(`Day must be from 1 to ${trip.dayCount}.`)
    return `${thing.title} ${dayWords(trip, day)}`
  })
  const next = tidyPlaced(trip, { ...trip.work.placed, ...placed })
  return edited(trip, { placed: next }, author, words.join(', '))
}

/** Every day as the file has it again. Things people added stay on the list. */
export const resetPlaced = (trip: TripOptions, author: Author) =>
  edited(trip, { placed: {} }, author, 'Things to do back on their first days')

export function wantThing(trip: TripOptions, id: string, wanted: boolean, author: Author) {
  const { title } = requireThing(trip, id)
  if (trip.work.wantThings.includes(id) === wanted) return trip
  const wantThings = wanted ? [...trip.work.wantThings, id] : trip.work.wantThings.filter((other) => other !== id)
  return edited(trip, { wantThings }, author, `${title}: ${wanted ? 'want to do' : 'no longer wanted'}`)
}

export function removeThing(trip: TripOptions, id: string, author: Author) {
  const thing = trip.work.things.find((item) => item.id === id)
  if (!thing) throw Error('Only things added here can be removed. Take it off its day instead.')
  const { things, wantThings, placed } = trip.work
  return edited(
    trip,
    {
      things: things.filter((item) => item !== thing),
      wantThings: wantThings.filter((other) => other !== id),
      placed: without(placed, id),
    },
    author,
    `Removed: ${thing.title}`,
  )
}

export const THINGS_FORMAT = 'trip-things'
export const isThingsFile = (value: unknown) => asRecord(value)?.format === THINGS_FORMAT

/**
 * Reads things to do for this trip, from a file or a list, and says everything that is wrong with them at once. One with
 * only a point gets a place there, so the map and the times to it know where it is.
 */
export function readThings(trip: TripOptions, value: unknown) {
  const file = asRecord(value)
  const given: unknown[] = Array.isArray(value) ? (value as unknown[]) : Array.isArray(file?.things) ? file.things : []
  if (!given.length) throw Error(`Give a list: {"format": "${THINGS_FORMAT}", "things": […]}.`)
  const problems: string[] = []
  const inFile = new Set(trip.things.map(({ id }) => id))
  const things = new Map<string, TripThing>()
  const places: Record<string, TripPlace> = {}
  const known = tripPlaces(trip)
  const areas = tripAreas(trip)
  given.forEach((entry, index) => {
    const raw = asRecord(entry) ?? {}
    const label = cleanText(raw.title, 80) || `Thing ${index + 1}`
    const wrong = (words: string) => problems.push(`${label}: ${words}`)
    const id = isKey(raw.id) ? raw.id : newKey(label, [...tripThings(trip).map((thing) => thing.id), ...things.keys()])
    const thing = readThing({ checked: file?.checked, ...raw, id })
    if (!thing) return wrong('it needs a title and minutes, how long you stay there.')
    if (inFile.has(id)) return wrong(`the trip has "${id}" already. Give it another id.`)
    if (Array.isArray(raw.rules) && raw.rules.length !== (thing.rules?.length ?? 0))
      wrong('each rule needs a label and an amount from 0.')
    for (const problem of ruleProblems(trip, thing.rules)) wrong(problem)
    if (thing.place && !Object.hasOwn(known, thing.place)) wrong(`there is no place "${thing.place}". Give at instead.`)
    for (const key of ['open', 'close', 'last', 'best'] as const)
      if (raw[key] !== undefined && !thing[key]) wrong(`${key} must be a time such as 09:30.`)
    const area = thing.areas?.length || thing.onTheWay ? undefined : thing.at && nearestArea(trip, thing.at)
    const unknown = (thing.areas ?? []).filter((name) => !areas.includes(name))
    if (unknown.length && areas.length) wrong(`no area ${unknown.join(', ')}. Areas: ${areas.join(', ')}.`)
    const made: TripThing = { ...thing, ...(area ? { areas: [area] } : {}) }
    if (thing.at && !thing.place) {
      const before = trip.work.things.find((item) => item.id === id)?.place
      const place = before ?? newKey(thing.title, [...Object.keys(known), ...Object.keys(places)])
      places[place] = {
        name: thing.title,
        at: thing.at,
        kind: 'sight',
        ...(made.areas ? { area: made.areas[0] } : {}),
        ...(thing.links ? { url: thing.links[0].url } : {}),
      }
      made.place = place
    }
    things.set(id, made)
  })
  if (new Set([...tripThings(trip).map(({ id }) => id), ...things.keys()]).size > MAX_THINGS)
    problems.push(`A trip holds up to ${MAX_THINGS} things to do.`)
  if (problems.length) throw Error([...new Set(problems)].slice(0, 12).join(' '))
  return { things: [...things.values()], places }
}

/** Things to do from a person or an agent. The same id again replaces what it said before and keeps its day. */
export function addThings(trip: TripOptions, value: unknown, author: Author) {
  const found = readThings(trip, value)
  const things = new Map([...trip.work.things, ...found.things].map((thing) => [thing.id, thing]))
  const names = found.things.map(({ title }) => title).join(', ')
  return {
    trip: edited(
      trip,
      { things: [...things.values()], places: { ...trip.work.places, ...found.places } },
      author,
      `Things to do: added ${names}`,
    ),
    ids: found.things.map(({ id }) => id),
  }
}

/**
 * Puts one thing on a day the way the page offers it: checked first, and with whatever has to make room named. Only with
 * `makeRoom` does that move, and only with `anyway` does it go where it cannot work.
 */
export function planThing(
  trip: TripOptions,
  id: string,
  day: number,
  author: Author,
  { makeRoom, anyway }: { makeRoom?: boolean; anyway?: boolean } = {},
): TripOptions {
  const { title } = requireThing(trip, id)
  const choice = dayChoices(trip, id)[day]
  if (!choice) throw Error(`Day must be from 1 to ${trip.dayCount}.`)
  if (choice.here) return trip
  if (anyway) return placeThings(trip, { [id]: day }, author)
  if (choice.problems.length) throw Error(choice.problems.join(' '))
  if (choice.moves.length && !makeRoom)
    throw Error(
      `${title} needs the room of ${choice.moves.map((move) => `${move.title}, which goes ${dayWords(trip, move.to)}`).join(', and ')}. Ask for that room to be made, or take another day.`,
    )
  return placeThings(trip, choice.placed, author)
}

const EXAMPLE = {
  format: THINGS_FORMAT,
  checked: '2026-12-30',
  things: [
    {
      id: 'example-park',
      title: 'Example Park',
      category: 'Theme park',
      minutes: 600,
      areas: ['Coast'],
      at: [-123.1, 49.3],
      travel: { minutes: 50, fare: 4.5, from: 'the hotels in the centre' },
      open: '09:00',
      close: '20:00',
      closedWeekdays: [2],
      closedDates: ['2030-02-01'],
      rules: [{ label: 'Day ticket', amount: 80, category: 'Tickets' }],
      ahead: true,
      summary: 'What it is and who it is for, in a sentence or two.',
      facts: [['Closed rides', 'The log flume until spring']],
      links: [{ title: 'Tickets', url: 'https://example.com/tickets' }],
      findings: [
        { text: 'Tickets go on sale two months ahead.', sure: 'confirmed', url: 'https://example.com/tickets' },
      ],
    },
  ],
}

/** What an agent needs to find more to do for this very trip, and how to answer so it goes straight in. */
export function thingsBrief(trip: TripOptions, about = ''): string {
  const { beds, days } = resolveTrip(trip)
  const words = cleanText(about, 300)
  return [
    `# Things to do for a trip${words ? `: ${words}` : ''}`,
    '',
    'Find things worth a few hours or a whole day, check hours, closing days and prices at the source, and answer with',
    'one JSON file as shown below.',
    '',
    `${partyOf(trip)} travelling. The trip adds up in ${trip.currency}; give each price in the currency you found it in.`,
    `Known currencies: ${tripCurrencies(trip).join(', ')}. For any other add \`rate\`: what 1 of it costs in ${trip.currency}.`,
    '',
    '## The days',
    '',
    ...days.map(({ index, date, things, plan }) => {
      const where = [...new Set([beds[index - 1]?.area, beds[index]?.area].flatMap((area) => area ?? []))].join(' to ')
      const what = things.map(({ title }) => title).join(', ') || plan?.title || 'free'
      return `- Day ${index + 1}${date ? `, ${shortDate(date)} ${date.slice(0, 4)}` : ''}${where ? `, ${where}` : ''}: ${what}`
    }),
    '',
    '## On the list already',
    '',
    ...tripThings(trip).map(({ id, title, category }) => `- \`${id}\`: ${title} (${category})`),
    '',
    '## How to answer',
    '',
    '```json',
    JSON.stringify(EXAMPLE, null, 2),
    '```',
    '',
    '- `minutes` is the time there. `travel` is one way, door to door, from where the trip sleeps in those `areas`.',
    `- \`areas\` are the trip’s own: ${tripAreas(trip).join(', ') || 'none yet, so leave it out'}. Weekdays count from 0, Sunday.`,
    '- `onTheWay: true` is for a stop on the drive from one night to the next. Give it `at`, leave `areas` out, and `travel`',
    '  is then the minutes off the road, 0 beside it.',
    '- `best` is when to be there if that matters, `last` the last entry, `onlyDates` the dates of a one-off event.',
    '- `rules` price it, one for each person unless `covers` or `"who": "party"` says otherwise, amount 0 when it is free.',
    '  `"basis": "estimate"` is for a price nobody saw. `ahead` is for what has to be bought before the day.',
    '- `sure` is `confirmed` only when you read it at the source, `reported` when others say so, `check` when still open.',
    `- Keep an \`id\` to update a thing later. Group with \`category\`. Used already: ${[...new Set(tripThings(trip).map(({ category }) => category))].join(', ') || 'none'}.`,
    '- No names, booking numbers or payment details.',
    '',
  ].join('\n')
}

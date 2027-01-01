/** A trip in words: Markdown that travels in the package, and the plain records an agent reads. Pure and DOM-free. */
import { tripGuides } from './library'
import { alsoIn, asFound, rateWords, readAlso, shown, shownCurrency } from './currency'
import { duration, money, shortDate, signed } from './format'
import type { Certainty, TripDecision, TripFinding, TripOption, TripOptions } from './model'
import { optionName } from './edits'
import { partyOf, bookingOf, groupsOf, sharingWords, unitSentence, unitsNeeded, unitWords, type Sharing } from './party'
import { paidByWords } from './payments'
import {
  areaOf,
  areaPlaces,
  destinations,
  minutesBy,
  placeOf,
  reach,
  staysByReach,
  tripAreas,
  tripPlaces,
  tripStations,
  wantedPlaces,
  wayName,
  waysBetween,
  type StayReach,
  type Way,
} from './places'
import { optionFit, tripFacts, unmetNeeds, workRule } from './rules'
import { checkDays, dayChoices, daysOfThings, hoursWords, thingPrice } from './thingChecks'
import { requireThing } from './thingEdits'
import { lengthWords, tripThings } from './things'
import { tally, votesWords } from './votes'
import {
  STATUS_WORDS,
  comparePartySizes,
  shareWords,
  stillToBook,
  tripBookings,
  tripReceipt,
  unitsInWords,
  type BookingLine,
} from './receipt'
import {
  compareOptions,
  decisionApplies,
  decisionStatus,
  findOption,
  findingsOf,
  resolveTrip,
  skippedDecision,
  tripDate,
  tripDeadlines,
  tripDecisions,
  type ResolvedTrip,
} from './resolve'

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
const row = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`
const heading = (cells: string[]) => [row(cells), `|${cells.map(() => ' --- |').join('')}`]

/** The plan as it stands, for a person: decisions, costs, deadlines, days and notes. */
export function tripMarkdown(trip: TripOptions): string {
  const now = resolveTrip(trip)
  const cash = (amount: number) => money(amount, trip.currency)
  const also = alsoIn(trip)
  const decisions = tripDecisions(trip)
  const nameOf = (id: string) => decisions.find((decision) => decision.id === id)?.title ?? id
  const lines = [
    `# ${trip.title}`,
    '',
    [
      trip.startDate && `${shortDate(trip.startDate)} ${trip.startDate.slice(0, 4)}`,
      `${trip.dayCount} days`,
      `${now.party} travelling`,
      trip.checked && `prices checked ${trip.checked} for ${trip.party}`,
    ]
      .filter(Boolean)
      .join(' · '),
    '',
    '## Budget',
    '',
    ...heading(['', trip.currency, ...(also ? [also] : [])]),
    ...[
      ...now.categories.map(({ category, total }) => [category, total] as const),
      ['Total', now.total] as const,
      ['Already paid', now.paid] as const,
      ['Still to pay', now.remaining] as const,
      ['Reserve', now.reserve] as const,
    ].map(([label, amount]) => row([label, cash(amount), ...(also ? [readAlso(trip, amount, also)] : [])])),
    ...(also ? ['', `${rateWords(trip, also)}.`] : []),
    '',
    '## Decisions',
    '',
    ...heading(['Decision', 'Status', 'Chosen']),
    ...decisions
      .filter((decision) => decisionApplies(trip, decision, now.chosen, now.party))
      .map((decision) => {
        const option = findOption(decision, now.chosen[decision.id])
        return row([
          decision.title,
          decisionStatus(trip, decision),
          option
            ? optionName(option) + (bookingOf(trip, decision.id, option) ? ' (booked)' : '')
            : skippedDecision(trip, decision)
              ? 'No booking needed'
              : 'nothing yet',
        ])
      }),
    '',
    ...now.unused.map(
      ({ decision, option, paid }) =>
        `- **Booked but not in this plan:** ${optionName(option)} (${decision.title})${paid ? `, ${cash(paid)} paid` : ''}. ${option.cancel ?? ''}`,
    ),
  ]
  const deadlines = tripDeadlines(trip)
  if (deadlines.length) lines.push('', '## Deadlines', '', ...deadlines.map(({ date, label }) => `- ${date}: ${label}`))
  const bookings = tripBookings(trip, now)
  const [booked, open, skipped] = [
    bookings.filter(({ state }) => state === 'booked'),
    bookings.filter(stillToBook),
    bookings.filter(({ state }) => state === 'skipped'),
  ]
  if (booked.length) lines.push('', '## Booked', '', ...booked.map((item) => `- ${bookingWords(trip, item)}`))
  if (open.length) lines.push('', '## Still to book', '', ...open.map((item) => `- ${bookingWords(trip, item)}`))
  if (skipped.length) lines.push('', '## No booking needed', '', ...skipped.map((item) => `- ${item.title}`))
  lines.push('', '## Days')
  for (const day of now.days) {
    lines.push(
      '',
      `### Day ${day.index + 1}${day.date ? `, ${shortDate(day.date)}` : ''}${day.plan?.title ? `: ${day.plan.title}` : ''}`,
      '',
    )
    if (day.plan?.note) lines.push(day.plan.note, '')
    lines.push(...(day.plan?.timeline ?? []).map((step) => `- ${step.from}–${step.to} ${step.label}`))
    if (day.total) lines.push('', `Costs: ${cash(day.total)}`)
  }
  const problems = checkDays(trip, now)
  if (problems.length) lines.push('', '## To sort out in the days', '', ...problems.map(({ text }) => `- ${text}`))
  const on = daysOfThings(now)
  const idle = tripThings(trip).filter(({ id }) => !on.has(id))
  if (idle.length) lines.push('', '## Could still do')
  for (const category of [...new Set(idle.map((thing) => thing.category))])
    lines.push(
      '',
      `### ${category}`,
      '',
      ...idle
        .filter((thing) => thing.category === category)
        .map((thing) => {
          const price = thingPrice(trip, thing)
          const words = [
            trip.work.wantThings.includes(thing.id) && 'wanted',
            lengthWords(thing.minutes).toLowerCase(),
            price && (price.amount ? `${price.estimate ? 'about ' : ''}${cash(price.amount)}` : 'free'),
            hoursWords(thing),
          ]
          return `- ${thing.title}: ${words.filter(Boolean).join(', ')}`
        }),
    )
  const receipt = tripReceipt(trip, now)
  lines.push(
    '',
    '## Receipt',
    '',
    `For ${receipt.party}. Each stay is spread over its nights.`,
    '',
    ...heading(['Day', 'What', 'Total', 'Paid', 'Price seen', 'Estimate']),
    ...receipt.days.map((day) =>
      row([
        day.index === null ? '' : String(day.index + 1),
        day.title,
        ...[day.total, day.paid, day.seen, day.estimated].map(cash),
      ]),
    ),
    row(['', '**Total**', ...[receipt.total, receipt.paid, receipt.seen, receipt.estimated].map(cash)]),
    '',
    `Split evenly: ${cash(receipt.perPerson)} each, ${cash(receipt.perPersonPerDay)} a day. ${cash(receipt.perDay)} a day for everyone.`,
    '',
    `Paid by who shares a room (${sharingWords(receipt.groups)}):`,
    '',
    ...heading(['', ...receipt.shares.map(({ size }) => `${shareWords(size)}, each`)]),
    ...now.categories.map(({ category }) =>
      row([
        category,
        ...receipt.shares.map(({ categories }) =>
          cash(Math.round(categories.find((item) => item.category === category)?.perPerson ?? 0)),
        ),
      ]),
    ),
    row(['**Whole trip**', ...receipt.shares.map(({ perPerson }) => cash(Math.round(perPerson)))]),
    row(['A day', ...receipt.shares.map(({ perPersonPerDay }) => cash(Math.round(perPersonPerDay)))]),
    '',
    ...heading(['Travelling', 'Total', 'Each, split evenly', 'Each, by room', 'A day', 'To sleep in']),
    ...comparePartySizes(trip).map((size) =>
      row([
        `${size.party}: ${sharingWords(size.groups)}`,
        cash(size.total),
        cash(size.perPerson),
        size.shares
          .map((share) => `${shareWords(share.size).toLowerCase()} ${cash(Math.round(share.perPerson))}`)
          .join(', '),
        cash(size.perDay),
        unitsInWords(size.units),
      ]),
    ),
  )
  const areas = tripAreas(trip).filter((area) => trip.work.wants.some((id) => tripPlaces(trip)[id]?.area === area))
  if (areas.length) lines.push('', '## Places we want to go')
  for (const area of areas)
    lines.push(
      '',
      `### ${area}`,
      '',
      ...wantedPlaces(trip, area).map(({ name, note }) => `- ${name}${note ? `: ${note}` : ''}`),
      ...decisions
        .filter((decision) => decision.kind === 'stay' && areaOf(trip, decision) === area)
        .flatMap((decision) => {
          const option = findOption(decision, now.chosen[decision.id])
          const far = option && staysByReach(trip, decision).get(option.id)
          return far ? ['', `${option.title}: ${reachSentence(far)}`] : []
        }),
    )
  const learned = decisions.flatMap((decision) => {
    const found = findingsOf(trip, decision)
    return found.length ? ['', `### ${decision.title}`, '', ...found.map((item) => `- ${findingWords(item)}`)] : []
  })
  if (learned.length) lines.push('', '## What we found out', ...learned)
  if (trip.work.notes.length)
    lines.push(
      '',
      '## Notes',
      '',
      ...trip.work.notes.map(
        (note) =>
          `- ${note.at.slice(0, 10)}, ${note.by}${note.about ? ` on ${nameOf(note.about.split('/')[0])}` : ''}: ${note.text.replace(/\s*\n\s*/g, ' ')}`,
      ),
    )
  return lines.join('\n').replace(/\n{3,}/g, '\n\n') + '\n'
}

const SURE_WORDS: Record<Certainty, string> = { confirmed: '', reported: 'Reported: ', check: 'To check: ' }
const findingWords = ({ text, sure, url }: TripFinding) =>
  `${sure ? SURE_WORDS[sure] : ''}${text.replace(/\s*\n\s*/g, ' ')}${url ? ` (${url})` : ''}`

/** "24 min on average to 9 places, 58 min to the farthest, Meiji Shrine." */
export const reachSentence = ({ average, farthest, to }: StayReach) =>
  `${duration(average)} on average to ${to.length} ${to.length === 1 ? 'place' : 'places'}, ${duration(farthest.minutes)} to the farthest, ${farthest.name}.`

export function bookingStatus(item: BookingLine) {
  switch (item.state) {
    case 'skipped':
      return 'No booking needed'
    case 'choose':
      return 'To decide'
    case 'part':
      if (item.units && item.unitsToBook) {
        const count = item.units.count - item.unitsToBook
        return `${count} of ${unitWords(item.units)} booked`
      }
      return item.bookedFor ? `Booked for ${item.bookedFor}` : 'Partly booked'
    case 'booked':
      return item.kind === 'purchase' ? 'Bought' : 'Booked'
    case 'todo':
      return item.kind === 'purchase' ? 'Not bought' : 'To book'
  }
}

/** One self-contained booking for the clipboard. Include years and currency outside the trip. */
export function bookingText(trip: TripOptions, item: BookingLine): string {
  const date = (day?: number) => {
    if (day === undefined) return ''
    const iso = tripDate(trip, day)
    return iso ? `${shortDate(iso)}, ${iso.slice(0, 4)}` : `Day ${day + 1}`
  }
  const { day, nights, state, parts, paid, amount, remaining, estimate } = item
  const cash = (value: number) => shown(trip, value)
  const purchase = item.kind === 'purchase'
  const kept = trip.work.bookings[item.key]
  const found = kept && !kept.cancelled && asFound(trip, kept.price, kept)
  return [
    [item.category, bookingStatus(item)].join(' · '),
    ...(parts ?? [item]).map((part) =>
      [
        [
          date(part.day),
          nights && day !== undefined && `to ${date(day + nights)} · ${nights} night${nights === 1 ? '' : 's'}`,
        ]
          .filter(Boolean)
          .join(' '),
        'label' in part ? part.label : part.title,
        part.note,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    [
      `${partyOf(trip)} ${partyOf(trip) === 1 ? 'traveller' : 'travellers'}`,
      item.units && unitSentence(item.units),
      item.unitsToBook && state === 'part' && `${item.unitsToBook} more to book`,
    ]
      .filter(Boolean)
      .join(' · '),
    state !== 'choose' &&
      (amount !== 0 || state !== 'skipped') &&
      [
        `${estimate ? 'Estimated total' : 'Total'} ${cash(amount)} ${shownCurrency(trip)}`,
        found && `Booked for ${found}`,
        paid > 0 && (!purchase || remaining > 0) && `${cash(paid)} paid`,
        paidByWords(trip, item) && `Paid by: ${paidByWords(trip, item)}`,
        remaining > 0 &&
          state === 'booked' &&
          `${cash(remaining)} due${kept?.due ? ` ${shortDate(kept.due)}` : ''}${estimate ? ' (estimate)' : ''}`,
      ]
        .filter(Boolean)
        .join(' · '),
    item.cancel,
    item.url,
  ]
    .filter(Boolean)
    .join('\n')
}

function bookingWords(trip: TripOptions, item: BookingLine): string {
  const cash = (amount: number) => money(amount, trip.currency)
  const dated = ({ day, label, note }: { day?: number; label: string; note?: string }) =>
    [day === undefined ? '' : shortDate(tripDate(trip, day)) || `Day ${day + 1}`, label, note]
      .filter(Boolean)
      .join(' · ')
  const title = item.parts?.map(dated).join(' + ') ?? dated({ ...item, label: item.title })
  const price =
    item.state === 'choose'
      ? 'nothing chosen yet'
      : [
          `${item.estimate ? 'about ' : ''}${cash(item.amount)}`,
          item.paid && `${cash(item.paid)} paid`,
          paidByWords(trip, item) && `paid by ${paidByWords(trip, item)}`,
          item.units && unitSentence(item.units),
          item.state === 'part' && item.unitsToBook && `${item.unitsToBook} more to book`,
        ]
          .filter(Boolean)
          .join(', ')
  return `${title}. ${price[0].toUpperCase()}${price.slice(1)}.`
}

// --- For agents ----------------------------------------------------------------------------------

const totals = (trip: TripOptions, now: ResolvedTrip) => ({
  currency: trip.currency,
  total: now.total,
  paid: now.paid,
  remaining: now.remaining,
  remainingIsEstimate: now.estimated,
  reserve: now.reserve,
  totalWithReserve: now.withReserve,
  byCategory: Object.fromEntries(now.categories.map(({ category, total }) => [category, total])),
  ...(alsoIn(trip) ? { totalRead: readAlso(trip, now.total), rate: rateWords(trip, alsoIn(trip) ?? '') } : {}),
  travelTime: duration(now.travelMinutes),
})

/** The state of the trip in one read: money, each decision with what is chosen, deadlines and what needs a decision. */
export function describeTrip(trip: TripOptions) {
  const now = resolveTrip(trip)
  return {
    title: trip.title,
    description: trip.description,
    startDate: trip.startDate || null,
    days: trip.dayCount,
    party: now.party,
    sharing: { groups: now.groups, words: sharingWords(now.groups) },
    pricesAreFor: trip.party,
    pricesChecked: trip.checked,
    budget: totals(trip, now),
    decisions: tripDecisions(trip).map((decision) => {
      const option = findOption(decision, now.chosen[decision.id])
      return {
        id: decision.id,
        title: decision.title,
        kind: decision.kind,
        status: decisionStatus(trip, decision),
        ...(decisionApplies(trip, decision, now.chosen, now.party) ? {} : { applies: false }),
        chosen: option
          ? { id: option.id, name: optionName(option), booked: !!bookingOf(trip, decision.id, option) }
          : null,
        options: decision.options.length,
        considered: decision.considered?.length ?? 0,
      }
    }),
    undecided: now.undecided,
    bookedButUnused: now.unused.map(({ decision, option, paid }) => ({
      decision: decision.id,
      option: option.id,
      name: optionName(option),
      paid,
      cancel: option.cancel,
    })),
    stillToBook: tripBookings(trip, now)
      .filter(stillToBook)
      .map(({ key, title, state, category }) => ({ key, title, state, category })),
    deadlines: tripDeadlines(trip),
    presets: trip.presets.map(({ id, title, note }) => ({ id, title, note })),
    facts: Object.fromEntries(tripFacts(trip).map(({ id, value }) => [id, value])),
    areas: tripAreas(trip).map((area) => ({
      area,
      places: areaPlaces(trip, area).length,
      wanted: areaPlaces(trip, area).filter(({ wanted }) => wanted).length,
    })),
    toCheck: tripDecisions(trip)
      .filter((decision) => !skippedDecision(trip, decision))
      .flatMap((decision) =>
        findingsOf(trip, decision)
          .filter(({ sure }) => sure === 'check')
          .map(({ text }) => ({ decision: decision.id, text })),
      ),
    scenarios: trip.scenarios.length,
    thingsToDo: tripThings(trip).length,
    comparisons: trip.comparisons.map(({ id, title, items }) => ({ id, title, compares: items.length })),
    guides: tripGuides(trip).map(({ id, title, summary, parts, file }) => ({
      id,
      title,
      ...(summary ? { summary } : {}),
      // A page of the package is read as a file. Made again of parts it can be searched and kept right.
      ...(parts ? { parts: parts.length } : { page: file }),
    })),
    dayProblems: checkDays(trip, now),
    notes: trip.work.notes.length,
  }
}

const describeOption = ({ photos, set: _set, costs: _costs, booked: _booked, ...option }: TripOption) => ({
  ...option,
  photos: photos?.length ?? 0,
})

const words = (needed: ReturnType<typeof unitsNeeded>) => (needed ? unitSentence(needed) : undefined)

const describeReach = ({ average, farthest, to, known }: StayReach) => ({
  averageMinutes: average,
  farthest: `${farthest.name}, ${farthest.minutes} min`,
  lookedUp: `${known} of ${to.length}`,
  oneWayMinutes: Object.fromEntries(
    to.map(({ name, minutes, how, by }) => [
      name,
      how === 'known' ? minutes : `about ${minutes}${by ? `, by ${by}` : ', guessed from the distance'}`,
    ]),
  ),
})

export function describeDecision(trip: TripOptions, decision: TripDecision) {
  const marks = trip.work.marks[decision.id] ?? {}
  const far = staysByReach(trip, decision)
  return {
    id: decision.id,
    title: decision.title,
    question: decision.question,
    status: decisionStatus(trip, decision),
    applies: decisionApplies(trip, decision, trip.work.chosen, partyOf(trip)),
    party: partyOf(trip),
    chosen: trip.work.chosen[decision.id] ?? null,
    currency: trip.currency,
    options: compareOptions(trip, decision).map(
      ({ option, chosen, own, estimate, paid, total, change, travelChange }) => ({
        ...describeOption(option),
        chosen,
        mark: marks[option.id],
        votes: votesWords(tally(trip, `option/${decision.id}/${option.id}`)) || undefined,
        price: own,
        priceIsEstimate: estimate,
        needs: words(unitsNeeded(trip, decision, option)),
        booked: !!bookingOf(trip, decision.id, option),
        paid,
        tripTotal: total,
        changeInTotal: change,
        changeInTravelMinutes: travelChange,
        ...(option.rules
          ? { pricedAs: option.rules.map((rule) => `${rule.label}: ${workRule(trip, rule).words}`) }
          : {}),
        ...(decision.needs
          ? {
              needs: Object.fromEntries(
                optionFit(trip, decision, option).map(({ need, words }) => [need.label, words]),
              ),
              unmet: unmetNeeds(trip, decision, option).map(({ need }) => need.label),
            }
          : {}),
        ...(far.has(option.id) ? { toWantedPlaces: describeReach(far.get(option.id)!) } : {}),
      }),
    ),
    consideredElsewhere: decision.considered?.map(({ photos: _photos, ...item }) => item),
    deadlines: decision.deadlines,
    findings: findingsOf(trip, decision),
    notes: trip.work.notes.filter((note) => note.about?.split('/')[0] === decision.id),
  }
}

/** What a set of choices would do to the plan, without taking them. */
export function describePreview(trip: TripOptions, choices: Record<string, string>) {
  const [now, then] = [resolveTrip(trip), resolveTrip(trip, { ...trip.work.chosen, ...choices })]
  return {
    choices,
    budget: totals(trip, then),
    changeInTotal: then.total - now.total,
    changeInWords: signed(then.total - now.total, trip.currency),
    changeInRemaining: then.remaining - now.remaining,
    changeInTravelMinutes: then.travelMinutes - now.travelMinutes,
    daysChanged: then.days
      .filter(
        (day, index) =>
          JSON.stringify([day.plan, day.costs]) !== JSON.stringify([now.days[index].plan, now.days[index].costs]),
      )
      .map((day) => ({
        day: day.index + 1,
        title: day.plan?.title,
        total: day.total,
        before: now.days[day.index].total,
      })),
    bookedButUnused: then.unused.map(({ option, paid }) => ({ name: optionName(option), paid, cancel: option.cancel })),
    undecided: then.undecided,
  }
}

export function describeDay(trip: TripOptions, index: number, chosen = trip.work.chosen) {
  const day = resolveTrip(trip, chosen).days[index]
  if (!day) throw Error(`Day must be from 1 to ${trip.dayCount}.`)
  const { plan } = day
  return {
    day: index + 1,
    date: day.date || null,
    title: plan?.title,
    note: plan?.note,
    timeline: plan?.timeline.map(
      ({ from, to, kind, label }) => `${from}–${to} ${kind === 'travel' ? '(travel) ' : ''}${label}`,
    ),
    things: day.things.map(({ id, title, arrive, leave, short }) => ({
      id,
      title,
      ...(arrive ? { from: arrive, to: leave } : {}),
      ...(short ? { fits: false } : {}),
    })),
    costs: day.costs.map(({ category, label, amount, paid, link }) => ({ category, label, amount, paid, link })),
    total: day.total,
    writtenByHand: !!trip.work.days[index],
  }
}

const placedDay = (day: number | undefined) => (day === undefined ? null : day + 1)

/** Everything there is to do, by category, with its price for everyone, its hours and the day it is on. */
export function describeThings(trip: TripOptions) {
  const now = resolveTrip(trip)
  const on = daysOfThings(now)
  return {
    currency: trip.currency,
    people: now.party,
    things: tripThings(trip).map((thing) => {
      const price = thingPrice(trip, thing)
      return {
        id: thing.id,
        title: thing.title,
        category: thing.category,
        areas: thing.areas,
        minutesThere: thing.minutes,
        price: price?.amount,
        priceIsEstimate: price?.estimate,
        hours: hoursWords(thing) || undefined,
        day: placedDay(on.get(thing.id)),
        wanted: trip.work.wantThings.includes(thing.id),
      }
    }),
    days: now.days.map(({ index, date, plan, things }) => ({
      day: index + 1,
      date: date || null,
      sleeps: now.beds[index]?.area,
      title: plan?.title,
      things: things.map(({ id }) => id),
    })),
    problems: checkDays(trip, now).map(({ day, ...problem }) => ({ ...problem, day: placedDay(day) })),
  }
}

/** One thing to do in full, and what putting it on each day would take. */
export function describeThing(trip: TripOptions, id: string) {
  const { photos, minutes, ...thing } = requireThing(trip, id)
  const now = resolveTrip(trip)
  const price = thingPrice(trip, { ...thing, minutes })
  return {
    ...thing,
    minutesThere: minutes,
    photos: photos?.length ?? 0,
    price: price?.amount,
    priceIsEstimate: price?.estimate,
    currency: trip.currency,
    people: now.party,
    onDay: placedDay(daysOfThings(now).get(id)),
    days: dayChoices(trip, id, now).map(({ day, here, problems, moves, arrive, change }) => ({
      day: day + 1,
      date: now.days[day].date || null,
      ...(here
        ? { isHere: true }
        : problems.length
          ? { cannot: problems.join(' ') }
          : {
              arrive,
              changeInTotal: change,
              ...(moves.length
                ? {
                    makesRoom: moves.map((move) => ({
                      id: move.id,
                      title: move.title,
                      goesTo: move.to === null ? 'off the plan' : `day ${move.to + 1}`,
                    })),
                  }
                : {}),
            }),
    })),
  }
}

/** Things weighed against each other that are not options to take, each with its reasons, scores and whole-trip price. */
export function describeComparison(trip: TripOptions, id: string) {
  const comparison = trip.comparisons.find((item) => item.id === id)
  if (!comparison)
    throw Error(`No comparison "${id}". There are: ${trip.comparisons.map((item) => item.id).join(', ') || 'none'}.`)
  return {
    ...comparison,
    currency: trip.currency,
    scoresAre: '1 to 5, 5 being best',
    items: comparison.items.map(({ photos: _photos, scenario, ...item }) => {
      const whole = trip.scenarios.find((entry) => entry.id === scenario)
      return {
        ...item,
        ...(whole
          ? {
              wholeTrip: {
                total: whole.total,
                party: trip.party,
                parts: whole.parts,
                stays: whole.stays,
                days: whole.days,
              },
            }
          : {}),
      }
    }),
  }
}

/** What is booked, what is left to book, and what each needs for everyone. */
export function describeBookings(trip: TripOptions) {
  const now = resolveTrip(trip)
  const lines = tripBookings(trip, now).map(({ units, day, parts, ...item }) => ({
    ...item,
    day: day === undefined ? undefined : day + 1,
    date: day === undefined ? undefined : tripDate(trip, day) || undefined,
    parts: parts?.map(({ day, ...part }) => ({
      ...part,
      day: day === undefined ? undefined : day + 1,
      date: day === undefined ? undefined : tripDate(trip, day) || undefined,
    })),
    needs: units && unitSentence(units),
  }))
  return {
    currency: trip.currency,
    party: now.party,
    booked: lines.filter(({ state }) => state === 'booked'),
    stillToBook: lines.filter(stillToBook),
    noBookingNeeded: lines.filter(({ state }) => state === 'skipped'),
    bookedButUnused: now.unused.map(({ decision, option, paid }) => ({
      key: `${decision.id}/${option.id}`,
      title: optionName(option),
      paid,
      cancel: option.cancel,
    })),
  }
}

/** The bill, by day, with how sure each amount is. */
export function describeReceipt(trip: TripOptions) {
  const { days, shares, groups, perPerson, perPersonPerDay, ...receipt } = tripReceipt(trip)
  return {
    ...receipt,
    sharing: sharingWords(groups),
    splitEvenly: { perPerson, perPersonPerDay },
    // Rooms paid by who sleeps in them, everything else each their own.
    paidByRoom: shares.map((share) => ({
      who: shareWords(share.size),
      groups: share.count,
      perPerson: Math.round(share.perPerson),
      perPersonPerDay: Math.round(share.perPersonPerDay),
      perGroup: Math.round(share.perGroup),
      perPersonByCategory: Object.fromEntries(
        share.categories.map(({ category, perPerson: amount }) => [category, Math.round(amount)]),
      ),
    })),
    days: days.map(({ index, lines, ...day }) => ({
      ...day,
      day: index === null ? null : index + 1,
      lines: lines.map(({ status, guess: _guess, covers: _covers, ...line }) => ({
        ...line,
        status: STATUS_WORDS[status],
      })),
    })),
  }
}

export const describeGroups = (trip: TripOptions, sizes?: Sharing[]) => ({
  currency: trip.currency,
  pricesAreFor: trip.party,
  now: { people: partyOf(trip), sharing: sharingWords(groupsOf(trip)) },
  sizes: comparePartySizes(trip, sizes).map(({ units, groups, shares, perPerson, ...size }) => ({
    ...size,
    sharing: sharingWords(groups),
    splitEvenlyEach: perPerson,
    paidByRoomEach: Object.fromEntries(shares.map((share) => [shareWords(share.size), Math.round(share.perPerson)])),
    needs: Object.fromEntries(units.map(({ decision, words }) => [decision, words])),
  })),
})

/** An area: what there is, what is wanted, and how each stay sits to it. */
export function describeArea(trip: TripOptions, area: string) {
  const places = areaPlaces(trip, area)
  if (!places.length && !tripAreas(trip).includes(area))
    throw Error(`No area "${area}". Areas: ${tripAreas(trip).join(', ') || 'none yet'}.`)
  const picked = places.some(({ wanted }) => wanted)
  return {
    area,
    places: places.map(({ photo: _photo, area: _area, ...place }) => place),
    staysAreWeighedBy: picked ? 'the wanted places' : 'every place but the stations, as none is picked',
    stays: tripDecisions(trip)
      .filter((decision) => decision.kind === 'stay' && areaOf(trip, decision) === area)
      .map((decision) => {
        const far = staysByReach(trip, decision)
        return {
          decision: decision.id,
          closestFirst: decision.options
            .flatMap((option) => {
              const found = far.get(option.id)
              return found ? [{ option: option.id, name: option.title, ...describeReach(found) }] : []
            })
            .sort((a, b) => a.averageMinutes - b.averageMinutes),
        }
      }),
  }
}

const describeWay = (trip: TripOptions, { journey, back }: Way) => ({
  way: wayName(journey),
  id: journey.id,
  oneWayMinutes: journey.minutes,
  minutes: minutesBy(journey),
  fareEach: journey.fare,
  fareForAll: journey.fare === undefined ? undefined : journey.fare * partyOf(trip),
  departures: journey.departures,
  note: journey.note,
  url: journey.url,
  ...(back ? { workedOutTheOtherWay: true } : {}),
  steps: journey.steps.map(({ label, minutes }) => `${minutes} min: ${label}`),
})

/** Every way from one place to another, or without the second, the quickest way to everywhere known. */
export function describeWays(trip: TripOptions, from: string, to?: string) {
  const start = { from: placeOf(trip, from).name, currency: trip.currency }
  if (!to)
    return {
      ...start,
      to: destinations(trip, from).map(({ id, place, ways }) => ({
        id,
        name: place.name,
        ways: ways.length,
        quickest: `${ways[0].journey.minutes} min, ${wayName(ways[0].journey)}`,
      })),
    }
  const ways = waysBetween(trip, from, to)
  const guess = ways.length ? null : reach(trip, { place: from }, to)
  return {
    ...start,
    to: placeOf(trip, to).name,
    ways: ways.map((way) => describeWay(trip, way)),
    ...(guess ? { noneLookedUp: `About ${guess.minutes} min${guess.by ? `, by ${guess.by}` : ''}` } : {}),
  }
}

export const describeStations = (trip: TripOptions, area?: string) =>
  tripStations(trip)
    .filter(({ place }) => !area || place.area === area)
    .map(({ id, place, lines }) => ({ id, name: place.name, area: place.area, lines: lines.map(({ name }) => name) }))

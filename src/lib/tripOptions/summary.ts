/** A trip in words: Markdown that travels in the package, and the plain records an agent reads. Pure and DOM-free. */
import { converted, duration, money, shortDate, signed } from './format'
import type { TripDecision, TripOption, TripOptions } from './model'
import { optionName } from './edits'
import { partyOf, bookingOf, unitSentence, unitsNeeded } from './party'
import { STATUS_WORDS, comparePartySizes, tripBookings, tripReceipt, unitsInWords, type BookingLine } from './receipt'
import {
  compareOptions,
  decisionApplies,
  decisionStatus,
  findOption,
  resolveTrip,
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
    ...heading(['', trip.currency, ...(trip.exchange ? [trip.exchange.currency] : [])]),
    ...[
      ...now.categories.map(({ category, total }) => [category, total] as const),
      ['Total', now.total] as const,
      ['Already paid', now.paid] as const,
      ['Still to pay', now.remaining] as const,
      ['Reserve', now.reserve] as const,
    ].map(([label, amount]) => row([label, cash(amount), ...(trip.exchange ? [converted(trip, amount)] : [])])),
    '',
    '## Decisions',
    '',
    ...heading(['Decision', 'Status', 'Chosen']),
    ...decisions
      .filter((decision) => decisionApplies(decision, now.chosen, now.party))
      .map((decision) => {
        const option = findOption(decision, now.chosen[decision.id])
        return row([
          decision.title,
          decisionStatus(trip, decision),
          option ? optionName(option) + (bookingOf(trip, decision.id, option) ? ' (booked)' : '') : 'nothing yet',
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
  const [booked, open] = [
    bookings.filter(({ state }) => state === 'booked'),
    bookings.filter((b) => b.state !== 'booked'),
  ]
  if (booked.length) lines.push('', '## Booked', '', ...booked.map((item) => `- ${bookingWords(trip, item)}`))
  if (open.length) lines.push('', '## Still to book', '', ...open.map((item) => `- ${bookingWords(trip, item)}`))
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
    `${cash(receipt.perPerson)} each. ${cash(receipt.perDay)} a day for everyone, ${cash(receipt.perPersonPerDay)} a day each.`,
    '',
    ...heading(['Travelling', 'Total', 'Each', 'A day', 'To sleep in']),
    ...comparePartySizes(trip).map((size) =>
      row([String(size.party), cash(size.total), cash(size.perPerson), cash(size.perDay), unitsInWords(size.units)]),
    ),
  )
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

function bookingWords(trip: TripOptions, item: BookingLine): string {
  const cash = (amount: number) => money(amount, trip.currency)
  const date = item.day === undefined ? '' : shortDate(tripDate(trip, item.day)) || `Day ${item.day + 1}`
  const price =
    item.state === 'choose'
      ? 'nothing chosen yet'
      : [
          `${item.estimate ? 'about ' : ''}${cash(item.amount)}`,
          item.paid && `${cash(item.paid)} paid`,
          item.units && unitSentence(item.units),
          item.state === 'part' && item.unitsToBook && `${item.unitsToBook} more to book`,
        ]
          .filter(Boolean)
          .join(', ')
  return `${date ? date + ': ' : ''}${item.title}. ${price[0].toUpperCase()}${price.slice(1)}.`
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
  ...(trip.exchange ? { totalRead: converted(trip, now.total) } : {}),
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
        ...(decisionApplies(decision, now.chosen, now.party) ? {} : { applies: false }),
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
      .filter(({ state }) => state !== 'booked')
      .map(({ key, title, state }) => ({ key, title, state })),
    deadlines: tripDeadlines(trip),
    presets: trip.presets.map(({ id, title, note }) => ({ id, title, note })),
    scenarios: trip.scenarios.length,
    notes: trip.work.notes.length,
  }
}

const describeOption = ({ photos, set: _set, costs: _costs, booked: _booked, ...option }: TripOption) => ({
  ...option,
  photos: photos?.length ?? 0,
})

const words = (needed: ReturnType<typeof unitsNeeded>) => (needed ? unitSentence(needed) : undefined)

export function describeDecision(trip: TripOptions, decision: TripDecision) {
  const marks = trip.work.marks[decision.id] ?? {}
  return {
    id: decision.id,
    title: decision.title,
    question: decision.question,
    status: decisionStatus(trip, decision),
    applies: decisionApplies(decision, trip.work.chosen, partyOf(trip)),
    party: partyOf(trip),
    chosen: trip.work.chosen[decision.id] ?? null,
    currency: trip.currency,
    options: compareOptions(trip, decision).map(
      ({ option, chosen, own, estimate, paid, total, change, travelChange }) => ({
        ...describeOption(option),
        chosen,
        mark: marks[option.id],
        price: own,
        priceIsEstimate: estimate,
        needs: words(unitsNeeded(trip, decision, option)),
        booked: !!bookingOf(trip, decision.id, option),
        paid,
        tripTotal: total,
        changeInTotal: change,
        changeInTravelMinutes: travelChange,
      }),
    ),
    consideredElsewhere: decision.considered?.map(({ photos: _photos, ...item }) => item),
    deadlines: decision.deadlines,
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
    costs: day.costs.map(({ category, label, amount, paid, link }) => ({ category, label, amount, paid, link })),
    total: day.total,
    writtenByHand: !!trip.work.days[index],
  }
}

/** What is booked, what is left to book, and what each needs for everyone. */
export function describeBookings(trip: TripOptions) {
  const now = resolveTrip(trip)
  const lines = tripBookings(trip, now).map(({ units, day, ...item }) => ({
    ...item,
    day: day === undefined ? undefined : day + 1,
    needs: units && unitSentence(units),
  }))
  return {
    currency: trip.currency,
    party: now.party,
    booked: lines.filter(({ state }) => state === 'booked'),
    stillToBook: lines.filter(({ state }) => state !== 'booked'),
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
  const { days, ...receipt } = tripReceipt(trip)
  return {
    ...receipt,
    days: days.map(({ index, lines, ...day }) => ({
      ...day,
      day: index === null ? null : index + 1,
      lines: lines.map(({ status, guess: _guess, ...line }) => ({ ...line, status: STATUS_WORDS[status] })),
    })),
  }
}

export const describeGroups = (trip: TripOptions, sizes?: number[]) => ({
  currency: trip.currency,
  pricesAreFor: trip.party,
  now: partyOf(trip),
  sizes: comparePartySizes(trip, sizes).map(({ units, ...size }) => ({
    ...size,
    needs: Object.fromEntries(units.map(({ decision, words }) => [decision, words])),
  })),
})

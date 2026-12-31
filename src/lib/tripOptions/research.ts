/**
 * Research as a file: something a trip still has to decide, what is needed of it, and every option found, priced by
 * rules over the trip's own facts. `researchBrief` gives any agent those facts and this format, and `addResearch` takes
 * the answer in, or takes in a newer one over it. Pure and DOM-free.
 */
import { asRecord, cleanText } from '../library/model'
import { edited, type Author } from './edits'
import { tripCurrencies } from './currency'
import { duration, shortDate } from './format'
import { newKey } from './keys'
import {
  DECISION_KINDS,
  MAX_DECISIONS,
  MAX_FINDINGS,
  MAX_OPTIONS,
  isKey,
  readDecision,
  type TripDecision,
  type TripOption,
  type TripOptions,
} from './model'
import { groupsOf, partyOf, sharingWords } from './party'
import { findOption, resolveTrip, tripDate, tripDecisions } from './resolve'
import { ruleProblems, tripFacts } from './rules'

export const RESEARCH_FORMAT = 'trip-research'
export const RESEARCH_VERSION = 1

/** What is wrong with research, all of it at once, so an agent can put it right in one go. */
function fail(problems: string[]): never {
  const shown = [...new Set(problems)]
  throw Error(shown.slice(0, 12).join(' ') + (shown.length > 12 ? ` And ${shown.length - 12} more.` : ''))
}

/** A decision with its options, read from a research file. Nothing is left out in silence: a bad option is an error. */
export function readResearch(value: unknown, trip: TripOptions): TripDecision {
  const file = asRecord(value)
  if (file?.format !== RESEARCH_FORMAT) throw Error(`Research needs "format": "${RESEARCH_FORMAT}".`)
  if (file.version !== RESEARCH_VERSION) throw Error(`Research needs "version": ${RESEARCH_VERSION}.`)
  const name = cleanText(file.title, 200)
  if (!name) throw Error('Research needs a title: what has to be decided.')
  const given = Array.isArray(file.options) ? (file.options as unknown[]) : []
  if (!given.length || given.length > MAX_OPTIONS) throw Error(`Research needs 1 to ${MAX_OPTIONS} options.`)
  const taken: string[] = []
  const options = given.map((entry) => {
    const option = asRecord(entry) ?? {}
    const named = [option.title, option.detail].filter((part) => typeof part === 'string').join(' ')
    const id = isKey(option.id) ? option.id : newKey(named, taken)
    taken.push(id)
    return { checked: file.checked, ...option, id }
  })
  const decision = readDecision({ ...file, id: isKey(file.id) ? file.id : newKey(name, []), options })
  if (!decision) throw Error('Research could not be read.')
  const problems: string[] = ruleProblems(trip, [], decision.needs)
  if (file.kind !== undefined && !DECISION_KINDS.some((kind) => kind === file.kind))
    problems.push(`kind must be one of ${DECISION_KINDS.join(', ')}.`)
  if (decision.day !== undefined && decision.day >= trip.dayCount) problems.push(`This trip has ${trip.dayCount} days.`)
  const findings = Array.isArray(file.findings) ? file.findings.length : 0
  if (findings !== (decision.findings?.length ?? 0))
    problems.push(`Each finding needs a text, and research holds up to ${MAX_FINDINGS}.`)
  const needs = new Set(decision.needs?.map(({ id }) => id))
  given.forEach((entry, index) => {
    const raw = asRecord(entry) ?? {}
    const option = decision.options.find(({ id }) => id === options[index].id)
    const label = cleanText(raw.title, 80) || `Option ${index + 1}`
    if (!option) return problems.push(`${label}: give it a title and an id of its own.`)
    const [rules, costs] = [raw.rules, raw.costs].map((part) => (Array.isArray(part) ? part.length : 0))
    if (!rules && !costs) problems.push(`${label}: give it rules, with amount 0 when it is free.`)
    if (rules !== (option.rules?.length ?? 0) || costs !== (option.costs?.length ?? 0))
      problems.push(`${label}: each cost needs a label and an amount from 0.`)
    for (const id of Object.keys(asRecord(raw.gives) ?? {}))
      if (!needs.has(id) || option.gives?.[id] === undefined)
        problems.push(
          `${label}: gives.${id} must be a need of this research, as an amount, "unlimited", true or false.`,
        )
    problems.push(...ruleProblems(trip, option.rules, option.gives).map((problem) => `${label}: ${problem}`))
  })
  return problems.length ? fail(problems) : decision
}

/** Research as somebody pastes it: the JSON alone, or an answer with the JSON somewhere in it. */
export function readResearchText(text: string): unknown {
  const fenced = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/.exec(text)?.[1]
  const [from, to] = [text.indexOf('{'), text.lastIndexOf('}')]
  for (const part of [fenced, text, from >= 0 ? text.slice(from, to + 1) : undefined])
    try {
      if (part) return JSON.parse(part)
    } catch {
      // The next reading may be the one.
    }
  throw Error('There is no JSON in this. Ask the agent for the research as JSON, as the brief says.')
}

/**
 * Takes research into the trip. The same id again replaces what it said before and keeps choices, marks and notes. On a
 * decision that came with the file, only options it does not have yet are added.
 */
export function addResearch(trip: TripOptions, value: unknown, author: Author) {
  const found = readResearch(value, trip)
  const { options, ...decision } = found
  const { work } = trip
  const inFile = trip.decisions.find(({ id }) => id === found.id)
  const before = work.decisions.some(({ id }) => id === found.id)
  if (!inFile && !before && tripDecisions(trip).length >= MAX_DECISIONS)
    throw Error(`A trip holds up to ${MAX_DECISIONS} decisions.`)
  const added = work.options[found.id] ?? []
  let kept: TripOption[] = options
  if (inFile) {
    const known = new Set([...inFile.options, ...added].map(({ id }) => id))
    kept = [...added, ...options.filter(({ id }) => !known.has(id))]
    if (kept.length === added.length) throw Error(`${inFile.title} has every one of these options already.`)
    if (inFile.options.length + kept.length > MAX_OPTIONS) throw Error(`A decision holds up to ${MAX_OPTIONS} options.`)
  }
  const { [found.id]: choice, ...chosen } = work.chosen
  const lost = choice !== undefined && !inFile && !kept.some(({ id }) => id === choice)
  const next = edited(
    trip,
    {
      decisions: inFile
        ? work.decisions
        : before
          ? work.decisions.map((item) => (item.id === found.id ? { ...decision, options: [] } : item))
          : [...work.decisions, { ...decision, options: [] }],
      options: { ...work.options, [found.id]: kept },
      chosen: lost ? chosen : work.chosen,
    },
    author,
    `Research: ${found.title}, ${options.length} options`,
  )
  return {
    trip: next,
    decision: found.id,
    options: kept.length,
    updated: before,
    dropped: lost
      ? `The option chosen before, ${choice}, is not in this research, so it is undecided again.`
      : undefined,
  }
}

// --- The brief -----------------------------------------------------------------------------------

/** Things most trips have to decide, to pick a topic from. */
export const RESEARCH_TOPICS = [
  'Phone and data (eSIM, roaming, local number)',
  'Flights',
  'Airport transfers',
  'Travel insurance',
  'Rail or transit passes',
  'Sending luggage ahead',
  'Tickets to book ahead',
  'Restaurants to reserve',
  'Cash, cards and exchange',
  'Car rental',
] as const

const EXAMPLE = {
  format: RESEARCH_FORMAT,
  version: RESEARCH_VERSION,
  id: 'phone-data',
  title: 'Phone and data',
  kind: 'other',
  category: 'Phone and data',
  question: 'Which plan does each of us use?',
  checked: '2026-12-30',
  needs: [
    { id: 'data', label: 'Data each', amount: 1, per: 'days', unit: 'GB' },
    { id: 'number', label: 'Local phone number', wish: true },
  ],
  options: [
    {
      id: 'example-20gb-30d',
      title: 'Example Mobile',
      detail: '20 GB, 30 days',
      badge: 'Pick',
      summary: 'Why it is worth a look, in a sentence or two.',
      facts: [['Hotspot', 'Allowed']],
      gives: { data: { amount: 20, per: 'days', every: 30 }, number: false },
      rules: [{ label: 'Example Mobile 20 GB', amount: 20, currency: 'USD', rate: 1.4, per: 'days', every: 30 }],
      links: [{ title: 'Plan', url: 'https://example.com/plan' }],
    },
    {
      id: 'example-mix',
      title: 'One local number, data for the rest',
      gives: { data: 'unlimited', number: true },
      rules: [
        { label: 'Voice plan', amount: 60, who: 'party' },
        { label: 'Data plan', amount: 15, who: 'others' },
      ],
      links: [{ title: 'Plans', url: 'https://example.com/plans' }],
    },
  ],
  note: 'What goes for every option, and what is not certain.',
  findings: [
    { text: 'A setting to change before leaving.', sure: 'confirmed', url: 'https://example.com/help' },
    { text: 'Travellers say the shop closes early.', sure: 'reported' },
    { text: 'Whether both phones take an eSIM.', sure: 'check' },
  ],
  links: [{ title: 'Where this comes from', url: 'https://example.com/' }],
  deadlines: [{ date: '2030-03-04', label: 'An offer ends' }],
}

/** Everything an agent needs to research a topic for this very trip, and how to answer so the answer goes straight in. */
export function researchBrief(trip: TripOptions, topic: string): string {
  const now = resolveTrip(trip)
  const about = cleanText(topic, 300) || 'What this trip still needs'
  const last = tripDate(trip, trip.dayCount - 1)
  const stays = tripDecisions(trip).flatMap((decision) => {
    const option = findOption(decision, now.chosen[decision.id])
    if (decision.kind !== 'stay' || !option || now.undecided.includes(decision.id)) return []
    const nights = decision.nights ?? 1
    const from = decision.day === undefined ? '' : `, from ${shortDate(tripDate(trip, decision.day))}`
    return [
      `- ${decision.area ?? decision.title}: ${option.title}, ${nights} ${nights === 1 ? 'night' : 'nights'}${from}`,
    ]
  })
  return [
    `# Research for a trip: ${about}`,
    '',
    'Find the options for this trip, check today’s prices at the source, and answer with one JSON file as shown below.',
    '',
    '## The trip',
    '',
    `- ${trip.title}${trip.startDate ? `, ${trip.startDate} to ${last}` : ''}`,
    `- ${partyOf(trip)} travelling: ${sharingWords(groupsOf(trip))}`,
    `- The trip adds up in ${trip.currency}. Give each price in the currency you found it in, and leave exchange rates out: the trip has its own`,
    `- ${duration(now.travelMinutes)} of getting about in the plan now`,
    ...stays,
    '',
    '## Facts a price can count by',
    '',
    ...tripFacts(trip).map(({ id, label, value }) => `- \`${id}\`: ${value} (${label})`),
    '',
    'Never multiply by these yourself. Give the price of one and say what it counts by, so it stays right when the',
    'trip changes.',
    '',
    '## How to answer',
    '',
    '```json',
    JSON.stringify(EXAMPLE, null, 2),
    '```',
    '',
    '- `rules` price an option. `amount` is the price of one. `per` and `every` say how many of a fact one does for: a',
    '  30-day plan is `"per": "days", "every": 30`. Leave both out for something bought once.',
    '- `who` is one each when left out, `party` for one between everyone, `others` for everyone but one person, or a',
    '  number of people, for a mix where two take one plan and two another.',
    '  `covers` is how many people one is for, such as 2 for a room.',
    `- \`currency\` is ${trip.currency} when left out. ${tripCurrencies(trip).join(', ')} are known. For any other add \`rate\`: what 1 of it costs in ${trip.currency}.`,
    '- `needs` is what every option is held against, for one person. Give an `amount`, or leave it out for yes or no.',
    '  `wish` is good to have. `gives` answers each need: an amount, `"unlimited"`, `true` or `false`.',
    '- `ifYouHave` names what somebody must have already to get an option, such as a bank card with a perk.',
    '- Every option needs `rules`, with amount 0 when it is free, and a link to where the price was seen. `basis` is',
    '  `"estimate"` for a price nobody saw.',
    '- `findings` is what you learned that is not a price: rules, closures, traps, things to do first. `sure` is',
    '  `confirmed` when you read it at the source, `reported` when somebody else says so, `check` when it is still to be',
    '  looked up. Never call a thing confirmed that you did not read at its source.',
    `- Include every option worth weighing, up to ${MAX_OPTIONS}, the ones you would not take too. Mark one with \`"badge": "Pick"\`.`,
    '- Keep the same `id`s when you look again later: choices and notes on them are kept.',
    '- No names, account numbers or payment details.',
    '',
    '## Decided or being decided already',
    '',
    ...tripDecisions(trip).map(({ id, title }) => `- \`${id}\`: ${title}`),
    '',
  ].join('\n')
}

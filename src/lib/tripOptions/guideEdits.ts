/**
 * Guides written for a trip, by a person or an agent. `guideBrief` gives any agent the parts a guide is made of and what
 * the trip has to point at, and `addGuide` takes the answer in, or says everything that is wrong with it at once. Pure.
 */
import { asRecord, cleanText } from '../library/model'
import { rateOf, tripCurrencies } from './currency'
import { edited, type Author } from './edits'
import { shortDate } from './format'
import { MAX_PARTS, PART_TYPES, PART_WORDS, readGuideParts, type GuidePart, type GuidePrice } from './guideParts'
import { TRIP_LINK } from './guideView'
import { newKey } from './keys'
import { libraryName, tripGuides } from './library'
import { MAX_GUIDES, readGuide, type TripGuide, type TripOptions } from './model'
import { partyOf } from './party'
import { isKey } from './readers'
import { resolveTrip, tripDate, tripDecisions } from './resolve'
import { tripThings } from './things'

export const GUIDE_FORMAT = 'trip-guide'
export const GUIDE_VERSION = 1

const LINK = /\]\((trip:[^)\s]*)\)/g
/** What a part points at in the trip, and what it is priced in. */
function pointers(part: GuidePart): { paths: string[]; prices: GuidePrice[] } {
  const said = JSON.stringify(part)
  const links = [...said.matchAll(LINK)].map(([, link]) => link.slice(TRIP_LINK.length))
  const steps =
    part.type === 'cards' ? part.cards.flatMap((card) => card.steps ?? []) : part.type === 'steps' ? part.steps : []
  const cards = part.type === 'cards' ? part.cards : []
  return {
    paths: [...links, ...(part.type === 'see' ? part.see : []), ...cards.flatMap(({ see }) => see ?? [])],
    prices: [...cards, ...steps, ...(part.type === 'sum' ? [part] : [])].flatMap(({ price }) => price ?? []),
  }
}

/** A guide read from an answer. Nothing is left out in silence: whatever cannot be shown is an error. */
export function readGuideFile(trip: TripOptions, value: unknown): TripGuide {
  const file = asRecord(value)
  if (file?.format !== GUIDE_FORMAT) throw Error(`A guide needs "format": "${GUIDE_FORMAT}".`)
  if (file.version !== GUIDE_VERSION) throw Error(`A guide needs "version": ${GUIDE_VERSION}.`)
  const name = cleanText(file.title, 200)
  if (!name) throw Error('A guide needs a title.')
  const problems: string[] = []
  if (file.file !== undefined || file.html !== undefined)
    problems.push('A guide is made of parts. A page of its own is not taken.')
  const parts = readGuideParts(file.parts, (words) => problems.push(words[0].toUpperCase() + words.slice(1)))
  if (!parts.length) problems.push('A guide needs parts.')
  if (file.id !== undefined && !isKey(file.id)) problems.push('id is letters, digits, dots and dashes.')
  const id = isKey(file.id)
    ? file.id
    : newKey(
        name,
        tripGuides(trip).map((guide) => guide.id),
      )
  const guide = readGuide({ ...file, file: undefined, id, title: name, parts })
  // It may point at itself.
  const after = guide ? { ...trip, work: { ...trip.work, guides: [guide] } } : trip
  for (const part of parts) {
    const { paths, prices } = pointers(part)
    for (const path of paths) if (!libraryName(after, path)) problems.push(`This trip has no "${path}".`)
    for (const price of prices)
      if (rateOf(trip, price) === undefined)
        problems.push(`Give rate with ${price.currency}: what 1 ${price.currency} costs in ${trip.currency}.`)
    if (part.type === 'table' || part.type === 'chart')
      for (const currency of part.type === 'table' ? part.columns.map((column) => column.currency) : [part.currency])
        if (rateOf(trip, { currency }) === undefined)
          problems.push(`${currency} has no rate here. Use ${tripCurrencies(trip).join(', ')}.`)
  }
  const shown = [...new Set(problems)]
  if (shown.length || !guide)
    throw Error(shown.slice(0, 12).join(' ') + (shown.length > 12 ? ` And ${shown.length - 12} more.` : ''))
  return guide
}

/** Takes a guide into the trip. The id of one that is there already puts this one in its place. */
export function addGuide(trip: TripOptions, value: unknown, author: Author) {
  const guide = readGuideFile(trip, value)
  const before = tripGuides(trip).some(({ id }) => id === guide.id)
  if (!before && tripGuides(trip).length >= MAX_GUIDES) throw Error(`A trip holds up to ${MAX_GUIDES} guides.`)
  const others = (trip.work.guides ?? []).filter(({ id }) => id !== guide.id)
  return {
    trip: edited(trip, { guides: [...others, guide] }, author, `Guide: ${before ? 'rewrote' : 'added'} ${guide.title}`),
    id: guide.id,
    updated: before,
  }
}

/** Only one added here can go. A guide of the file that was rewritten is as it was again. */
export function removeGuide(trip: TripOptions, id: string, author: Author) {
  const guide = trip.work.guides?.find((item) => item.id === id)
  if (!guide) throw Error('Only guides added here can be removed.')
  const left = trip.work.guides!.filter((item) => item !== guide)
  return edited(trip, { guides: left.length ? left : undefined }, author, `Guide: removed ${guide.title}`)
}

/** Every kind of part once. */
export const EXAMPLE_GUIDE = {
  format: GUIDE_FORMAT,
  version: GUIDE_VERSION,
  id: 'getting-around',
  title: 'Getting around',
  summary: 'Which way to go each day, and what it costs.',
  checked: '2026-12-30',
  parts: [
    { type: 'text', text: 'Take the bus on the first two days. **Buy the day pass** on the bus itself.' },
    { type: 'note', tone: 'check', title: 'No buses on Sunday', text: 'The last one on Saturday leaves at 18:10.' },
    {
      type: 'cards',
      id: 'days',
      title: 'Day by day',
      filters: ['Town'],
      cards: [
        {
          title: 'The museum and the harbour',
          label: 'Friday',
          badge: 'Cheapest',
          tone: 'good',
          price: { amount: 6, currency: 'CAD', note: 'day pass' },
          facts: [['Town', 'Harbour']],
          steps: [
            { by: 'walk', title: 'To the stop', text: 'Five minutes, downhill.' },
            { by: 'bus', title: 'Line 3 to the museum', price: { amount: 3, currency: 'CAD' } },
          ],
          at: [-123.1, 49.3],
          links: [{ title: 'Timetable', url: 'https://example.com/line-3' }],
        },
        { title: 'The hill', label: 'Saturday', price: { amount: 24, who: 'party' }, facts: [['Town', 'Uplands']] },
      ],
    },
    {
      type: 'sum',
      title: 'What to spend more on',
      label: 'The plain way',
      price: { amount: 18, currency: 'CAD' },
      choices: [
        { label: 'Walk back along the water', text: 'Forty minutes.', change: -3 },
        { label: 'Boat instead of the bus', change: 9 },
      ],
    },
    {
      type: 'table',
      title: 'Passes',
      columns: [{ label: 'Pass' }, { label: 'Price', as: 'money', currency: 'CAD' }, { label: 'Days', as: 'number' }],
      rows: [
        ['Day pass', 6, 1],
        ['Weekend pass', 11, 2],
      ],
    },
    {
      type: 'chart',
      title: 'Minutes to the centre',
      kind: 'bar',
      unit: 'min',
      labels: ['Bus', 'Boat', 'On foot'],
      series: [{ label: 'Minutes', values: [15, 25, 50] }],
    },
    {
      type: 'steps',
      title: 'Before you leave',
      steps: [{ title: 'Download the bus app', text: 'It sells the passes.' }],
    },
    { type: 'facts', title: 'Good to know', fold: true, facts: [['Paying', 'Card or cash on the bus']] },
    {
      type: 'photos',
      title: 'What the stop looks like',
      fold: true,
      photos: [{ src: 'https://example.com/stop.jpg', title: 'The stop', credit: 'Example Transit' }],
    },
    { type: 'see', title: 'What this is about', see: ['things'] },
  ],
}

/** Everything an agent needs to write a guide for this very trip, or to make one again out of an old page. */
export function guideBrief(trip: TripOptions, about = '', again?: string): string {
  const guides = tripGuides(trip)
  const old = again ? guides.find(({ id }) => id === again) : undefined
  const now = resolveTrip(trip)
  const what = cleanText(about, 300) || old?.title
  return [
    `# A guide for a trip${what ? `: ${what}` : ''}`,
    '',
    'A guide is made of the parts below, as data. The page draws them, so write no HTML, no styles and no script. Look up',
    'what you say, and answer with one JSON file.',
    '',
    ...(old
      ? [
          `It takes the place of \`${old.id}\`${old.file ? `, the page \`${old.file}\` of the package. Carry over all it says that is still right: every place, price, photo and link` : ''}. Keep that \`id\`.`,
          '',
        ]
      : []),
    `${partyOf(trip)} travelling${trip.startDate ? `, ${shortDate(trip.startDate)} ${trip.startDate.slice(0, 4)} to ${shortDate(tripDate(trip, trip.dayCount - 1))}` : ''}. The trip adds up in ${trip.currency}.`,
    `Known currencies: ${tripCurrencies(trip).join(', ')}. For any other add \`rate\`: what 1 of it costs in ${trip.currency}.`,
    '',
    '## The parts',
    '',
    ...PART_TYPES.map((type) => `- **\`${type}\`**: ${PART_WORDS[type]}`),
    '',
    '```json',
    JSON.stringify(EXAMPLE_GUIDE, null, 2),
    '```',
    '',
    `- Up to ${MAX_PARTS} parts. Any may have a \`title\` and an \`id\`. \`"fold": true\` keeps one with a title shut until it is opened: use it`,
    '  for what few will read, so the guide starts short.',
    '- A price is for one person. `covers` is how many people one is for, and `"who": "party"` one for everybody. Never',
    '  multiply by the people yourself. `"basis": "estimate"` is for a price nobody saw.',
    '- `tone` is `good`, `check` or `bad`.',
    '- Point at what the trip has instead of saying it again: `see` on a card takes its name, pictures, place and price from',
    `  there, and \`[words](${TRIP_LINK}decision/hotel)\` in a text is a link to it.`,
    '- What people have to choose between is not a guide. Hand that in as research, so it is priced through the trip.',
    '- No names, booking numbers or payment details.',
    '',
    '## What the trip has',
    '',
    ...tripDecisions(trip).flatMap((decision) => {
      const taken = decision.options.find(({ id }) => id === now.chosen[decision.id])
      return [
        `- \`decision/${decision.id}\`: ${decision.title}, ${decision.options.length} options${taken ? `, now \`decision/${decision.id}/${taken.id}\` ${taken.title}` : ''}`,
      ]
    }),
    ...tripThings(trip).map(({ id, title }) => `- \`things/${id}\`: ${title}`),
    ...trip.comparisons.map(({ id, title }) => `- \`compare/${id}\`: ${title}`),
    ...guides.map(({ id, title }) => `- \`guide/${id}\`: ${title}`),
    '',
  ].join('\n')
}

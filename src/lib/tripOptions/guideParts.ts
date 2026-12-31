/**
 * What a guide is made of. A guide is a list of parts of a few known kinds, each data that the page draws itself, so
 * every guide looks and works like the rest of the page, can be searched, and holds nobody's program. Anything that is
 * wrong is left out; `wrong` hears why, for whoever is writing one. Pure and DOM-free.
 */
import { asRecord, cleanText } from '../library/model'
import { newKey } from './keys'
import type { LngLat, MoneyIn, TripLink, TripPhoto } from './model'
import {
  TITLE,
  filled,
  inside,
  isKey,
  list,
  readFacts,
  readLinks,
  readLngLat,
  readMoneyIn,
  readPhoto,
  some,
  text,
  whole,
} from './readers'

export const MAX_PARTS = 60
export const MAX_CARDS = 200

/** How a card or a note is meant: a yes, a no, or something to look out for. Plain when left out. */
export const TONES = ['good', 'check', 'bad'] as const
export type Tone = (typeof TONES)[number]

/** What one costs, one each unless it says otherwise. The page works it out for everyone travelling. */
export interface GuidePrice extends MoneyIn {
  amount: number
  who?: 'party'
  /** How many people one is for: 2 for a room for two. */
  covers?: number
  basis?: 'estimate'
  note?: string
}

export const STEP_BY = ['walk', 'train', 'bus', 'tram', 'boat', 'car', 'bike', 'plane'] as const
export interface GuideStep {
  title: string
  text?: string
  by?: (typeof STEP_BY)[number]
  price?: GuidePrice
  links?: TripLink[]
}

export interface GuideCard {
  id: string
  title: string
  /** Over the title: a day, a kind, a rank. */
  label?: string
  badge?: string
  tone?: Tone
  text?: string
  price?: GuidePrice
  facts?: [string, string][]
  steps?: GuideStep[]
  photos?: TripPhoto[]
  links?: TripLink[]
  at?: LngLat
  /** What it is about, as a path of the library: its name, pictures, place and price come from there when left out. */
  see?: string
}

/** One thing to switch on in a sum: `change` is what it does to the price, below 0 when it saves. */
export interface GuideChoice {
  id: string
  label: string
  text?: string
  change: number
  on?: true
}

export interface TableColumn {
  label: string
  as?: 'money' | 'number'
  /** For money, the currency of the file: that of the trip when left out. */
  currency?: string
  unit?: string
}
export type TableCell = string | number | null

interface PartKinds {
  text: { text: string }
  note: { text: string; tone?: Tone }
  facts: { facts: [string, string][] }
  steps: { steps: GuideStep[]; text?: string }
  cards: {
    text?: string
    cards: GuideCard[]
    /** Facts of the cards to choose by, each a list of its own. */
    filters?: string[]
  }
  table: { text?: string; columns: TableColumn[]; rows: TableCell[][] }
  chart: {
    text?: string
    kind: 'bar' | 'line'
    labels: string[]
    series: { label: string; values: (number | null)[] }[]
    currency?: string
    unit?: string
  }
  sum: { text?: string; label: string; price: GuidePrice; choices: GuideChoice[] }
  photos: { photos: TripPhoto[] }
  see: { text?: string; see: string[] }
}
export type GuidePartType = keyof PartKinds
export type PartOf<K extends GuidePartType> = PartKinds[K] & {
  type: K
  id: string
  title?: string
  /** Folded until it is opened, for what few will read. */
  fold?: true
}
export type GuidePart = { [K in GuidePartType]: PartOf<K> }[GuidePartType]

/** What each kind is for, in the words the brief gives an agent. */
export const PART_WORDS: Record<GuidePartType, string> = {
  text: '`text`: a paragraph or a short list, as Markdown.',
  note: '`text` that must not be missed, with a `tone` when it is a warning.',
  facts: '`facts`: pairs of a name and a short value.',
  steps:
    '`steps` in order, each with a `title` and if it helps `text`, `by` (how you travel), `price` and `links`: a route, or things to do first.',
  cards:
    '`cards` for places, days or offers to look through. Each has a `title`, and if it helps `label`, `badge`, `tone`, `text`, `price`, `facts`, `steps`, `photos`, `links` and `at` ([longitude, latitude], for the map). `filters` names the facts to choose by.',
  table:
    '`columns` and `rows`, for amounts side by side. A column is `"as": "money"` or `"number"`, with a `currency` or a `unit`, and its cells are numbers.',
  chart: '`labels` and `series`, as a `bar` or `line` in `kind`, with a `currency` or a `unit`.',
  sum: 'a sum with switches: `label` and `price` are the start, and each of `choices` has a `label` and a `change`, below 0 when it saves.',
  photos: '`photos`, each a `src` with a `title`, `credit` and `source`.',
  see: '`see`: paths of what the trip has already, drawn from the trip so they are never out of date.',
}
export const PART_TYPES = Object.keys(PART_WORDS) as GuidePartType[]

type Raw = Record<string, unknown>
type Wrong = (words: string) => void

/** The same list read one by one, with a word on each that could not be. */
function each<T>(
  value: unknown,
  limit: number,
  what: string,
  wrong: Wrong,
  read: (raw: Raw, wrong: Wrong) => T | string,
): T[] {
  if (value !== undefined && !Array.isArray(value)) wrong(`${what}s must be a list.`)
  const given = Array.isArray(value) ? (value as unknown[]) : []
  if (given.length > limit) wrong(`at most ${limit} ${what}s.`)
  return given.slice(0, limit).flatMap((entry, index) => {
    const raw = asRecord(entry)
    const name = `${what} ${index + 1}${raw?.title || raw?.label ? ` (${cleanText(raw.title ?? raw.label, 60)})` : ''}`
    const item = raw ? read(raw, (words) => wrong(`${name}: ${words}`)) : 'must be an object.'
    if (typeof item !== 'string') return [item]
    wrong(`${name}: ${item}`)
    return []
  })
}

/** Markdown, without any HTML: the page would not show it. */
function words(value: unknown, wrong: Wrong, name = 'text') {
  const found = text(value)
  if (value !== undefined && !found) wrong(`${name} must be words.`)
  if (found && /<\/?[a-z][a-z\d-]*(\s[^>]*)?>/i.test(found)) wrong(`${name} is Markdown, without HTML.`)
  return found
}
function toneOf(raw: Raw, wrong: Wrong) {
  const tone = TONES.find((name) => name === raw.tone)
  if (raw.tone !== undefined && !tone) wrong(`tone is ${TONES.join(', ')} or left out.`)
  return tone
}

function readPrice(value: unknown, wrong: Wrong): GuidePrice | undefined {
  if (value === undefined) return undefined
  const raw = asRecord(value) ?? { amount: value }
  const amount = inside(raw.amount, 0, 1e10)
  if (amount === undefined) {
    wrong('price needs an amount from 0.')
    return undefined
  }
  const money = readMoneyIn(raw)
  if (raw.currency !== undefined && !money.currency) wrong('currency is three letters, such as CAD.')
  return filled<GuidePrice>({
    amount,
    ...money,
    who: raw.who === 'party' ? 'party' : undefined,
    covers: whole(raw.covers, 1, 100),
    basis: raw.basis === 'estimate' ? 'estimate' : undefined,
    note: text(raw.note, TITLE),
  })
}

function factsOf(raw: Raw, wrong: Wrong) {
  const facts = readFacts(raw.facts)
  if (raw.facts !== undefined && facts?.length !== list(raw.facts, 1000).length)
    wrong('facts are up to 20 pairs of words: [["Open", "09:00 to 17:00"]].')
  return facts
}
function linksOf(raw: Raw, wrong: Wrong) {
  const links = readLinks(raw.links)
  if (links.length !== list(raw.links, 1000).length) wrong('each link needs a title and an http address in url.')
  return some(links)
}
const photosOf = (raw: Raw, wrong: Wrong) =>
  some(
    each(
      raw.photos,
      60,
      'photo',
      wrong,
      (photo) => readPhoto(photo) ?? 'src must be an https address or a picture in the package.',
    ),
  )

const stepsOf = (raw: Raw, wrong: Wrong) =>
  some(
    each(raw.steps, 40, 'step', wrong, (step, bad): GuideStep | string => {
      const title = text(step.title, TITLE)
      const by = STEP_BY.find((name) => name === step.by)
      if (step.by !== undefined && !by) bad(`by is one of ${STEP_BY.join(', ')}.`)
      return title
        ? filled<GuideStep>({
            title,
            text: words(step.text, bad),
            by,
            price: readPrice(step.price, bad),
            links: linksOf(step, bad),
          })
        : 'needs a title.'
    }),
  )

const isPath = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z]+(\/[\w.-]{1,80}){0,2}$/.test(value)

function cardsOf(raw: Raw, wrong: Wrong, used: Set<string>) {
  return each(raw.cards, MAX_CARDS, 'card', wrong, (card, bad): GuideCard | string => {
    const see = isPath(card.see) ? card.see : undefined
    if (card.see !== undefined && !see) bad('see is a path such as decision/hotel/harbour.')
    const title = text(card.title, TITLE)
    if (!title && !see) return 'needs a title, or see for one of the trip.'
    const at = readLngLat(card.at)
    if (card.at !== undefined && !at) bad('at is [longitude, latitude].')
    return filled<GuideCard>({
      id: keyOf(card.id, title ?? see!, used, bad),
      title: title ?? '',
      label: text(card.label, TITLE),
      badge: text(card.badge, 60),
      tone: toneOf(card, bad),
      text: words(card.text, bad),
      price: readPrice(card.price, bad),
      facts: factsOf(card, bad),
      steps: stepsOf(card, bad),
      photos: photosOf(card, bad),
      links: linksOf(card, bad),
      at,
      see,
    })
  })
}

/** Its own id, or one from its name. Parts and cards share them, so that either can be opened by a link. */
function keyOf(id: unknown, name: string, used: Set<string>, wrong: Wrong) {
  if (id !== undefined && !isKey(id)) wrong('id is letters, digits, dots and dashes.')
  if (isKey(id) && used.has(id)) wrong(`"${id}" is used twice.`)
  const key = isKey(id) && !used.has(id) ? id : newKey(name, used)
  used.add(key)
  return key
}

const READERS: { [K in GuidePartType]: (raw: Raw, wrong: Wrong, used: Set<string>) => PartKinds[K] | string } = {
  text: (raw, wrong) => ({ text: words(raw.text, wrong) ?? '' }),
  note: (raw, wrong) => filled({ text: words(raw.text, wrong) ?? '', tone: toneOf(raw, wrong) }),
  facts: (raw, wrong) => ({ facts: factsOf(raw, wrong) ?? [] }),
  steps: (raw, wrong) => filled({ text: words(raw.text, wrong), steps: stepsOf(raw, wrong) ?? [] }),
  cards(raw, wrong, used) {
    const cards = cardsOf(raw, wrong, used)
    const named = new Set(cards.flatMap(({ facts }) => facts?.map(([label]) => label) ?? []))
    // One about something of the trip has the facts of that.
    const borrows = cards.some(({ see }) => see)
    const filters = list(raw.filters, 6).filter(
      (name): name is string => typeof name === 'string' && (named.has(name) || (borrows && !!name)),
    )
    if (filters.length !== list(raw.filters, 100).length) wrong('filters are up to 6 names of facts the cards have.')
    return filled({ text: words(raw.text, wrong), cards, filters: some(filters) })
  },
  table(raw, wrong) {
    const columns = each(raw.columns, 12, 'column', wrong, (column, bad): TableColumn | string => {
      const label = text(column.label, 80)
      const { currency } = readMoneyIn(column)
      if (column.currency !== undefined && !currency) bad('currency is three letters, such as CAD.')
      return label
        ? filled<TableColumn>({
            label,
            as: column.as === 'money' || column.as === 'number' ? column.as : undefined,
            currency,
            unit: text(column.unit, 40),
          })
        : 'needs a label.'
    })
    const given = list(raw.rows, 300)
    if (list(raw.rows, 1000).length > 300) wrong('at most 300 rows.')
    const rows = given.flatMap((row, index) => {
      const cells = list(row, 12)
      if (cells.length !== columns.length) {
        wrong(`row ${index + 1} has ${cells.length} cells for ${columns.length} columns.`)
        return []
      }
      return [
        cells.map((cell, at): TableCell => {
          if (cell === null) return null
          const read = columns[at].as ? inside(cell, -1e12, 1e12) : typeof cell === 'number' ? cell : text(cell, 1000)
          if (read === undefined && cell !== '')
            wrong(`row ${index + 1}, ${columns[at].label}: ${columns[at].as ? 'a number or null' : 'words or null'}.`)
          return read ?? null
        }),
      ]
    })
    return columns.length && rows.length
      ? filled({ text: words(raw.text, wrong), columns, rows })
      : 'needs columns and rows.'
  },
  chart(raw, wrong) {
    const labels = list(raw.labels, 100).map((label) => cleanText(label, 80))
    const { currency } = readMoneyIn(raw)
    const series = each(raw.series, 6, 'series', wrong, (item) => {
      const values = list(item.values, 100).map((value) => inside(value, -1e12, 1e12) ?? null)
      const label = text(item.label, 80)
      return label && values.length === labels.length
        ? { label, values }
        : `needs a label and ${labels.length} values, one for each of the labels.`
    })
    return labels.length && series.length
      ? filled({
          text: words(raw.text, wrong),
          kind: raw.kind === 'line' ? ('line' as const) : ('bar' as const),
          labels,
          series,
          currency,
          unit: text(raw.unit, 40),
        })
      : 'needs labels and series.'
  },
  sum(raw, wrong) {
    const price = readPrice(raw.price, wrong)
    const label = text(raw.label, TITLE)
    const used = new Set<string>()
    const choices = each(raw.choices, 20, 'choice', wrong, (choice, bad): GuideChoice | string => {
      const [name, change] = [text(choice.label, TITLE), inside(choice.change, -1e10, 1e10)]
      return name && change !== undefined
        ? filled<GuideChoice>({
            id: keyOf(choice.id, name, used, bad),
            label: name,
            text: words(choice.text, bad),
            change,
            on: choice.on === true || undefined,
          })
        : 'needs a label and a change.'
    })
    return price && label && choices.length
      ? filled({ text: words(raw.text, wrong), label, price, choices })
      : 'needs a label, a price and choices.'
  },
  photos: (raw, wrong) => ({ photos: photosOf(raw, wrong) ?? [] }),
  see(raw, wrong) {
    const see = list(raw.see, 40).filter(isPath)
    if (see.length !== list(raw.see, 1000).length) wrong('see is up to 40 paths such as decision/hotel.')
    return filled({ text: words(raw.text, wrong), see })
  },
}

/** A part of words or of a list has nothing to show without them. */
const isEmpty = (part: GuidePart) => {
  if (part.type === 'chart' || part.type === 'table' || part.type === 'sum') return false
  return !(part.type === 'note' ? part.text : (part as unknown as Record<string, string | unknown[]>)[part.type]).length
}

export function readGuideParts(value: unknown, wrong: Wrong = () => undefined): GuidePart[] {
  const used = new Set<string>()
  return each(value, MAX_PARTS, 'part', wrong, (raw, bad): GuidePart | string => {
    const type = PART_TYPES.find((name) => name === raw.type)
    if (!type) return `type is one of ${PART_TYPES.join(', ')}.`
    const title = text(raw.title, TITLE)
    const id = keyOf(raw.id, title ?? type, used, bad)
    const read = READERS[type](raw, bad, used)
    if (typeof read === 'string') return read
    // Each reader gives the fields of its own type, which the compiler cannot follow through the table.
    const part = filled({ type, id, title, fold: raw.fold === true && title ? true : undefined, ...read }) as GuidePart
    return isEmpty(part) ? `needs ${type === 'note' ? 'text' : type}.` : part
  })
}

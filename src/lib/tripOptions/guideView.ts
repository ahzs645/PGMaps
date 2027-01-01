/** What the parts of a guide come to on this trip: prices for the people travelling, and cards about what it has. Pure. */
import { inTrip } from './currency'
import type { GuideCard, GuidePrice, PartOf } from './guideParts'
import { libraryPath, readLibraryPath, type LibraryAt } from './library'
import type { TripDecision, TripOption, TripOptions } from './model'
import { partyOf } from './party'
import { findOption, tripDecisions, type OptionPrice } from './resolve'
import { workRule } from './rules'
import { findThing } from './things'
import { tripPlaces } from './places'

export interface WorkedPrice {
  /** One of it, and what everyone travelling needs, in the trip's currency. */
  one: number
  all: number
  /** How many people one is for, or none when it is for everybody. */
  covers?: number
  people: number
}
export function workPrice(trip: TripOptions, price: GuidePrice): WorkedPrice {
  return {
    one: inTrip(trip, price.amount, price),
    all: workRule(trip, { label: '', ...price }).amount,
    covers: price.who === 'party' ? undefined : (price.covers ?? 1),
    people: partyOf(trip),
  }
}

/** The price of a sum with these choices on. It never goes below nothing. */
export function sumPrice({ price, choices }: PartOf<'sum'>, on: ReadonlySet<string>): GuidePrice {
  const change = choices.reduce((total, choice) => total + (on.has(choice.id) ? choice.change : 0), 0)
  return { ...price, amount: Math.max(0, price.amount + change) }
}

export interface CardSource {
  at: LibraryAt
  decision?: TripDecision
  option?: TripOption
}
/** What a card is about, when the trip still has it. */
export function cardSource(trip: TripOptions, { see }: Pick<GuideCard, 'see'>): CardSource | undefined {
  const at = see ? readLibraryPath(see) : null
  if (!at) return undefined
  if (at.kind !== 'decision') return { at }
  const decision = tripDecisions(trip).find(({ id }) => id === at.id)
  if (!decision) return undefined
  const option = findOption(decision, at.item)
  return at.item && !option ? undefined : { at, decision, option }
}

/** A card with what it leaves out taken from the option or the thing it is about. */
export function completeCard(trip: TripOptions, card: GuideCard, filters: string[] = []): GuideCard {
  const source = cardSource(trip, card)
  if (!source) return card
  const thing = source.at.kind === 'things' && source.at.id ? findThing(trip, source.at.id) : undefined
  const from = source.option ?? thing
  if (!from) return { ...card, title: card.title || source.decision?.title || '' }
  const said = new Set(card.facts?.map(([label]) => label))
  const group = source.option?.group
  const like = group ? (source.decision?.options.filter((option) => option.group === group) ?? []) : []
  const facts = [
    ...(card.facts ?? []),
    ...(from.facts ?? []).filter(([label]) => filters.includes(label) && !said.has(label)),
  ]
  return {
    ...card,
    title: card.title || from.title,
    badge: card.badge ?? source.option?.badge,
    text: card.text ?? from.summary,
    photos: card.photos ?? from.photos ?? like.find(({ photos }) => photos?.length)?.photos,
    at: card.at ?? from.at ?? (from.place ? tripPlaces(trip)[from.place]?.at : undefined),
    ...(facts.length ? { facts } : {}),
  }
}

/** The least a card's option costs, its other rates counted, from the options priced already. */
export function leastOf(rows: OptionPrice[], option: TripOption): { own: number; more: number } | undefined {
  const like = rows.filter(
    (row) => row.option.id === option.id || (!!option.group && row.option.group === option.group),
  )
  return like.length ? { own: Math.min(...like.map(({ own }) => own)), more: like.length - 1 } : undefined
}

/** The values each filter offers, in the order the cards have them. */
export const cardFilters = (cards: GuideCard[], filters: string[] = []) =>
  filters
    .map((label) => ({ label, values: [...new Set(cards.flatMap((card) => factIn(card, label) ?? []))] }))
    .filter(({ values }) => values.length > 1)
export const factIn = ({ facts }: GuideCard, label: string) => facts?.find(([name]) => name === label)?.[1]
export const fitsKinds = (card: GuideCard, kinds: Record<string, string>) =>
  Object.entries(kinds).every(([label, want]) => !want || factIn(card, label) === want)

/** A link of a guide to something of the trip: `trip:decision/hotel`. */
export const TRIP_LINK = 'trip:'
export const tripLink = (href: string): LibraryAt | null =>
  href.startsWith(TRIP_LINK) ? readLibraryPath(href.slice(TRIP_LINK.length)) : null
export const guidePath = (id: string, item?: string) => libraryPath({ kind: 'guide', id, item })

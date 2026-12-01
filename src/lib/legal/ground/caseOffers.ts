/**
 * What a ground read offers a review case's questions: for each fact a read can bear on, the
 * mapped candidate (`landCandidates`, `orderAreaCandidates`) with what it rests on, and what the
 * read could not settle. The block planner and the legal review tool both read their offers here,
 * so a case and a block on the same ground are offered the same answers.
 *
 * An offer answers nothing: only the reviewer's **Use** sets the fact, with the offer's basis as its
 * evidence. A read that is not current for the case (another footprint, another date) offers
 * nothing; the caller says why in `stale`.
 *
 * DOM- and network-free.
 */
import { releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { setLinkedFact } from '../review/linkedFacts'
import type { ReviewCase } from '../review/reviewCase'
import type { GroundRead } from './groundRecord'
import { landCandidates, LAND_STATUS_INSTRUMENT, MINERAL_TENURE_INSTRUMENT } from './landCandidates'
import { MACKENZIE_INSTRUMENT, OLD_GROWTH_INSTRUMENT, orderAreaCandidates } from './orderAreaCandidates'

/** Historical reviews must not read the 2010 Mackenzie table or today's mapped offers. */
export const mackenzieNeedsOriginalRecords = (review?: Pick<ReviewCase, 'date' | 'selected'>) =>
  !!review && (review.date < '2010-10-07' || review.selected.includes('bc.mackenzie.biodiversity@1.2.20080501'))

export const MACKENZIE_ORIGINAL_RECORDS =
  'Use the original 2008 order’s Map #1 and Table 2 and dated land and forest records. The 2010 calculation and current mapped offers are not evidence for this version.'

/** What to read before an offer can be made; `lead` names where the tool reads the ground. */
export const readLandFirst = (lead: string) =>
  `${lead} for mapped private and federal parcels, reserves, national parks, treaty land, licence areas and mineral tenures.`
export const readAreasFirst = (lead: string) =>
  `${lead} for the landscape units, legal objectives, legal OGMAs and candidate old forest areas mapped on the block.`

/** Questions no public layer answers, with where the answer is found. */
export const NOT_MAPPED: Readonly<Record<string, string>> = {
  'managed-forest':
    'Not mapped publicly: the classification is BC Assessment’s, and the commitment the Private Managed Forest Land Council’s. Ask the owner or the council.',
  'timber-reserved': 'In the Crown grant and the title. ParcelMap BC holds no reservation.',
  'adjacent-crown': 'Read the parcels round the block on the map, or the survey plan.',
  'in-production': 'Mineral Titles Online shows the title, its holder’s work and any Mines Act permit.',
  pit: 'A pit inside the road’s clearing is still a place dug for gravel or rock.',
}
const NOT_MAPPED_UNDER: Readonly<Record<string, string>> = {
  'managed-forest': LAND_STATUS_INSTRUMENT,
  'timber-reserved': LAND_STATUS_INSTRUMENT,
  'adjacent-crown': LAND_STATUS_INSTRUMENT,
  'in-production': MINERAL_TENURE_INSTRUMENT,
  pit: MINERAL_TENURE_INSTRUMENT,
}

/** The facts an order covering part of the region asks about its own reach, by instrument. */
export const AREA_FACTS = [
  [MACKENZIE_INSTRUMENT, ['applies', 'wildlands']],
  [
    OLD_GROWTH_INSTRUMENT,
    ['mackenzie-district', 'obo-fox', 'mugaha', 'pg-tsa', 'cofa', 'ogma-order', 'nsog-listed', 'nsog-emphasis'],
  ],
] as const

/** One question a read bears on, under the release that asks it. */
export interface FactOffer {
  /** `land` for land status and mineral title, `area` for an order's reach. */
  kind: 'land' | 'area'
  pack: Pack
  fact: string
  /** The fact's own label, for a list away from the question. */
  label: string
  /** What the read offers, when it offers an answer. */
  offer?: { value: Scalar; shown: string; basis: string }
  /** What the read could not settle, or why it offers nothing. */
  notes: string[]
  /** The release already holds the offered answer. */
  answered: boolean
  /** The release holds another answer than the one offered. */
  differs: boolean
}

export interface CaseOffers {
  /** The day the ground was read; absent when no current read was given. */
  readOn?: string
  facts: FactOffer[]
  /** One line for each question no public layer answers, by fact id. */
  notMapped: Record<string, string>
}

const shownValue = (value: Scalar) => (typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value))

/** The note lines `landCandidates` gives, sorted to the question each bears on. */
const landNotesFor = (fact: string, notes: string[]) =>
  notes.filter((n) =>
    fact === 'mineral-title' ? /mineral/i.test(n) : fact === 'land' ? !/licence|mineral/i.test(n) : /licence/i.test(n),
  )

/**
 * The offers a ground read makes to `review`'s questions. `read` is the case's current read (or
 * undefined).
 */
export function caseOffers(
  review: ReviewCase,
  library: readonly Pack[],
  read: GroundRead | undefined,
  {
    stale = '',
    lead = 'Read the ground',
  }: {
    /** Why a read held is not current, put before the line asking for a read. */
    stale?: string
    /** How the tool's own control is named in that line ("Read On this ground, below,"). */
    lead?: string
  } = {},
): CaseOffers {
  const selected = (id: string) => library.find((p) => p.id === id && review.selected.includes(releaseKey(p)))
  const held = (pack: Pack, fact: string) => review.sets[releaseKey(pack)]?.facts.find((f) => f.id === fact)?.value
  const labelOf = (pack: Pack, fact: string) => pack.facts.find((f) => f.id === fact)?.label ?? fact
  const facts: FactOffer[] = []
  const entry = (
    kind: FactOffer['kind'],
    pack: Pack,
    fact: string,
    offer: { value: Scalar; basis: string } | undefined,
    notes: string[],
  ) => {
    const has = held(pack, fact)
    facts.push({
      kind,
      pack,
      fact,
      label: labelOf(pack, fact),
      ...(offer ? { offer: { ...offer, shown: shownValue(offer.value) } } : {}),
      notes,
      answered: offer !== undefined && has === offer.value,
      differs: offer !== undefined && has !== undefined && has !== offer.value,
    })
  }

  const land = landCandidates(read)
  for (const [instrument, ids] of [
    [LAND_STATUS_INSTRUMENT, ['land', 'licence-area']],
    [MINERAL_TENURE_INSTRUMENT, ['mineral-title']],
  ] as const) {
    const pack = selected(instrument)
    if (!pack) continue
    for (const fact of ids) {
      if (!pack.facts.some((f) => f.id === fact)) continue
      if (!land) {
        entry('land', pack, fact, undefined, [stale + readLandFirst(lead)])
        continue
      }
      entry(
        'land',
        pack,
        fact,
        land.offers.find((o) => o.fact === fact),
        landNotesFor(fact, land.notes),
      )
    }
  }

  const area = orderAreaCandidates(read)
  for (const [instrument, ids] of AREA_FACTS) {
    const pack = selected(instrument)
    if (!pack) continue
    for (const fact of ids) {
      if (!pack.facts.some((f) => f.id === fact)) continue
      if (instrument === MACKENZIE_INSTRUMENT && mackenzieNeedsOriginalRecords(review)) {
        entry('area', pack, fact, undefined, [MACKENZIE_ORIGINAL_RECORDS])
        continue
      }
      if (!area) {
        entry('area', pack, fact, undefined, [stale + readAreasFirst(lead)])
        continue
      }
      entry(
        'area',
        pack,
        fact,
        area.offers.find((o) => o.instrument === instrument && o.fact === fact),
        area.notes[`${instrument}:${fact}`] ?? [],
      )
    }
  }

  const notMapped: Record<string, string> = {}
  for (const [fact, text] of Object.entries(NOT_MAPPED)) {
    const pack = selected(NOT_MAPPED_UNDER[fact])
    if (pack?.facts.some((f) => f.id === fact)) notMapped[fact] = text
  }
  return { ...(read ? { readOn: read.readOn } : {}), facts, notMapped }
}

/** The evidence an answer taken from an offer carries. */
export const offerEvidence = (readOn: string, basis: string) => `Mapped on ${readOn}: ${basis}`

/**
 * The review with an offer used: the fact set under its release, and copied to the releases asking
 * the same question (`setLinkedFact`), each with the offer's basis as its evidence. Called only on
 * the reviewer's **Use**.
 */
export function takeOffer(
  review: ReviewCase,
  library: readonly Pack[],
  offer: FactOffer,
  readOn: string,
  enteredIn?: string,
): ReviewCase {
  if (!offer.offer) return review
  const packs = library.filter((p) => review.selected.includes(releaseKey(p)))
  return setLinkedFact(review, packs, offer.pack, offer.fact, offer.offer.value, {
    evidence: offerEvidence(readOn, offer.offer.basis),
    ...(enteredIn ? { enteredIn } : {}),
  })
}

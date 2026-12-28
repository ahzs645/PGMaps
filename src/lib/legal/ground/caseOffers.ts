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
import { isMapEvidence, MAPPED } from '../review/caseEdits'
import { releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import { groundInstrument, groundLayer, type GroundLayer } from '../groundInstruments'
import { evidenceAids } from '../readingAids'
import { setLinkedFact } from '../review/linkedFacts'
import type { ExceptionSignal, ReviewCase } from '../review/reviewCase'
import { REVIEW_SCOPES, scopeInstruments, type ReviewScopeId } from '../review/scopes'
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

/** Ground catalogue layers consulted for each land or tenure question. */
const landSourceLayers: Record<string, readonly string[]> = {
  land: ['private', 'indian-reserves', 'national-parks', 'treaty-lands'],
  'licence-area': ['tfl', 'managed-licences'],
  'mineral-title': ['mineral-tenure'],
}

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
  /** Datasets for the question, available even before a footprint is read. */
  sources: Pick<GroundLayer, 'title' | 'catalogue'>[]
  /** The release already holds the offered answer. */
  answered: boolean
  /** The release holds another answer than the one offered. */
  differs: boolean
  /** The answer held came from a map, so a newer read may replace it. */
  mapped: boolean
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
  const held = (pack: Pack, fact: string) => review.sets[releaseKey(pack)]?.facts.find((f) => f.id === fact)
  const labelOf = (pack: Pack, fact: string) => pack.facts.find((f) => f.id === fact)?.label ?? fact
  const facts: FactOffer[] = []
  const entry = (
    kind: FactOffer['kind'],
    pack: Pack,
    fact: string,
    offer: { value: Scalar; basis: string } | undefined,
    notes: string[],
  ) => {
    const fromHeld = held(pack, fact)
    const has = fromHeld?.value
    facts.push({
      kind,
      pack,
      fact,
      label: labelOf(pack, fact),
      sources: kind === 'land' ? landSourceLayers[fact].map((id) => groundLayer(id)!) : [],
      ...(offer ? { offer: { ...offer, shown: shownValue(offer.value) } } : {}),
      notes,
      answered: offer !== undefined && has === offer.value,
      differs: offer !== undefined && has !== undefined && has !== offer.value,
      mapped: isMapEvidence(fromHeld?.evidence),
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

export { isMapEvidence }
/** The evidence an answer taken from an offer carries. */
export const offerEvidence = (readOn: string, basis: string, sources: FactOffer['sources'] = []) =>
  [`${MAPPED}${readOn}: ${basis}`, ...sources.map((s) => `${s.title}: ${s.catalogue}`)].join('\n')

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
    evidence: offerEvidence(readOn, offer.offer.basis, offer.sources),
    ...(enteredIn ? { enteredIn } : {}),
  })
}

/**
 * The review with the reviewer's own answer to a question the map offers one for (the offer row's pencil): set under
 * its release and copied to the releases asking the same, as an answer given under the question is. It records no
 * mapped evidence, because the answer is the reviewer's and not the map's; `undefined` takes the answer back.
 */
export function answerOffered(
  review: ReviewCase,
  library: readonly Pack[],
  offer: Pick<FactOffer, 'pack' | 'fact'>,
  value: Scalar | undefined,
  enteredIn?: string,
): ReviewCase {
  const packs = library.filter((p) => review.selected.includes(releaseKey(p)))
  return setLinkedFact(review, packs, offer.pack, offer.fact, value, enteredIn ? { enteredIn } : {})
}

/** What the map would answer, by release key and fact id, with the evidence **Use** would record. */
export type SuggestedAnswers = Record<string, Record<string, { value: Scalar; evidence: string }>>

/** The offers on questions still unanswered, or answered from an earlier map that said something else. */
export const offersLeft = (offers: CaseOffers) =>
  offers.readOn ? offers.facts.filter((item) => item.offer && !item.answered && (!item.differs || item.mapped)) : []
/** The review with every one of `offersLeft` used, each as **Use** takes it. */
export const takeEveryOffer = (review: ReviewCase, library: readonly Pack[], offers: CaseOffers) =>
  offersLeft(offers).reduce((next, item) => takeOffer(next, library, item, offers.readOn!), review)

/**
 * What the offers would answer if the reviewer used each one: every offer on a question still
 * unanswered, taken on a copy of the review exactly as **Use** takes it (`takeOffer`, so a question
 * other releases ask the same way gets the suggestion too), and only the facts that copy gains.
 * For drawing the route the suggestions would take beside the answers'; the review is never
 * changed, and an answer the reviewer gave, even one that differs, always stands.
 */
export function suggestedAnswers(review: ReviewCase, library: readonly Pack[], offers: CaseOffers): SuggestedAnswers {
  if (!offers.readOn) return {}
  const next = takeEveryOffer(review, library, offers)
  const out: SuggestedAnswers = {}
  for (const [key, set] of Object.entries(next.sets)) {
    const held = new Set((review.sets[key]?.facts ?? []).map((f) => f.id))
    for (const f of set.facts) {
      if (held.has(f.id) || f.value === null) continue
      ;(out[key] ??= {})[f.id] = { value: f.value, evidence: f.evidence ?? '' }
    }
  }
  return out
}

/** An instrument mapped on a case whose questions another scope's review asks. */
export interface ReviewedElsewhere {
  instrument: string
  label: string
  /** The releases it informs that this scope does not review. */
  packs: string[]
  /** The scopes that review them, in `REVIEW_SCOPES`' order. */
  scopes: ReviewScopeId[]
}

/**
 * Instruments the read found on the case's ground whose catalogue facts belong to releases another
 * scope reviews (the Prince George TSA biodiversity order's objectives are a Landscape case's; its
 * old forest in a COFA is the block's, through the old-growth release). A pointer, never a finding:
 * the case's own scope is the profile's list and stays as it is.
 */
export function reviewedElsewhere(read: GroundRead | undefined, scope: ReviewScopeId): ReviewedElsewhere[] {
  if (!read) return []
  const here = new Set(scopeInstruments(scope))
  const others = (Object.keys(REVIEW_SCOPES) as ReviewScopeId[]).filter((s) => s !== scope)
  const out: ReviewedElsewhere[] = []
  for (const r of read.instruments) {
    const entry = r.features.length ? groundInstrument(r.instrument) : undefined
    if (!entry) continue
    const packs = [...new Set(entry.facts.map((f) => f.pack))].filter((p) => !here.has(p))
    const scopes = others.filter((s) => packs.some((p) => scopeInstruments(s).includes(p)))
    if (scopes.length) out.push({ instrument: r.instrument, label: entry.label, packs, scopes })
  }
  return out
}

/** The Prince George TSA biodiversity order was signed, and took effect, on this day. */
/**
 * What a current ground read offers a claim's evidence: for each evidence reading aid holding on the
 * date (`readingAids.ts`), the ground instruments it names that the read maps on the shape. Evidence
 * only: offered once the reviewer has chosen that exception, added on their click to the aid's row,
 * and never a sign that the exception holds (an order mapped on a block says nothing of whether the
 * plan's strategy is consistent with it). Nothing before the aid's date.
 */
export function groundSignals(read: GroundRead | undefined, date: string): ExceptionSignal[] {
  if (!read) return []
  return evidenceAids(date).flatMap((aid) =>
    (aid.ground ?? []).flatMap((id) => {
      const mapped = read.instruments.find((r) => r.instrument === id && r.features.length)
      if (!mapped) return []
      const share = read.footprintHa > 0 ? Math.round((100 * mapped.coveredHa) / read.footprintHa) : undefined
      const name = groundInstrument(id)?.label ?? id
      return [
        {
          pack: aid.on.instrument,
          rule: aid.on.rule,
          exception: aid.on.exception,
          evidenceOnly: true,
          row: aid.label,
          record: `Ground read, ${read.readOn}`,
          date: read.readOn,
          text:
            `The ground read on ${read.readOn} maps the ${name} on ${mapped.coveredHa.toFixed(1)} ha of the ` +
            `shape${share === undefined ? '' : ` (${share}%)`}. ${aid.note}`,
        },
      ]
    }),
  )
}

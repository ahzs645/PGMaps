import { describe, expect, it } from 'vitest'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { withSignalEvidence } from '@/components/legal/ExceptionClaim'
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import { defaults } from '@/lib/legal/library'
import { evidenceRows } from '@/lib/legal/readingAids'
import { newReviewCase } from '@/lib/legal/review/scopes'
import {
  answerOffered,
  caseOffers,
  mackenzieNeedsOriginalRecords,
  groundSignals,
  NOT_MAPPED,
  reviewedElsewhere,
  suggestedAnswers,
  takeOffer,
} from './caseOffers'
import type { GroundRead } from './groundRecord'
import { LAND, LICENCE_AREAS } from './landCandidates'

const library = defaults
const DATE = '2026-11-27'
const review = newReviewCase('block', DATE, library)
const pack = (id: string) => library.find((p) => p.id === id && review.selected.includes(releaseKey(p)))!
const valueIn = (r: typeof review, id: string, fact: string) =>
  r.sets[releaseKey(pack(id))]?.facts.find((f) => f.id === fact)

/** A read of 40 ha with nothing mapped on it: no private, federal or treaty land, no licence area. */
const crownRead: GroundRead = {
  block: 'case-1',
  schedule: 'case',
  shape: 'case-1',
  footprint: 'sig',
  readOn: DATE,
  footprintHa: 40,
  catalogue: GROUND_CATALOGUE.version,
  instruments: [
    'private-land',
    'parcel-owner-unsettled',
    'federal-land',
    'mineral-placer-tenure',
    ...LICENCE_AREAS.map((l) => l.instrument),
  ].map((instrument) => ({ instrument, status: 'read' as const, features: [], coveredHa: 0 })),
  context: ['indian-reserves', 'national-parks', 'treaty-lands'].map((layer) => ({
    layer,
    status: 'read' as const,
    features: [],
    coveredHa: 0,
  })),
}

describe('the offers a ground read makes to a case', () => {
  it('asks for a read, naming the tool’s own control and why a held read is not current', () => {
    const offers = caseOffers(review, library, undefined, {
      stale: 'The shape changed. ',
      lead: 'Read the ground above',
    })
    const land = offers.facts.find((f) => f.fact === 'land')!
    expect(land.offer).toBeUndefined()
    expect(land.notes[0]).toMatch(/^The shape changed\. Read the ground above for mapped private/)
    expect(offers.readOn).toBeUndefined()
  })

  it('ties each question to the layers it reads even when the parcel lookup fails', () => {
    const failed: GroundRead = {
      ...crownRead,
      instruments: crownRead.instruments.map((r) => (r.instrument === 'private-land' ? { ...r, status: 'failed' } : r)),
    }
    const facts = caseOffers(review, library, failed).facts
    for (const [id, layers] of Object.entries({
      land: ['private', 'indian-reserves', 'national-parks', 'treaty-lands'],
      'licence-area': ['tfl', 'managed-licences'],
      'mineral-title': ['mineral-tenure'],
    })) {
      const item = facts.find((f) => f.fact === id)!
      expect(item.sources.map((s) => s.catalogue)).toEqual(
        layers.map((l) => GROUND_CATALOGUE.layers.find((s) => s.id === l)!.catalogue),
      )
    }
    expect(facts.find((f) => f.fact === 'land')?.offer).toBeUndefined()
  })

  it('offers land and licence answers from a current read, each with what it rests on', () => {
    const offers = caseOffers(review, library, crownRead)
    expect(offers.readOn).toBe(DATE)
    const land = offers.facts.find((f) => f.fact === 'land' && f.pack.id === 'bc.land-status')!
    expect(land.offer?.value).toBe(LAND.crown)
    expect(land.offer?.basis).toBeTruthy()
    expect(land.answered).toBe(false)
  })

  it('suggests what Use would answer, on a copy, and never over an answer given', () => {
    const offers = caseOffers(review, library, crownRead)
    const suggested = suggestedAnswers(review, library, offers)
    const own = suggested[releaseKey(pack('bc.land-status'))]?.land
    expect(own?.value).toBe(LAND.crown)
    expect(own?.evidence).toContain(`Mapped on ${DATE}`)
    // The questions other releases ask the same way are suggested too, as Use would copy them.
    expect(suggested[releaseKey(pack('bc.woodlot-practices'))]?.land?.value).toBe(LAND.crown)
    // The review itself is untouched.
    expect(valueIn(review, 'bc.land-status', 'land')).toBeUndefined()
    // An answer the reviewer gave stands, even one the map disagrees with.
    const land = offers.facts.find((f) => f.fact === 'land' && f.pack.id === 'bc.land-status')!
    const answered = takeOffer(review, library, { ...land, offer: { ...land.offer!, value: LAND.private } }, DATE)
    const again = suggestedAnswers(answered, library, caseOffers(answered, library, crownRead))
    expect(again[releaseKey(pack('bc.land-status'))]?.land).toBeUndefined()
    expect(suggestedAnswers(review, library, caseOffers(review, library, undefined))).toEqual({})
  })

  it('takes the reviewer’s own answer to an offered question as theirs, with no mapped evidence', () => {
    const offers = caseOffers(review, library, crownRead)
    const land = offers.facts.find((f) => f.fact === 'land' && f.pack.id === 'bc.land-status')!
    const own = answerOffered(review, library, land, LAND.private, 'the legal review tool')
    expect(valueIn(own, 'bc.land-status', 'land')?.value).toBe(LAND.private)
    expect(valueIn(own, 'bc.land-status', 'land')?.evidence ?? '').not.toContain('Mapped on')
    // Copied to the releases asking the same, as an answer given under the question is.
    expect(valueIn(own, 'bc.woodlot-practices', 'land')?.value).toBe(LAND.private)
    // The offer then differs from the answer held, and stays an offer.
    const after = caseOffers(own, library, crownRead).facts.find(
      (f) => f.fact === 'land' && f.pack.id === 'bc.land-status',
    )!
    expect(after.differs).toBe(true)
    expect(after.answered).toBe(false)
    // Taken back, the question is open again.
    expect(valueIn(answerOffered(own, library, land, undefined), 'bc.land-status', 'land')).toBeUndefined()
  })

  it('answers only on Use, copying to the releases asking the same and keeping the basis as evidence', () => {
    const offers = caseOffers(review, library, crownRead)
    const land = offers.facts.find((f) => f.fact === 'land' && f.pack.id === 'bc.land-status')!
    expect(valueIn(review, 'bc.land-status', 'land')).toBeUndefined()
    const used = takeOffer(review, library, land, offers.readOn!, 'the legal review tool')
    const own = valueIn(used, 'bc.land-status', 'land')!
    expect(own.value).toBe(LAND.crown)
    expect(own.evidence?.split('\n')[0]).toBe(`Mapped on ${DATE}: ${land.offer!.basis}`)
    for (const source of land.sources) expect(own.evidence).toContain(source.catalogue)
    // bc.private-managed-forest and bc.woodlot-practices ask the land question too (`sameAs`).
    for (const linked of ['bc.private-managed-forest', 'bc.woodlot-practices']) {
      const copy = valueIn(used, linked, 'land')
      expect(copy?.value).toBe(LAND.crown)
      expect(copy?.evidence).toContain(`Mapped on ${DATE}`)
    }
    const after = caseOffers(used, library, crownRead).facts.find(
      (f) => f.fact === 'land' && f.pack.id === 'bc.land-status',
    )!
    expect(after.answered).toBe(true)
  })

  it('says when the reviewer’s own answer differs from the map, without changing it', () => {
    const offers = caseOffers(review, library, crownRead)
    const land = offers.facts.find((f) => f.fact === 'land' && f.pack.id === 'bc.land-status')!
    const answered = takeOffer(review, library, { ...land, offer: { ...land.offer!, value: LAND.private } }, DATE)
    const again = caseOffers(answered, library, crownRead).facts.find(
      (f) => f.fact === 'land' && f.pack.id === 'bc.land-status',
    )!
    expect(again.differs).toBe(true)
    expect(valueIn(answered, 'bc.land-status', 'land')?.value).toBe(LAND.private)
  })

  it('lists the questions no public layer answers, only under releases the case uses', () => {
    const offers = caseOffers(review, library, crownRead)
    expect(offers.notMapped['managed-forest']).toBe(NOT_MAPPED['managed-forest'])
    const without = { ...review, selected: review.selected.filter((k) => !k.startsWith('bc.land-status@')) }
    expect(caseOffers(without, library, crownRead).notMapped['managed-forest']).toBeUndefined()
  })

  it('keeps today’s mapped offers away from a Mackenzie review dated before the 2010 amendment', () => {
    expect(mackenzieNeedsOriginalRecords({ date: '2009-06-01', selected: [] })).toBe(true)
    expect(mackenzieNeedsOriginalRecords({ date: DATE, selected: [] })).toBe(false)
  })
})

describe('instruments on the ground that another scope reviews', () => {
  const feature = { id: 'x', name: 'x', details: [], identifiers: [], overlapHa: 40, sharePercent: 100 }
  const withOrder: GroundRead = {
    ...crownRead,
    instruments: [
      ...crownRead.instruments,
      { instrument: 'pg-biodiversity', status: 'read', features: [feature], coveredHa: 40 },
      { instrument: 'ogma', status: 'read', features: [], coveredHa: 0 },
    ],
  }

  it('points a block case to the landscape case for the Prince George TSA order, and back', () => {
    expect(reviewedElsewhere(withOrder, 'block')).toEqual([
      expect.objectContaining({
        instrument: 'pg-biodiversity',
        packs: ['bc.pgtsa.biodiversity'],
        scopes: ['landscape'],
      }),
    ])
    expect(reviewedElsewhere(withOrder, 'landscape')).toEqual([
      expect.objectContaining({ instrument: 'pg-biodiversity', packs: ['bc.omineca.old-growth'], scopes: ['block'] }),
    ])
  })

  it('names nothing without a read or a mapped feature', () => {
    expect(reviewedElsewhere(undefined, 'block')).toEqual([])
    expect(reviewedElsewhere(crownRead, 'block')).toEqual([])
  })
})

describe('what a ground read says beside an exception', () => {
  const feature = { id: 'x', name: 'x', details: [], identifiers: [], overlapHa: 30, sharePercent: 75 }
  const withOrder: GroundRead = {
    ...crownRead,
    instruments: [
      ...crownRead.instruments,
      { instrument: 'pg-biodiversity', status: 'read', features: [feature], coveredHa: 30 },
    ],
  }

  it('offers the mapped Prince George TSA order to the 60 ha limit’s §12.4 claim, as evidence only', () => {
    const [signal] = groundSignals(withOrder, DATE)
    expect(signal).toMatchObject({ pack: 'bc.fppr', rule: 'limit-60', exception: 'fsp-result', evidenceOnly: true })
    expect(signal.text).toContain('30.0 ha of the shape (75%)')
    // The row is the reading aid's, asked beside the shipped release's own rows: the release is unchanged.
    const fppr = library.find((p) => p.id === 'bc.fppr' && p.version === '1.3.0')!
    const rule = fppr.rules.find((r) => r.id === 'limit-60')!
    const own = rule.exceptions!.find((x) => x.id === signal.exception)!.evidence!
    expect(own).not.toContain(signal.row)
    const asked = evidenceRows(fppr, rule, signal.exception, DATE)
    expect(asked).toEqual([...own, signal.row])
    // Used on the claim, it fills the aid's row; without the row asked it goes under Other evidence.
    const claim = { rule: 'limit-60', exception: 'fsp-result' }
    expect(withSignalEvidence(claim, signal, asked).evidence).toEqual([
      { label: signal.row, reference: signal.text, date: DATE },
    ])
    expect(withSignalEvidence(claim, signal, own).evidence?.[0].label).toBe('Other evidence')
    // Before the order, the row is not asked.
    expect(evidenceRows(fppr, rule, signal.exception, '2004-10-19')).toEqual(own)
  })

  it('says nothing without the order on the ground, or for a date before it', () => {
    expect(groundSignals(crownRead, DATE)).toEqual([])
    expect(groundSignals(undefined, DATE)).toEqual([])
    expect(groundSignals(withOrder, '2004-10-19')).toEqual([])
  })
})

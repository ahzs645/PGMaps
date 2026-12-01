import { describe, expect, it } from 'vitest'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import { defaults } from '@/lib/legal/library'
import { newReviewCase } from '@/lib/legal/review/scopes'
import { caseOffers, mackenzieNeedsOriginalRecords, NOT_MAPPED, takeOffer } from './caseOffers'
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
    'mineral-tenure',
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

  it('offers land and licence answers from a current read, each with what it rests on', () => {
    const offers = caseOffers(review, library, crownRead)
    expect(offers.readOn).toBe(DATE)
    const land = offers.facts.find((f) => f.fact === 'land' && f.pack.id === 'bc.land-status')!
    expect(land.offer?.value).toBe(LAND.crown)
    expect(land.offer?.basis).toBeTruthy()
    expect(land.answered).toBe(false)
  })

  it('answers only on Use, copying to the releases asking the same and keeping the basis as evidence', () => {
    const offers = caseOffers(review, library, crownRead)
    const land = offers.facts.find((f) => f.fact === 'land' && f.pack.id === 'bc.land-status')!
    expect(valueIn(review, 'bc.land-status', 'land')).toBeUndefined()
    const used = takeOffer(review, library, land, offers.readOn!, 'the legal review tool')
    const own = valueIn(used, 'bc.land-status', 'land')!
    expect(own.value).toBe(LAND.crown)
    expect(own.evidence).toBe(`Mapped on ${DATE}: ${land.offer!.basis}`)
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

import { describe, expect, it } from 'vitest'
import { createLocation } from './builder'
import { locationFromCoordinates } from './geocode'
import { quoteStatement } from './localGovernments'
import { organizations } from './organizations'
import { reasonFor } from './reasons'
import type { CandidateNation, RelationshipGraph, SourceKey } from './types'

const nation = { id: 'a', preferredName: 'Nation A', article: true }
const graph = {
  nations: [nation, { ...nation, id: 'b', preferredName: 'Nation B' }],
  sources: [{ id: 's', title: 'A university’s record', url: 'https://example.org' }],
} as unknown as RelationshipGraph
const org = (id: string) => organizations.find((item) => item.id === id)!

function reason(
  sources: Partial<Record<SourceKey, string>>,
  {
    placeId = 'campus',
    includedIn,
    ...candidate
  }: Partial<CandidateNation> & { placeId?: string; includedIn?: string } = {},
) {
  const location = createLocation(locationFromCoordinates({ latitude: 49.9, longitude: -119.5 }))
  location.match = {
    place: { id: placeId },
    relationships: [{ nationIds: ['a'], sourceRefs: ['s'], includedIn }],
  } as unknown as typeof location.match
  return reasonFor({ id: 'a', confidence: 'strong', sources, ...candidate } as CandidateNation, location, graph)
}

describe('the one-line reason beside a Nation', () => {
  it('names the source and its limits', () => {
    const verified = { verified: 'record' }
    expect(reason(verified)).toBe('From A university’s record')
    const kelowna = { placeId: 'statement:city-of-kelowna' }
    expect(reason(verified, kelowna)).toBe('Named by the City of Kelowna')
    expect(reason(verified, { ...kelowna, confidence: 'context' as CandidateNation['confidence'] })).toBe(
      'Named by the City of Kelowna for the wider area, not this exact place',
    )
    expect(reason(verified, { ...kelowna, recognitionOnly: true })).toBe(
      'Named by the City of Kelowna. The draft recognizes them without a claim about land',
    )
    expect(reason(verified, { ...kelowna, includedIn: 'b' })).toBe(
      'Named by the City of Kelowna as part of the Nation B',
    )
  })
  it('never lets a map or list read as a statement', () => {
    expect(reason({ nativeLand: 'x', reserve: 'y' })).toBe('Only a Native Land Digital map area and a reserve boundary')
    expect(reason({ cad: 'x' })).toMatch(/consultation list only/)
  })
  it('names a plan, draft or minutes as what they are, in the reason and in the quote', () => {
    for (const [basis, words] of [
      ['plan_text', 'a plan of'],
      ['draft', 'a draft document of'],
      ['minutes', 'meeting minutes of'],
    ] as const) {
      const found = organizations.find((item) => item.statementBasis === basis && item.statement)
      if (!found) continue
      expect(quoteStatement(found)).toContain(`From ${words}`)
      expect(reason({ verified: 'x' }, { placeId: `statement:${found.id}` })).toContain(
        'not in an adopted acknowledgment',
      )
    }
  })
  it('quotes word for word', () => {
    const kelowna = org('city-of-kelowna')
    expect(quoteStatement(kelowna)).toBe(`From the acknowledgment of the City of Kelowna: “${kelowna.statement}”`)
  })
})

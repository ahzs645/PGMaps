import { describe, expect, it } from 'vitest'
import raw from '../../../../packages/legal-rules/packs/bc-omineca-old-growth.json'
import { parsePack } from '../../../../packages/legal-rules/src/contract'
import type { GroundContextRead, GroundFeature, GroundInstrumentRead, GroundRead } from '../ground/record'
import { ANOTHER_ORDER, NO_OGMA, OGMA_ORDERS, oldGrowthCandidates, ogmaOrderOf } from './oldGrowthCandidates'
import { orderAreaCandidates } from './orderAreaCandidates'

const pack = parsePack(raw)
const FOOTPRINT_HA = 40
const feature = (id: string, ha: number, extra: Partial<GroundFeature> = {}): GroundFeature => ({
  id,
  name: id,
  details: [],
  identifiers: [],
  overlapHa: ha,
  sharePercent: (ha / FOOTPRINT_HA) * 100,
  ...extra,
})
/** A landscape unit as the ground read keeps it: public reference data, its provincial id and name. */
const unit = (provid: number, name: string, ha = FOOTPRINT_HA, emphasis?: string) =>
  feature(`Landscape unit ${provid}`, ha, {
    name,
    details: emphasis ? [`Biodiversity emphasis: ${emphasis}`] : [],
    identifiers: [
      { label: 'Landscape unit', value: name },
      { label: 'Provincial id', value: String(provid) },
    ],
  })
/** A made-up OGMA record under a unit code and date the layer uses. */
const ogma = (code: string, date: string, document: string, ha = 4) =>
  feature(`OGMA ${code}_9`, ha, {
    name: 'Old growth',
    details: [`Legalised under FRPA: ${date}`, `Link: http://www2.gov.bc.ca/assets/download/${document}`],
    identifiers: [{ label: 'OGMA', value: `${code}_9` }],
    effective: date,
  })
const instrument = (id: string, features: GroundFeature[] = [], status: GroundInstrumentRead['status'] = 'read') => ({
  instrument: id,
  status,
  features,
  coveredHa: features.reduce((s, f) => s + f.overlapHa, 0),
})

function read({
  units = [] as GroundFeature[],
  unitsStatus = 'read' as GroundContextRead['status'],
  tsa = [] as GroundFeature[],
  tsaStatus = 'read' as GroundInstrumentRead['status'],
  ogmas = [] as GroundFeature[],
  ogmaStatus = 'read' as GroundInstrumentRead['status'],
} = {}): GroundRead {
  return {
    block: 'b1',
    schedule: 's1',
    shape: 'sh1',
    footprint: 'sig',
    readOn: '2026-11-28',
    footprintHa: FOOTPRINT_HA,
    catalogue: '1.7.0',
    instruments: [instrument('pg-biodiversity', tsa, tsaStatus), instrument('ogma', ogmas, ogmaStatus)],
    context: [{ layer: 'landscape-units', status: unitsStatus, features: units, coveredHa: FOOTPRINT_HA }],
  }
}
const offer = (r: GroundRead, fact: string) => oldGrowthCandidates(r).offers.find((o) => o.fact === fact)
const notes = (r: GroundRead, fact: string) => (oldGrowthCandidates(r).notes[fact] ?? []).join(' ')

describe('the old growth release’s candidates from the ground read', () => {
  it('offers only answers the release can take', () => {
    const r = read({
      units: [unit(1703, 'Obo River')],
      tsa: [feature('PG TSA extent', 40)],
      ogmas: [ogma('PRG_Hugh', '2005-05-26', OGMA_ORDERS[4].document)],
    })
    for (const o of oldGrowthCandidates(r).offers) {
      const fact = pack.facts.find((f) => f.id === o.fact)
      expect(fact, o.fact).toBeDefined()
      if (fact!.type === 'choice') expect(fact!.choices).toContain(o.value)
      else expect(typeof o.value).toBe('boolean')
    }
    for (const o of OGMA_ORDERS) expect(pack.facts.find((f) => f.id === 'ogma-order')!.choices).toContain(o.choice)
  })

  it('offers nothing from layers that were not read, and says so', () => {
    const r = read({ unitsStatus: 'failed', tsaStatus: 'failed', ogmaStatus: 'failed' })
    expect(oldGrowthCandidates(r).offers).toEqual([])
    for (const fact of ['mackenzie-district', 'nsog-listed', 'nsog-emphasis', 'pg-tsa', 'ogma-order'])
      expect(notes(r, fact)).toContain('Not read')
  })

  it('places the block in the Mackenzie district by its unit’s district in the order’s Table 1', () => {
    expect(offer(read({ units: [unit(1703, 'Obo River')] }), 'mackenzie-district')?.value).toBe(true)
    const pg = offer(read({ units: [unit(1529, 'Dome')] }), 'mackenzie-district')!
    expect(pg.value).toBe(false)
    expect(pg.basis).toContain('Prince George Natural Resource District')
    // A unit spanning Mackenzie and another district, or one Table 1 places nowhere, settles nothing.
    const span = read({ units: [unit(1482, 'Birdflat')] })
    expect(offer(span, 'mackenzie-district')).toBeUndefined()
    expect(notes(span, 'mackenzie-district')).toContain('spans the Mackenzie district')
    expect(offer(read({ units: [unit(9001, 'Not a listed unit')] }), 'mackenzie-district')).toBeUndefined()
  })

  it('offers the provincial order’s listing and its printed emphasis, never DataBC’s current one', () => {
    const dome = read({ units: [unit(1529, 'Dome', FOOTPRINT_HA, 'Intermediate')] })
    expect(offer(dome, 'nsog-listed')).toMatchObject({ value: true })
    expect(offer(dome, 'nsog-listed')!.basis).toContain('Table 1 id 1529, High emphasis, page 8')
    expect(offer(dome, 'nsog-emphasis')?.value).toBe('High')
    expect(notes(dome, 'nsog-emphasis')).toContain('DataBC\'s layer now gives Dome "Intermediate"')
    // A unit Table 1 does not list is offered No, with no emphasis.
    const unlisted = read({ units: [unit(9001, 'Not a listed unit')] })
    expect(offer(unlisted, 'nsog-listed')?.value).toBe(false)
    expect(offer(unlisted, 'nsog-emphasis')).toBeUndefined()
    // Two listed units of different emphases: the listing, but no emphasis.
    const two = read({ units: [unit(1529, 'Dome', 20), unit(1666, 'McBride-Dunster', 20)] })
    expect(offer(two, 'nsog-listed')?.value).toBe(true)
    expect(offer(two, 'nsog-emphasis')).toBeUndefined()
    expect(notes(two, 'nsog-emphasis')).toContain('Dome: High, McBride-Dunster: Low')
  })

  it('offers the Prince George TSA from the 2004 order’s own extent', () => {
    expect(offer(read({ tsa: [feature('PG TSA extent', 40)] }), 'pg-tsa')).toMatchObject({ value: true })
    const none = offer(read(), 'pg-tsa')!
    expect(none.value).toBe(false)
    expect(none.basis).toContain('No part of the 2004 order')
  })

  it('names a legal OGMA’s order by its unit and the layer’s date, then by its enabling document', () => {
    const [dome, humbug, , , kinbasket] = OGMA_ORDERS
    // Dome and Slim and Humbug share a unit code: the layer's date tells them apart.
    expect(ogmaOrderOf(ogma('PRG_DPG', '2002-10-31', dome.document)).choice).toBe(dome.choice)
    expect(ogmaOrderOf(ogma('PRG_DPG', '2003-08-01', humbug.document)).choice).toBe(humbug.choice)
    // A record whose date is not its order's: the enabling document decides, and it is said.
    const odd = ogmaOrderOf(ogma('PRG_WestK', '2003-04-14', kinbasket.document))
    expect(odd.choice).toBe(kinbasket.choice)
    expect(odd.note).toContain('2003-04-14')
    // An order this release does not transcribe.
    expect(ogmaOrderOf(ogma('XYZ_Unit', '2001-01-01', '0'.repeat(32))).choice).toBe(ANOTHER_ORDER)
  })

  it('offers no OGMA when none is mapped, and nothing when OGMAs of two orders are on the block', () => {
    expect(offer(read(), 'ogma-order')?.value).toBe(NO_OGMA)
    const [dome, humbug] = OGMA_ORDERS
    const both = read({
      ogmas: [ogma('PRG_DPG', '2002-10-31', dome.document), ogma('PRG_DPG', '2003-08-01', humbug.document)],
    })
    expect(offer(both, 'ogma-order')).toBeUndefined()
    expect(notes(both, 'ogma-order')).toContain('OGMAs of 2 orders are on the block')
  })

  it('reaches the review’s hints through the order area candidates, under the old growth release', () => {
    const area = orderAreaCandidates(read({ units: [unit(1703, 'Obo River')] }))!
    expect(area.offers).toContainEqual(
      expect.objectContaining({ instrument: 'bc.omineca.old-growth', fact: 'mackenzie-district', value: true }),
    )
  })
})

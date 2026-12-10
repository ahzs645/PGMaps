import { describe, expect, it } from 'vitest'
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import raw from '../../../../packages/legal-rules/packs/bc-land-status.json'
import { parsePack } from '../../../../packages/legal-rules/src/contract'
import { parseGroundRead, type GroundContextRead, type GroundInstrumentRead, type GroundRead } from '../ground/record'
import {
  FEDERAL_PARCELS,
  LAND,
  LICENCE_AREAS,
  landCandidates,
  NO_LICENCE_AREA,
  UNSETTLED_PARCELS,
} from './landCandidates'

const FOOTPRINT_HA = 40
const feature = (id: string, ha: number) => ({
  id,
  name: id,
  details: [],
  identifiers: [],
  overlapHa: ha,
  sharePercent: (ha / FOOTPRINT_HA) * 100,
})
const instrument = (id: string, ha = 0, status: GroundInstrumentRead['status'] = 'read'): GroundInstrumentRead => ({
  instrument: id,
  status,
  features: ha ? [feature(`${id}-1`, ha)] : [],
  coveredHa: ha,
})
const context = (layer: string, ha = 0, status: GroundContextRead['status'] = 'read'): GroundContextRead => ({
  layer,
  status,
  features: ha ? [feature(`${layer}-1`, ha)] : [],
  coveredHa: ha,
})

function read({
  privateHa = 0,
  unsettledHa = 0,
  withUnsettled = true,
  federalHa = 0,
  withFederal = true,
  reserveHa = 0,
  parkHa = 0,
  withParks = true,
  treatyHa = 0,
  licences = {} as Record<string, number>,
  failed = [] as string[],
  withContext = true,
} = {}): GroundRead {
  return {
    block: 'b1',
    schedule: 's1',
    shape: 'sh1',
    footprint: 'sig',
    readOn: '2026-11-27',
    footprintHa: FOOTPRINT_HA,
    catalogue: GROUND_CATALOGUE.version,
    instruments: [
      instrument('private-land', privateHa, failed.includes('private-land') ? 'failed' : 'read'),
      ...(withUnsettled
        ? [instrument(UNSETTLED_PARCELS, unsettledHa, failed.includes(UNSETTLED_PARCELS) ? 'failed' : 'read')]
        : []),
      ...(withFederal
        ? [instrument(FEDERAL_PARCELS, federalHa, failed.includes(FEDERAL_PARCELS) ? 'failed' : 'read')]
        : []),
      ...LICENCE_AREAS.map((l) =>
        instrument(l.instrument, licences[l.instrument] ?? 0, failed.includes(l.instrument) ? 'failed' : 'read'),
      ),
    ],
    ...(withContext
      ? {
          context: [
            context('indian-reserves', reserveHa, failed.includes('indian-reserves') ? 'failed' : 'read'),
            ...(withParks
              ? [context('national-parks', parkHa, failed.includes('national-parks') ? 'failed' : 'read')]
              : []),
            context('treaty-lands', treatyHa, failed.includes('treaty-lands') ? 'failed' : 'read'),
          ],
        }
      : {}),
  }
}
const offer = (r: GroundRead, fact: string) => landCandidates(r)!.offers.find((o) => o.fact === fact)?.value

describe('land status candidates', () => {
  it('offers only choices the pack asks', () => {
    const pack = parsePack(raw)
    const choices = (id: string) => pack.facts.find((f) => f.id === id)!.choices
    expect(choices('land')).toEqual(expect.arrayContaining(Object.values(LAND)))
    expect(choices('licence-area')).toEqual([...LICENCE_AREAS.map((l) => l.choice), NO_LICENCE_AREA])
  })

  it('offers nothing without a read', () => {
    expect(landCandidates(undefined)).toBeNull()
  })

  it('offers Crown land when nothing else is mapped, and says that is a record, not the title', () => {
    const c = landCandidates(read())!
    expect(offer(read(), 'land')).toBe(LAND.crown)
    expect(c.offers.find((o) => o.fact === 'land')!.basis).toContain('not the title')
    expect(offer(read(), 'licence-area')).toBe(NO_LICENCE_AREA)
  })

  it('tells private, partly private, reserve and treaty land apart by their share', () => {
    expect(offer(read({ privateHa: 40 }), 'land')).toBe(LAND.private)
    expect(offer(read({ privateHa: 39.9 }), 'land')).toBe(LAND.private)
    expect(offer(read({ privateHa: 10 }), 'land')).toBe(LAND.both)
    expect(offer(read({ reserveHa: 40 }), 'land')).toBe(LAND.federal)
    expect(offer(read({ treatyHa: 40 }), 'land')).toBe(LAND.treaty)
  })

  it('offers no land when a block is only partly on a reserve, and says why', () => {
    const c = landCandidates(read({ reserveHa: 8 }))!
    expect(c.offers.some((o) => o.fact === 'land')).toBe(false)
    expect(c.notes.join(' ')).toContain('20% of the block')
  })

  it('offers nothing from a layer that was not read, never Crown land', () => {
    for (const failed of [['private-land'], ['indian-reserves']]) {
      const c = landCandidates(read({ failed }))!
      expect(c.offers.some((o) => o.fact === 'land')).toBe(false)
      expect(c.notes.join(' ')).toContain('Not read')
    }
    // A read made before the context layers were read cannot rule a reserve out.
    const old = landCandidates(read({ withContext: false }))!
    expect(old.offers.some((o) => o.fact === 'land')).toBe(false)
    expect(old.notes.join(' ')).toContain('read the ground again')
    expect(landCandidates(read({ failed: ['woodlot-licence'] }))!.offers.some((o) => o.fact === 'licence-area')).toBe(
      false,
    )
  })

  it('offers the licence covering most of the block, and notes a block only partly in one', () => {
    const whole = landCandidates(read({ licences: { 'woodlot-licence': 40 } }))!
    expect(offer(read({ licences: { 'woodlot-licence': 40 } }), 'licence-area')).toBe('A woodlot licence')
    expect(whole.notes.filter((n) => /licence/i.test(n))).toEqual([])
    const part = landCandidates(read({ licences: { 'woodlot-licence': 12, 'community-forest': 20 } }))!
    expect(part.offers.find((o) => o.fact === 'licence-area')!.value).toBe('A community forest agreement')
    expect(part.notes.join(' ')).toContain('only part of the block')
  })

  it('reads a sliver of a few square metres as boundaries meeting, never as land in the block', () => {
    const c = landCandidates(read({ privateHa: 0.0006 }))!
    expect(c.offers.find((o) => o.fact === 'land')!.value).toBe(LAND.crown)
    expect(c.notes.join(' ')).toContain('only 6 m²')
    expect(landCandidates(read({ privateHa: 0.02 }))!.offers.find((o) => o.fact === 'land')!.value).toBe(LAND.both)
    const licence = landCandidates(read({ licences: { 'woodlot-licence': 0.003 } }))!
    expect(licence.offers.find((o) => o.fact === 'licence-area')!.value).toBe(NO_LICENCE_AREA)
    expect(licence.notes.join(' ')).toContain('woodlot licence touches the block by only 30 m²')
  })

  it('withholds licence and mineral offers when the service returns only part of the result', () => {
    const r = read()
    r.instruments.find((i) => i.instrument === 'woodlot-licence')!.status = 'truncated'
    r.instruments.push(instrument('mineral-placer-tenure', 0, 'truncated'))
    expect(offer(r, 'licence-area')).toBeUndefined()
    expect(offer(r, 'mineral-title')).toBeUndefined()
    expect(offer(r, 'land')).toBe(LAND.crown)
  })

  it('offers a mineral title only where a tenure covers part of the block', () => {
    const tenure = (ha: number) => ({
      ...read(),
      instruments: [...read().instruments, instrument('mineral-placer-tenure', ha)],
    })
    expect(landCandidates(tenure(12))!.offers.find((o) => o.fact === 'mineral-title')!.value).toBe(true)
    expect(landCandidates(tenure(0))!.offers.find((o) => o.fact === 'mineral-title')!.value).toBe(false)
    expect(landCandidates(read())!.offers.some((o) => o.fact === 'mineral-title')).toBe(false)
  })

  it('keeps the context layers through a saved plan, and opens a read without them', () => {
    const saved = parseGroundRead(JSON.parse(JSON.stringify(read({ reserveHa: 40 }))))
    expect(saved.context?.map((c) => c.layer)).toEqual(['indian-reserves', 'national-parks', 'treaty-lands'])
    expect(parseGroundRead(JSON.parse(JSON.stringify(read({ withContext: false })))).context).toBeUndefined()
  })

  it('offers no land where a parcel’s owner type is not settled, and names it', () => {
    const r = read({ unsettledHa: 0.14 })
    expect(offer(r, 'land')).toBeUndefined()
    expect(landCandidates(r)!.notes.join(' ')).toMatch(/no single owner type.*title decides/)
    // A sliver of one is the boundaries meeting, as for any parcel.
    expect(offer(read({ unsettledHa: 0.0006 }), 'land')).toBe(LAND.crown)
    // A read made before such parcels were read offers no land until the ground is read again.
    const old = read({ withUnsettled: false })
    expect(offer(old, 'land')).toBeUndefined()
    expect(landCandidates(old)!.notes.join(' ')).toMatch(/read the ground again/)
  })

  it('counts a Crown agency’s parcel as private land and says why', () => {
    const r = read({ privateHa: 0.19 })
    const parcels = r.instruments.find((i) => i.instrument === 'private-land')!
    parcels.features = [{ ...parcels.features[0], name: 'Crown Agency · Subdivision' }]
    const land = landCandidates(r)!.offers.find((o) => o.fact === 'land')!
    expect(land.value).toBe(LAND.both)
    expect(land.basis).toMatch(/agent of the government owns, so it is private land/)
    expect(landCandidates(read({ privateHa: 0.19 }))!.offers.find((o) => o.fact === 'land')!.basis).not.toMatch(/agent/)
  })

  it('counts Local Government parcels as private land and names only the owner type beside the offer', () => {
    for (const [ha, expected] of [
      [40, LAND.private],
      [10, LAND.both],
    ] as const) {
      const r = read({ privateHa: ha })
      const parcels = r.instruments.find((i) => i.instrument === 'private-land')!
      parcels.features = [{ ...parcels.features[0], name: 'Local Government · Subdivision' }]
      const land = landCandidates(r)!.offers.find((o) => o.fact === 'land')!
      expect(land.value).toBe(expected)
      expect(land.basis).toContain('ParcelMap BC owner type: Local Government')
      expect(land.basis).toContain('private land under the Forest Act')
    }
  })

  it('offers no land for First Nations ownership alone, and explains that the title decides', () => {
    const r = read({ unsettledHa: 40, privateHa: 40 })
    r.instruments.find((i) => i.instrument === UNSETTLED_PARCELS)!.features[0].name = 'First Nations · Subdivision'
    const c = landCandidates(r)!
    expect(c.offers.some((o) => o.fact === 'land')).toBe(false)
    expect(c.notes.join(' ')).toContain('First Nations ownership')
    expect(c.notes.join(' ')).toContain('fee-simple land owned by a First Nation')
    expect(c.notes.join(' ')).toContain('the title decides whether this is private land')
    // The unknown prevents both Crown and private candidates even where private parcels overlap.
    r.instruments.find((i) => i.instrument === 'private-land')!.coveredHa = 0
    expect(offer(r, 'land')).toBeUndefined()
  })

  it('keeps reserve and treaty answers ahead of First Nations ownership and notes partial coverage', () => {
    for (const [contextLayer, expected] of [
      ['indian-reserves', LAND.federal],
      ['treaty-lands', LAND.treaty],
    ] as const) {
      const r = read({ unsettledHa: 40 })
      r.instruments.find((i) => i.instrument === UNSETTLED_PARCELS)!.features[0].name = 'First Nations · Subdivision'
      r.context = r.context!.map((c) => (c.layer === contextLayer ? context(contextLayer, 40) : c))
      expect(offer(r, 'land')).toBe(expected)
      r.context = r.context.map((c) => (c.layer === contextLayer ? context(contextLayer, 8) : c))
      expect(offer(r, 'land')).toBeUndefined()
      expect(landCandidates(r)!.notes.join(' ')).toContain('20% of the block')
    }
  })

  it('does not choose between whole federal or reserve coverage and whole treaty coverage', () => {
    for (const areas of [
      { federalHa: 40, treatyHa: 40 },
      { reserveHa: 40, treatyHa: 40 },
    ]) {
      const r = read(areas)
      expect(offer(r, 'land')).toBeUndefined()
      expect(landCandidates(r)!.notes.join(' ')).toContain('Federal and treaty land are both mapped')
    }
    // Two sources identifying the same federal land are supporting evidence, not conflicting regimes.
    expect(offer(read({ reserveHa: 40, federalHa: 40 }), 'land')).toBe(LAND.federal)
  })

  it('offers no whole-block land answer where full jurisdiction coverage conflicts with a different partial jurisdiction', () => {
    for (const areas of [
      { reserveHa: 40, treatyHa: 8 },
      { reserveHa: 8, treatyHa: 40 },
    ]) {
      const r = read(areas)
      expect(offer(r, 'land')).toBeUndefined()
      expect(landCandidates(r)!.notes.join(' ')).toContain('check the treaty, reserve and title records')
    }
    // The common sliver screen still distinguishes a boundary touch from a second land regime.
    expect(offer(read({ reserveHa: 40, treatyHa: 0.0006 }), 'land')).toBe(LAND.federal)
    expect(offer(read({ reserveHa: 0.0006, treatyHa: 40 }), 'land')).toBe(LAND.treaty)
  })

  it('requires current owner-type reads and every relevant layer before offering land', () => {
    for (const catalogue of ['1.6.0', '1.7.0']) {
      const r = { ...read(), catalogue }
      expect(offer(r, 'land')).toBeUndefined()
      expect(landCandidates(r)!.notes.join(' ')).toContain(
        'read the ground again for Local Government and First Nations parcels',
      )
      // The ownership change does not suppress separate licence-area candidates.
      expect(offer(r, 'licence-area')).toBe(NO_LICENCE_AREA)
    }
    for (const failed of [
      'private-land',
      UNSETTLED_PARCELS,
      FEDERAL_PARCELS,
      'indian-reserves',
      'national-parks',
      'treaty-lands',
    ]) {
      const r = read({ unsettledHa: 40, failed: [failed] })
      r.instruments.find((i) => i.instrument === UNSETTLED_PARCELS)!.features[0].name = 'First Nations · Subdivision'
      expect(offer(r, 'land')).toBeUndefined()
      expect(landCandidates(r)!.notes.join(' ')).toContain('Not read:')
    }
  })

  it('leaves tiny First Nations and Local Government overlaps as boundary notes', () => {
    for (const [id, ownerType, args] of [
      [UNSETTLED_PARCELS, 'First Nations', { unsettledHa: 0.0006 }],
      ['private-land', 'Local Government', { privateHa: 0.0006 }],
    ] as const) {
      const r = read(args)
      r.instruments.find((i) => i.instrument === id)!.features[0].name = `${ownerType} · Subdivision`
      expect(offer(r, 'land')).toBe(LAND.crown)
      expect(landCandidates(r)!.notes.join(' ')).toContain('only 6 m²')
      // At the shared 100 m² threshold the parcel is no longer just a boundary touch.
      const threshold = read(id === UNSETTLED_PARCELS ? { unsettledHa: 0.01 } : { privateHa: 0.01 })
      threshold.instruments.find((i) => i.instrument === id)!.features[0].name = `${ownerType} · Subdivision`
      expect(offer(threshold, 'land')).toBe(id === UNSETTLED_PARCELS ? undefined : LAND.both)
    }
  })

  it('offers no land from truncated ownership or jurisdiction reads, even if the kept records are empty', () => {
    for (const id of [
      'private-land',
      UNSETTLED_PARCELS,
      FEDERAL_PARCELS,
      'indian-reserves',
      'national-parks',
      'treaty-lands',
    ]) {
      const r = read()
      const layer = r.instruments.find((i) => i.instrument === id) ?? r.context!.find((c) => c.layer === id)!
      layer.status = 'truncated'
      expect(offer(r, 'land')).toBeUndefined()
      expect(landCandidates(r)!.notes.join(' ')).toContain('No land is offered until those records are read in full')
    }
  })

  it('offers federal land from Federal parcels or a national park covering the block, as from a reserve', () => {
    const parcels = read({ federalHa: 40 })
    expect(offer(parcels, 'land')).toBe(LAND.federal)
    expect(landCandidates(parcels)!.offers.find((o) => o.fact === 'land')!.basis).toMatch(
      /^Federal parcels cover the block \(ParcelMap BC: /,
    )
    expect(offer(read({ parkHa: 40 }), 'land')).toBe(LAND.federal)
    // A reserve that is also a Federal parcel covers the block once: shares are never added.
    expect(offer(read({ federalHa: 20, reserveHa: 20 }), 'land')).toBeUndefined()
    // Federal land and private parcels on one block: the federal part is noted, no land is offered.
    const mixed = landCandidates(read({ federalHa: 10, privateHa: 30 }))!
    expect(mixed.offers.some((o) => o.fact === 'land')).toBe(false)
    expect(mixed.notes.join(' ')).toContain('Federal parcels cover 25% of the block: these packs do not assess it')
  })

  it('offers no land while federal parcels or national parks were not read, and never Crown land', () => {
    const failed = landCandidates(read({ failed: [FEDERAL_PARCELS] }))!
    expect(failed.offers.some((o) => o.fact === 'land')).toBe(false)
    expect(failed.notes.join(' ')).toContain('Not read: federal parcels')
    for (const old of [read({ withFederal: false }), read({ withParks: false })]) {
      const c = landCandidates(old)!
      expect(c.offers.some((o) => o.fact === 'land')).toBe(false)
      expect(c.notes.join(' ')).toMatch(/read the ground again/)
    }
    // A sliver of a federal parcel is the boundaries meeting.
    expect(offer(read({ federalHa: 0.0004 }), 'land')).toBe(LAND.crown)
  })

  it('offers no land from a dated read that left off a parcel begun after its date, and offers from one that did not', () => {
    const layers = (later: string[]) => [
      { layer: 'private', dating: 'today-dated' as const, later, ended: 0, superseded: 0, undated: 0 },
    ]
    const gap = { ...read({}), asOf: { date: '2021-01-27', layers: layers(['PID (record 2701372)']) } }
    const c = landCandidates(gap)!
    expect(c.offers.find((o) => o.fact === 'land')).toBeUndefined()
    expect(c.notes.join(' ')).toContain('began after that date')
    expect(offer({ ...read({}), asOf: { date: '2021-01-27', layers: layers([]) } }, 'land')).toBe(LAND.crown)
  })
})

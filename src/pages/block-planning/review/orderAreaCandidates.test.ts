import { describe, expect, it } from 'vitest'
import mackenzieRaw from '../../../../packages/legal-rules/packs/bc-mackenzie-biodiversity.json'
import mackenzieV11Raw from '../../../../packages/legal-rules/packs/bc-mackenzie-biodiversity-v1.1.0.json'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { assess } from '../../../../packages/legal-rules/engine/evaluate'
import { parsePack, releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import type { GroundContextRead, GroundFeature, GroundInstrumentRead, GroundRead } from '../ground/record'
import { questions } from '@/lib/legal/review/questions'
import { MUGAHA_PLAN, orderAreaCandidates, WILDLANDS_UNITS } from './orderAreaCandidates'

const mackenzie = parsePack(mackenzieRaw)
const mackenzieV11 = parsePack(mackenzieV11Raw)

function asked(pack: Pack, answers: Record<string, Scalar>) {
  const set = {
    format: 'pgmaps-legal-facts/v1' as const,
    pack: pack.id,
    version: pack.version,
    source: 'test',
    facts: Object.entries(answers).map(([id, value]) => ({ id, value })),
  }
  const release = assess(profile.assessmentDate, [pack], [set]).releases[0]
  return questions(pack, release.facts, release.findings, new Set())
    .filter((q) => q.state === 'open')
    .map((q) => q.fact.id)
}

describe('the Mackenzie order 1.2.0: asked first whether it reaches the block', () => {
  it('asks only whether it applies of a block with no answers, never the Wildlands question', () => {
    expect(profile.blockReleases).toContain(releaseKey(mackenzie))
    expect(asked(mackenzie, {})).toEqual(['applies'])
    // A Prince George block answered No is asked nothing more.
    expect(asked(mackenzie, { applies: false })).toEqual([])
  })

  it('asks the Wildlands question and the margins once the order reaches part of the block', () => {
    expect(asked(mackenzie, { applies: true })).toEqual(
      expect.arrayContaining(['wildlands', 'old-margin', 'interior-margin', 'younger-share']),
    )
    expect(mackenzie.facts.find((f) => f.id === 'applies')!.label).toMatch(/^Does any part of the block lie on ground/)
  })

  it('keeps 1.1.0, which asked the Wildlands question of every block, for saved reviews', () => {
    expect(profile.blockReleases).not.toContain(releaseKey(mackenzieV11))
    expect(asked(mackenzieV11, { applies: false })).toEqual(['wildlands'])
  })
})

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
const unit = (provid: number, name: string, ha = FOOTPRINT_HA) =>
  feature(`Landscape unit ${provid}`, ha, {
    name,
    identifiers: [
      { label: 'Landscape unit', value: name },
      { label: 'Provincial id', value: String(provid) },
    ],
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
  withUnits = true,
  woodlotHa = 0,
  privateHa = 0,
  forestHa = 0,
  objectives = [] as GroundFeature[],
  cofa = [] as GroundFeature[],
} = {}): GroundRead {
  return {
    block: 'b1',
    schedule: 's1',
    shape: 'sh1',
    footprint: 'sig',
    readOn: '2026-11-28',
    footprintHa: FOOTPRINT_HA,
    catalogue: '1.6.0',
    instruments: [
      instrument('private-land', privateHa ? [feature('PID 000-000-001', privateHa)] : []),
      instrument('federal-land'),
      instrument('woodlot-licence', woodlotHa ? [feature('Woodlot W0001', woodlotHa)] : []),
      instrument('community-forest', forestHa ? [feature('Community forest K0X', forestHa)] : []),
      instrument('legal-objective', objectives),
      instrument('pg-cofa', cofa),
    ],
    context: withUnits
      ? [{ layer: 'landscape-units', status: unitsStatus, features: units, coveredHa: FOOTPRINT_HA }]
      : [],
  }
}
const offer = (r: GroundRead, fact: string) => orderAreaCandidates(r)!.offers.find((o) => o.fact === fact)
const notes = (r: GroundRead, key: string) => (orderAreaCandidates(r)!.notes[key] ?? []).join(' ')

describe('candidates for whether an order reaches the block', () => {
  it('offers nothing without a read, and nothing from landscape units that were not read', () => {
    expect(orderAreaCandidates(undefined)).toBeNull()
    for (const r of [read({ unitsStatus: 'failed' }), read({ withUnits: false })]) {
      for (const fact of ['applies', 'wildlands', 'obo-fox']) expect(offer(r, fact)).toBeUndefined()
      expect(notes(r, 'bc.mackenzie.biodiversity:applies')).toContain('Not read: landscape units')
    }
  })

  it('offers No to the Mackenzie, Wildlands and Obo-Fox questions for a block in a Prince George unit', () => {
    const pg = read({ units: [unit(9001, 'A Prince George unit')] })
    for (const fact of ['applies', 'wildlands', 'obo-fox']) expect(offer(pg, fact)?.value).toBe(false)
    expect(offer(pg, 'applies')!.basis).toContain('the order applies in the Mackenzie Forest District')
  })

  it('offers Yes to Wildlands only for a unit the order names, by its provincial id', () => {
    const [provid, name] = Object.entries(WILDLANDS_UNITS)[0]
    const wild = read({ units: [unit(Number(provid), name)] })
    expect(offer(wild, 'wildlands')?.value).toBe(true)
    expect(offer(wild, 'applies')?.value).toBe(true)
    // The same name with another id is not that unit.
    expect(offer(read({ units: [unit(9002, name)] }), 'wildlands')?.value).toBe(false)
  })

  it('offers Yes to the Obo River and Fox order in either unit', () => {
    expect(offer(read({ units: [unit(1703, 'Obo River')] }), 'obo-fox')?.value).toBe(true)
    expect(offer(read({ units: [unit(1562, 'Fox')] }), 'obo-fox')?.value).toBe(true)
  })

  it('asks about the part of a split block on the order’s ground, with the shares beside it', () => {
    const split = read({ units: [unit(1703, 'Obo River')], woodlotHa: 10, forestHa: 6 })
    expect(offer(split, 'applies')?.value).toBe(true)
    expect(notes(split, 'bc.mackenzie.biodiversity:applies')).toMatch(
      /Answer for the part on the order's ground: A woodlot licence 25%, A community forest 15%/,
    )
    // A woodlot over the whole block is ground the order leaves out.
    expect(offer(read({ units: [unit(1703, 'Obo River')], woodlotHa: 40 }), 'applies')?.value).toBe(false)
    // A community forest over the whole block turns on its size, which this read does not settle.
    const forest = read({ units: [unit(1703, 'Obo River')], forestHa: 40 })
    expect(offer(forest, 'applies')).toBeUndefined()
    expect(notes(forest, 'bc.mackenzie.biodiversity:applies')).toContain('600 ha or smaller')
  })

  it('offers nothing for a unit the 2010 amendment dropped, which may still be in the district', () => {
    const dropped = read({ units: [unit(9003, 'Parsnip')] })
    expect(offer(dropped, 'applies')).toBeUndefined()
    expect(notes(dropped, 'bc.mackenzie.biodiversity:applies')).toContain('dropped from Table 2')
  })

  it('offers Mugaha Marsh from the legal objectives plan and a COFA from its layer, each only as mapped', () => {
    const mugaha = feature('Legal feature 1', 12, { details: [`Plan: ${MUGAHA_PLAN}`] })
    const other = feature('Legal feature 2', 12, { details: ['Plan: Another plan'] })
    expect(offer(read({ objectives: [mugaha] }), 'mugaha')?.value).toBe(true)
    expect(offer(read({ objectives: [other] }), 'mugaha')?.value).toBe(false)
    expect(offer(read({ cofa: [feature('Non-legal OGMA PRG_COFA_1', 5)] }), 'cofa')?.value).toBe(true)
    const none = offer(read(), 'cofa')!
    expect(none.value).toBe(false)
    expect(none.basis).toContain('its road was not read')
    const failed = read()
    failed.instruments = failed.instruments.map((i) => (i.instrument === 'pg-cofa' ? { ...i, status: 'failed' } : i))
    expect(offer(failed, 'cofa')).toBeUndefined()
    expect(notes(failed, 'bc.omineca.old-growth:cofa')).toContain('Not read')
  })
})

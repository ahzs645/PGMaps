import { describe, expect, it } from 'vitest'
import type { GroundContextRead, GroundRead } from '@/lib/legal/ground/groundRecord'
import { miningChecks } from './mining'
import { minePermitLayers } from './miningLayers'
import type { PitCheckContext } from './types'

const pit: PitCheckContext = { part: 'pit', date: '2026-12-09', answers: {} }
const road: PitCheckContext = { ...pit, part: 'access' }
function check(id: string, context: PitCheckContext = pit) {
  return miningChecks(context).find((row) => row.id === id)!
}
const inventories: GroundContextRead[] = minePermitLayers.map(({ id: layer }) => ({
  layer,
  status: 'read',
  coveredHa: 0,
  features: [],
}))
const map: GroundRead = {
  block: 'pit',
  schedule: 'case',
  shape: 'pit',
  footprint: 'test',
  footprintHa: 1,
  readOn: pit.date,
  catalogue: 'pit-test',
  instruments: [],
  context: inventories,
}

describe('gravel excavation and mine road evidence', () => {
  it('keeps the original pit authorization request and a separate corridor scope', () => {
    expect(check('mine-authorization').record?.id).toBe('permission')
    expect(check('mine-road-scope', road).record?.id).toBe('mine-corridor')
    expect(miningChecks(road).map((c) => c.id)).toEqual(['mine-road-scope'])
    expect(miningChecks(pit).map((c) => c.id)).not.toContain('mine-road-scope')
  })

  it('requests the mine surface plan and historic workings search independently of a mapped permit', () => {
    const workings = check('mine-historical-workings', { ...pit, read: map })
    expect(workings.status).toBe('unknown')
    expect(workings.record?.request).toContain('results supplied to the inspector')
    expect(workings.sources.some((s) => s.url.includes('#page=227'))).toBe(true)
    expect(check('mine-historical-workings', { ...pit, date: '2010-05-01' }).sources[0].url).not.toContain('#page=227')
  })

  it('does not resolve a permit from either empty or incomplete public inventories', () => {
    const none = check('mine-authorization', { ...pit, read: map })
    expect(none.status).toBe('unknown')
    expect(none.detail).toContain('Neither inventory returned a boundary')
    expect(none.record).toBeDefined()
    const failedRead = { ...map, context: [{ ...inventories[0], status: 'failed' as const }] }
    const failed = check('mine-authorization', { ...pit, read: failedRead })
    expect(failed.detail).toContain('lookup of both public inventories is outstanding')
    expect(failed.detail).not.toContain('Neither inventory returned')
  })

  it('keeps boundary-only and partial historical permit matches open', () => {
    const partial: GroundRead = {
      ...map,
      context: [
        {
          ...inventories[0],
          status: 'truncated',
          slivers: [{ id: 'Permit TEST', name: 'Sand and gravel', overlapM2: 3 }],
        },
        inventories[1],
      ],
      asOf: { date: '2025-04-20', layers: [] },
    }
    const row = check('mine-authorization', { ...pit, date: '2025-04-20', read: partial })
    expect(row.detail).toContain('boundary overlaps')
    expect(row.detail).toContain('lookup of both public inventories is outstanding')
    expect(row.detail).toContain('cannot reconstruct permit coverage')
    expect(row.status).toBe('unknown')
  })

  it('tests both statutory conditions of the transportation-ministry exemption', () => {
    const basis = { 'mine-authorization': 'transportation-exemption' }
    const exemption = (exclusive: string, prescribed: string) =>
      check('mine-authorization', {
        ...pit,
        answers: { ...basis, 'mine-transport-exclusive': exclusive, 'mine-reviewable-category': prescribed },
      })
    expect(exemption('', '').inputs?.map((input) => input.id)).toContain('mine-reviewable-category')
    expect(exemption('yes', '').detail).toContain('requires both')
    expect(exemption('no', 'no').detail).toContain('defeats')
    expect(exemption('yes', 'yes').detail).toContain('defeats')
    expect(exemption('yes', 'no').status).toBe('review')
    expect(exemption('yes', 'no').detail).toContain('Verify exclusive operation')
    const old = check('mine-authorization', { ...pit, date: '2019-01-01', answers: basis })
    expect(old.inputs?.map((input) => input.id)).not.toContain('mine-reviewable-category')
    expect(old.sources.some(({ url }) => url.includes('99_2013#section8'))).toBe(false)
  })

  it('keeps aggregate rights separate from a reported private title or a mineral tenure', () => {
    const reportedPrivate = check('aggregate-extraction', {
      ...pit,
      answers: { 'surface-ownership': 'private' },
      read: map,
    })
    expect(reportedPrivate.status).toBe('unknown')
    expect(reportedPrivate.record?.id).toBe('aggregate-rights')
    const publicWorks = check('aggregate-extraction', { ...pit, answers: { 'aggregate-rights': 'public-works' } })
    expect(publicWorks.status).toBe('review')
    expect(publicWorks.detail).toContain('government authority for the person')
    expect(publicWorks.detail).toContain('required for the named road')
  })

  it('names Crown land file references and boundary leads without assuming an aggregate disposition', () => {
    const crown: GroundContextRead = {
      layer: 'tantalis',
      status: 'truncated',
      coveredHa: 1,
      features: [
        {
          id: 'Crown lands file 5005001',
          name: 'Utility right of way',
          details: [],
          identifiers: [],
          overlapHa: 1,
          sharePercent: 100,
        },
      ],
      slivers: [{ id: 'Crown lands file 5005002', name: 'Road application', overlapM2: 2 }],
    }
    const lookup = (result?: GroundContextRead) =>
      check('aggregate-extraction', { ...pit, read: { ...map, context: result ? [result] : [] } })
    expect(lookup().detail).toContain('lookup is outstanding')
    expect(lookup({ ...crown, status: 'read', features: [], slivers: [] }).detail).toContain(
      'no mapped Crown land disposition',
    )
    expect(lookup({ ...crown, status: 'failed', features: [], slivers: [] }).detail).toContain('lookup failed')
    const partial = lookup(crown)
    expect(partial.detail).toContain('partial results')
    expect(partial.detail).toContain('footprint overlaps Crown lands file 5005001')
    expect(partial.detail).toContain('Small boundary overlaps include Crown lands file 5005002')
    expect(partial.detail).toContain('different use')
    expect(partial.status).toBe('unknown')
    expect(partial.record?.id).toBe('aggregate-rights')
  })

  it('keeps the excavation open for a survey or an applicable approval on either side of 5 metres', () => {
    const setback = (value: string) => check('mine-boundary', { ...pit, answers: { 'mine-survey-setback': value } })
    expect(setback('').status).toBe('unknown')
    expect(setback('-1').status).toBe('unknown')
    expect(setback('0').detail).toContain('inside the default 5 m')
    expect(setback('4.999').detail).toContain('inside the default 5 m')
    expect(setback('5').detail).toContain('1.5H:1V limiting slope')
    expect(setback('10').status).toBe('review')
    const earlier = check('mine-boundary', { ...pit, date: '2026-06-21', answers: { 'mine-survey-setback': '2' } })
    expect(earlier.status).toBe('unknown')
    expect(earlier.detail).not.toContain('5 m')
    expect(check('mine-boundary', { ...pit, date: '2026-06-22' }).detail).toContain('5 m')
  })

  it('limits the contractor screen to relevant mine work and keeps manager and reclamation records', () => {
    expect(check('mine-contractor').status).toBe('unknown')
    expect(check('mine-contractor', { ...pit, answers: { 'mine-contractor': 'no' } }).status).toBe('not-triggered')
    expect(check('mine-contractor', { ...road, answers: { 'mine-road-work': 'mine' } }).record?.id).toBe(
      'mine-contractor',
    )
    expect(check('mine-contractor', { ...road, answers: { 'mine-road-work': 'separate' } })).toBeUndefined()
    expect(check('mine-road-scope', { ...road, answers: { 'mine-road-work': 'separate' } }).record).toBeDefined()
    expect(check('mine-manager').record).toBeDefined()
    expect(check('mine-reclamation').detail).toContain('any required security')
  })

  it('screens travel width only for an identified mine-site haulage road and applicable construction date', () => {
    const design = (lanes: string, travel: string) =>
      check('mine-haulage-design', {
        ...road,
        answers: {
          'mine-road-work': 'mine-haul',
          'mine-haul-lanes': lanes,
          'mine-haul-vehicle-width': '2.7',
          'mine-haul-travel-width': travel,
        },
      })
    expect(check('mine-haulage-design', road)).toBeUndefined()
    expect(check('mine-haulage-design', { ...road, answers: { 'mine-road-work': 'mine' } })).toBeUndefined()
    expect(design('single', '5.39').detail).toContain('falls below the calculated minimum of 5.4 m')
    expect(design('dual', '8.1').detail).toContain('meets the calculated minimum of 8.1 m')
    expect(design('dual', '').detail).not.toContain('calculated minimum')
    expect(design('older', '2').inputs?.map((f) => f.id)).toEqual(['mine-haul-lanes'])
    expect(design('older', '2').detail).toContain('Verify the construction history')
  })
})

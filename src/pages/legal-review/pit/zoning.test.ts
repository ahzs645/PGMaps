import { describe, expect, it } from 'vitest'
import type { GroundFeature, GroundRead, ReadStatus } from '@/lib/legal/ground/groundRecord'
import type { PitCheckContext } from './types'
import { zoningChecks } from './zoning'

const current: PitCheckContext = { part: 'pit', date: '2026-12-09', answers: {} }
const feature = (id: string, name: string): GroundFeature => ({
  id,
  name,
  identifiers: [],
  details: [],
  overlapHa: 0.4,
  sharePercent: 100,
})
const wells = feature('Administrative area 21', 'District of Wells')
const otherPlace = feature('Administrative area 9', 'City of Quesnel')
const alr = feature('ALR polygon 10', 'ALR')
const read: GroundRead = {
  block: 'case',
  schedule: 'case',
  shape: 'pit',
  footprint: 'geometry',
  footprintHa: 0.4,
  readOn: current.date,
  catalogue: 'pit',
  instruments: [{ instrument: 'alr', status: 'read', coveredHa: 0, features: [] }],
  context: [{ layer: 'municipalities', status: 'read', coveredHa: 0.4, features: [wells] }],
}

function check(id: string, context: Partial<PitCheckContext> = {}) {
  const result = zoningChecks({ ...current, ...context }).find((candidate) => candidate.id === id)
  if (!result) throw new Error('Missing check ' + id)
  return result
}

describe('municipal jurisdiction, zoning and plan records', () => {
  it('keeps a surveyed zone open after the municipality is found and builds the regional lookup from actual PIDs', () => {
    const parcels = {
      layer: 'private',
      status: 'read' as const,
      coveredHa: 0.4,
      features: [feature('PID 005-042-551', 'Private'), feature('Fabric ID 99000', 'Crown')],
      slivers: [{ id: 'PID 011-047-330', name: 'Private', overlapM2: 85 }],
    }
    const zone = check('local-zoning', { read: { ...read, context: [...read.context!, parcels] } })
    expect(zone.status).toBe('review')
    expect(zone.detail).toContain('4,000 m² in the District of Wells')
    expect(zone.detail).toContain('zone remains open')
    expect(zone.record?.request).toContain('Schedule B')
    const source = new URL(zone.sources.find((s) => s.label.includes('for mapped PIDs'))!.url)
    expect(source.searchParams.get('where')).toBe('PID IN (5042551,11047330)')
    expect(source.searchParams.get('outFields')).toBe('PID,Zone_Code,Zone_Desc,Bylaw')
    expect(check('wells-development-permit', { read }).detail).toContain('rescinded')
    expect(check('wells-development-permit', { read }).record?.request).toContain('sand and gravel deposit map')
    expect(check('wells-soil-bylaw', { read })).toMatchObject({
      status: 'unknown',
      record: { request: expect.stringContaining('if required') },
    })
  })

  it('keeps incomplete and small boundary overlaps visible and handles a changed jurisdiction', () => {
    const lookup = (
      status: ReadStatus,
      features: GroundFeature[],
      slivers = [{ id: '21', name: 'District of Wells', overlapM2: 5 }],
    ) => ({ ...read, context: [{ layer: 'municipalities', status, features, slivers, coveredHa: 0 }] })
    expect(check('local-zoning').title).toBe('Local jurisdiction and zoning')
    expect(check('local-zoning', { read: lookup('failed', [], []) }).status).toBe('unknown')
    expect(check('local-zoning', { read: lookup('truncated', [wells], []) })).toMatchObject({
      status: 'unknown',
      detail: expect.stringContaining('partial'),
    })
    const touch = check('local-zoning', { read: lookup('read', [otherPlace]) })
    expect(touch.detail).toContain('5 m² overlap')
    expect(touch.detail).toContain('City of Quesnel')
    expect(touch.status).toBe('unknown')
    const moved = zoningChecks({ ...current, read: lookup('read', [otherPlace], []) })
    expect(moved.find((item) => item.id === 'local-zoning')?.detail).toContain('City of Quesnel')
    expect(moved.some((item) => item.id.startsWith('wells-'))).toBe(false)
    const boundaryOnly = check('local-zoning', {
      read: lookup('read', [], [{ id: '9', name: 'City of Quesnel', overlapM2: 2 }]),
    })
    expect(boundaryOnly.detail).toContain('City of Quesnel (2 m² boundary overlap)')
  })

  it('ties road interpretation and tree protection to the selected footprint and clearing plan', () => {
    const road = { read, part: 'access' as const }
    expect(check('local-zoning', road).detail).toContain('centre line')
    expect(check('local-zoning', road).record?.request).toContain('road corridor')
    expect(check('wells-tree-protection', road).record?.request).toContain('tree-cutting permit')
    expect(check('wells-tree-protection', { ...road, answers: { 'wells-tree-work': 'no' } })).toMatchObject({
      status: 'not-triggered',
      record: undefined,
    })
  })
})

describe('Agricultural Land Reserve soil, fill and gravel', () => {
  it('uses a completed current boundary lookup for a negative map screen', () => {
    expect(check('alr-soil', { read })).toMatchObject({ status: 'not-triggered', record: undefined })
    expect(check('alr-soil').status).toBe('unknown')
    for (const status of ['failed', 'truncated'] as const) {
      const partial = { ...read, instruments: [{ ...read.instruments[0], status }] }
      expect(check('alr-soil', { read: partial }).record?.id).toBe('alr-status')
      expect(check('alr-soil', { read: partial }).status).toBe('unknown')
    }
    expect(check('alr-soil', { read, date: '2001-01-01' })).toMatchObject({
      status: 'unknown',
      detail: expect.stringContaining('2001-01-01'),
    })
  })

  it('keeps small touches open separately and requests decisions or a documented permitted use for a mapped overlap', () => {
    const slivers = [{ id: 'ALR polygon 11', name: 'ALR', overlapM2: 4 }]
    const boundary = { ...read, instruments: [{ ...read.instruments[0], slivers }] }
    expect(check('alr-soil', { read: boundary })).toMatchObject({
      status: 'unknown',
      detail: expect.stringContaining('4 m²'),
      record: { id: 'alr-status' },
    })
    const overlap = {
      ...read,
      instruments: [{ ...read.instruments[0], features: [alr], status: 'truncated' as const }],
    }
    const pit = check('alr-soil', { read: overlap })
    expect(pit.status).toBe('review')
    expect(pit.detail).toContain('less than 500 m³')
    expect(pit.detail).toContain('partial')
    expect(pit.record?.request).toContain('permitted-use provision')
    const road = check('alr-soil', { part: 'access', read: overlap })
    expect(road.detail).toContain('right of way')
    expect(road.record?.request).toContain('road corridor')
  })
})

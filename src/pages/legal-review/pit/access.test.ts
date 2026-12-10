import { describe, expect, it } from 'vitest'
import type { GroundContextRead, GroundRead } from '@/lib/legal/ground/groundRecord'
import { accessChecks } from './access'
import { pitRoadLayer } from './accessRoadLayer'
import type { PitCheckContext } from './types'

const today: PitCheckContext = { part: 'access', date: '2026-12-09', answers: {} }

function checked(id: string, context: PitCheckContext) {
  return accessChecks(context).find((check) => check.id === id)!
}

function road(authority: string, work: string, date = today.date) {
  return checked('road-access', { ...today, date, answers: { 'road-authority': authority, 'road-work': work } })
}

function readWithRoad(status: GroundContextRead['status'], features: GroundContextRead['features']): GroundRead {
  return {
    block: 'road',
    schedule: 'case',
    shape: 'access',
    footprint: 'signature',
    readOn: today.date,
    footprintHa: 1,
    catalogue: 'test',
    instruments: [],
    context: [{ layer: pitRoadLayer.id, status, features, coveredHa: 0 }],
  }
}

describe('Road jurisdiction and access evidence', () => {
  it('keeps a mapped road classification separate from the jurisdiction and authorization records', () => {
    const feature = {
      id: 'Road segment 99',
      name: 'resource',
      details: [],
      identifiers: [],
      overlapHa: 0,
      sharePercent: 0,
      near: { metres: 0, insideM: 20 },
    }
    const context = { ...today, read: readWithRoad('read', [feature]) }
    const status = checked('road-jurisdiction', context)
    expect(status.status).toBe('unknown')
    expect(status.detail).toContain('1 mapped road segment')
    expect(status.record?.id).toBe('road-jurisdiction')
    const access = checked('road-access', context)
    expect(access.status).toBe('unknown')
    expect(access.record?.id).toBe('permission')
    expect(accessChecks({ ...context, part: 'pit' }).map((s) => s.id)).toEqual(['crown-consultation'])
  })

  it('keeps no read, failure, partial results and no mapped intersection distinct', () => {
    const status = (read?: GroundRead) => checked('road-jurisdiction', { ...today, read })
    expect(status().detail).toContain('has not been checked')
    expect(status(readWithRoad('failed', [])).detail).toContain('lookup failed')
    expect(status(readWithRoad('truncated', [])).detail).toContain('partial')
    expect(status(readWithRoad('read', [])).detail).toContain('no mapped centreline')
    expect(status(readWithRoad('read', [])).status).toBe('unknown')
  })

  it('requests the controlled-access designation and point, and tests the work at other provincial highways', () => {
    expect(road('controlled', 'build').detail).toMatch(/ministerial designation.*Section 49.*highway access permit/)
    expect(road('controlled', 'haul').detail).toContain('existing point')
    expect(road('provincial', 'alter').detail).toMatch(/Section 62.*highway access permit/)
    expect(road('controlled', 'build', '2004-12-30').status).toBe('unknown')
  })

  it('routes Wells street excavation and hauling to their respective bylaw provisions', () => {
    expect(road('wells', 'alter').detail).toMatch(/s\. 27.*prior written permission/)
    expect(road('wells', 'haul').detail).toMatch(/load restrictions.*s\. 28/)
    expect(road('wells', 'haul').detail).not.toContain('s. 27')
    expect(road('wells', 'alter', '2018-10-22').status).toBe('unknown')
    expect(road('wells', 'alter', '2018-10-23').status).toBe('review')
  })

  it('separates forest service, forest resource, Crown tenure and private instruments', () => {
    expect(road('forest-service', 'haul').detail).toMatch(/s\. 22\.1 road use permit.*s\. 22\.12 notice/)
    expect(road('forest-service', 'alter').detail).toContain('s. 23.1')
    expect(road('forest-resource', 'haul').detail).toContain('s. 22.11(2)')
    expect(road('forest-service', 'haul', '2021-11-24').status).toBe('unknown')
    expect(road('forest-resource', 'haul', '2024-07-14').status).toBe('unknown')
    expect(road('forest-resource', 'haul', '2024-07-15').status).toBe('review')
    expect(road('mining-road', 'build').detail).toMatch(/qualifying mineral-title purpose.*consent in s\. 8/)
    expect(road('mining-road', 'haul').detail).toContain('deemed owner')
    expect(road('crown', 'build').detail).toContain('executed tenure')
    expect(road('private', 'build').detail).toContain('instrument granting road access')
    expect(road('other', 'build').status).toBe('unknown')
    expect(road('unrecognized import value', 'build').status).toBe('unknown')
  })
})

describe('Decision-specific Crown consultation', () => {
  it('keeps an unidentified Crown decision open for both footprints', () => {
    for (const part of ['pit', 'access'] as const) {
      const decision = checked('crown-consultation', { ...today, part })
      expect(decision.status).toBe('unknown')
      expect(decision.record?.id).toBe('crown-decision')
    }
  })

  it('requests consultation and accommodation records from the responsible Crown decision-maker', () => {
    const decision = (value: string) =>
      checked('crown-consultation', { ...today, answers: { 'crown-decision': value } })
    expect(decision('proposed').detail).toMatch(/adversely affect.*proposed process.*Crown remains responsible/)
    expect(decision('issued').detail).toContain('decision, reasons and conditions')
    expect(decision('issued').record?.request).toMatch(/Crown authority.*consultation and accommodation/)
    expect(decision('none').status).toBe('not-triggered')
    expect(decision('none').record).toBeUndefined()
    expect(
      checked('crown-consultation', { ...today, date: '2004-11-17', answers: { 'crown-decision': 'none' } }).status,
    ).toBe('unknown')
  })

  it('asks to reconcile a negative decision answer with reported permits and proposed provincial access work', () => {
    const mine = checked('crown-consultation', {
      ...today,
      part: 'pit',
      answers: { 'crown-decision': 'none', 'mine-authorization': 'permit' },
    })
    const highway = checked('crown-consultation', {
      ...today,
      answers: { 'crown-decision': 'none', 'road-authority': 'controlled', 'road-work': 'build' },
    })
    const crownTenure = checked('crown-consultation', {
      ...today,
      answers: { 'crown-decision': 'none', 'road-authority': 'crown' },
    })
    for (const check of [mine, highway, crownTenure]) {
      expect(check.status).toBe('unknown')
      expect(check.detail).toMatch(/Reconcile the answer/)
      expect(check.record).toBeDefined()
    }
  })
})

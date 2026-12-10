import { describe, expect, it } from 'vitest'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import { siteHistoryCheck } from './siteHistory'

const use = 'site-schedule-2-use'
const application = 'site-application'
const disturbance = 'site-permit-disturbance'
const exemption = 'site-disclosure-exemption'
const current = { part: 'pit' as const, date: '2026-12-09', answers: {} }
const site = (answers: Record<string, string>) => siteHistoryCheck({ ...current, answers })

describe('site history and the development application disclosure pathway', () => {
  it('does not turn a mapped mineral tenure or a new gravel proposal into a history of mining', () => {
    const read: GroundRead = {
      block: 'pit',
      schedule: 'case',
      shape: 'pit',
      footprint: 'polygon',
      footprintHa: 1,
      readOn: current.date,
      catalogue: 'test',
      instruments: [
        {
          instrument: 'mineral-placer-tenure',
          status: 'read',
          coveredHa: 1,
          features: [{ id: '1', name: 'Placer lease', details: [], identifiers: [], overlapHa: 1, sharePercent: 100 }],
        },
      ],
    }
    const result = siteHistoryCheck({ ...current, read })
    expect(result.status).toBe('unknown')
    expect(result.record?.id).toBe('site-history-records')
    expect(result.detail).toContain('D.6')
    expect(result.detail).toContain('H.12')
    expect(result.sources).toContainEqual({
      label: 'BC OnLine Site Registry',
      url: 'https://www.bconline.gov.bc.ca/site_reg.html',
    })
  })
  it.each(['land', 'prescribed', 'permit'])(
    'requests the s. 40(1) statement when there is a use and a qualifying %s application',
    (path) => {
      const check = site({ [use]: 'yes', [application]: path, [disturbance]: 'yes' })
      expect(check).toMatchObject({ status: 'review', record: { id: 'site-disclosure-statement' } })
      expect(check.detail).toContain('written application')
      expect(check.inputs?.some((input) => input.id === disturbance)).toBe(path === 'permit')
    },
  )
  it.each<Record<string, string>>([
    { [use]: 'yes', [application]: 'permit' },
    { [application]: 'land' },
    { [use]: 'yes', [application]: 'unrecognized' },
    { [use]: 'unrecognized', [application]: 'permit', [disturbance]: 'yes' },
  ])('keeps unanswered or unrecognized facts open', (answers) => {
    expect(siteHistoryCheck({ ...current, answers })).toMatchObject({ status: 'unknown' })
  })
  it.each<Record<string, string>>([
    { [use]: 'no', [application]: 'land' },
    { [use]: 'yes', [application]: 'none' },
    { [use]: 'yes', [application]: 'permit', [disturbance]: 'no' },
  ])('limits a negative screen to the development application pathway', (answers) => {
    expect(siteHistoryCheck({ ...current, answers })).toMatchObject({
      status: 'not-triggered',
      record: undefined,
      detail: expect.stringContaining('decommissioning'),
    })
  })
  it('keeps a claimed exemption open for its conditions and the relevant evidence', () => {
    const result = site({ [use]: 'yes', [application]: 'permit', [disturbance]: 'yes', [exemption]: 'claimed' })
    expect(result).toMatchObject({ status: 'review', record: { id: 'site-disclosure-exemption' } })
    expect(result.detail).toContain('solely for specified purposes')
    expect(result.detail).toContain('subsequent contamination')
  })
  it('requests the earlier site-profile requirements for a date before the disclosure regime', () => {
    const result = siteHistoryCheck({
      ...current,
      part: 'access',
      date: '2020-12-31',
      answers: { [application]: 'none' },
    })
    expect(result.status).toBe('unknown')
    expect(result.detail).toContain('site-profile')
    expect(result.record?.request).toContain('access corridor')
  })
})

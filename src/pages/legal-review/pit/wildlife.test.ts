import { describe, expect, it } from 'vitest'
import { environmentChecks } from './environment'
import type { PitCheckContext } from './types'

function birds(egg = '', nest = '', part: PitCheckContext['part'] = 'pit') {
  const check = environmentChecks({
    part,
    date: '2026-12-09',
    answers: { 'bird-egg-effect': egg, 'bird-nest-effect': nest },
  }).find((c) => c.id === 'wildlife-birds')
  if (!check) throw new Error('Missing s. 34 check on ' + part)
  return check
}

describe('BC Wildlife Act s. 34 on disturbance footprints', () => {
  it.each(['pit', 'access'] as const)('keeps the %s open for a dated survey and timing evidence', (part) => {
    const result = birds('', '', part)
    expect(result.status).toBe('unknown')
    expect(result.record?.request).toContain('work dates')
    expect(result.sources.map((s) => s.url)).toEqual([
      expect.stringContaining('96488_01#section34'),
      expect.stringContaining('168_90#section11.3'),
      expect.stringContaining('253_2000#section3'),
    ])
  })
  it.each([
    ['no', 'listed'],
    ['no', 'occupied'],
    ['yes', 'none'],
    ['yes', 'other-unoccupied'],
    ['yes', 'unresolved'],
  ])('flags an independently sufficient bird/egg (%s) or nest (%s) effect', (egg, nest) => {
    expect(birds(egg, nest)).toMatchObject({
      status: 'review',
      detail: expect.stringContaining('verify designation, Schedule B or C status and the specific conduct'),
    })
  })
  it.each([
    ['', 'none'],
    ['', 'other-unoccupied'],
    ['no', 'unresolved'],
    ['no', ''],
    ['no', 'unknown-imported-value'],
  ])('retains uncertainty for bird/egg %j and nest %j', (egg, nest) => {
    expect(birds(egg, nest).status).toBe('unknown')
  })
  it.each(['other-unoccupied', 'none'])(
    'uses field review of both effects before closing the trigger for %s',
    (nest) => {
      expect(birds('no', nest)).toMatchObject({
        status: 'not-triggered',
        detail: expect.stringContaining('Recheck occupancy if the work dates or site conditions change'),
        record: { id: 'bird-nest-assessment' },
      })
    },
  )
})

import { describe, expect, it } from 'vitest'
import { DEFAULT_FIX_POLICY, FIX_POLICIES, fixPolicy, fixQualifies, liveGapSeconds } from './fixPolicy'
import { readActivitySettings, withActivitySettings } from './settings'

const now = Date.parse('2026-12-19T12:00:00Z')
const fix = { lon: -122.75, lat: 53.91, accuracyM: 10, at: now - 1000 }

describe('fix policy', () => {
  it('keeps the thresholds Field used before the policy existed as the default', () => {
    expect(DEFAULT_FIX_POLICY).toMatchObject({
      maxAccuracyM: 25,
      minStepM: 5,
      maxAgeMs: 15_000,
      timeIntervalMs: 3000,
      distanceIntervalM: 5,
      accuracy: 'high',
    })
    expect(fixPolicy('nonsense')).toBe(DEFAULT_FIX_POLICY)
    expect(fixPolicy(undefined)).toBe(DEFAULT_FIX_POLICY)
  })

  it('accepts and refuses fixes by the chosen policy', () => {
    expect(fixQualifies(fix, now, null)).toBe(true)
    expect(fixQualifies({ ...fix, accuracyM: 26 }, now, null)).toBe(false)
    expect(fixQualifies({ ...fix, accuracyM: null }, now, null)).toBe(false)
    expect(fixQualifies({ ...fix, at: now - 15_001 }, now, null)).toBe(false)
    expect(fixQualifies({ ...fix, at: now + 1001 }, now, null)).toBe(false)
    expect(fixQualifies(fix, now, 4.9)).toBe(false)
    expect(fixQualifies(fix, now, 5)).toBe(true)
    expect(fixQualifies({ ...fix, accuracyM: 20 }, now, 3, FIX_POLICIES.precise)).toBe(false)
    expect(fixQualifies({ ...fix, accuracyM: 12 }, now, 3, FIX_POLICIES.precise)).toBe(true)
    expect(fixQualifies({ ...fix, accuracyM: 35 }, now, 10, FIX_POLICIES.battery)).toBe(false)
    expect(fixQualifies({ ...fix, accuracyM: 35 }, now, 20, FIX_POLICIES.battery)).toBe(true)
  })

  it('waits longer before calling a sparse recording stopped', () => {
    expect(liveGapSeconds()).toBe(30)
    expect(liveGapSeconds(FIX_POLICIES.battery)).toBe(30)
    expect(liveGapSeconds({ ...FIX_POLICIES.battery, distanceIntervalM: 25 })).toBe(50)
  })
})

describe('activity settings', () => {
  it('drops what it cannot read and leaves the default unstored', () => {
    expect(readActivitySettings({ activity: 'swim', fixPolicy: 'default', autoPause: 'yes' })).toBeUndefined()
    expect(readActivitySettings({ activity: 'ski-tour', fixPolicy: 'battery', autoPause: true })).toEqual({
      activity: 'ski-tour',
      fixPolicy: 'battery',
      autoPause: true,
    })
    expect(withActivitySettings({ activity: 'hike', autoPause: true }, { autoPause: false })).toEqual({
      activity: 'hike',
    })
  })
})

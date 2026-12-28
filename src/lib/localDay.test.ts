import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDayOf } from './localDay'

/** Half past five in the afternoon in Prince George, already the 29th in Greenwich. */
const EVENING = Date.UTC(2026, 11, 29, 1, 30)

describe('localDayOf', () => {
  const zone = process.env.TZ
  beforeEach(() => {
    process.env.TZ = 'America/Vancouver'
    vi.useFakeTimers({ now: EVENING })
  })
  afterEach(() => {
    vi.useRealTimers()
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  it('is the day on the wall, not the day in Greenwich', () => {
    expect(new Date().toISOString().slice(0, 10)).toBe('2026-12-29')
    expect(localDayOf()).toBe('2026-12-28')
  })

  it('takes a date or its milliseconds', () => {
    expect(localDayOf(EVENING)).toBe('2026-12-28')
    expect(localDayOf(new Date(EVENING))).toBe('2026-12-28')
  })

  it('pads months and days', () => {
    expect(localDayOf(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})

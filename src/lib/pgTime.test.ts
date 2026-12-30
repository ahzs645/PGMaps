import { expect, it, vi } from 'vitest'
import { zonedTime } from '@pgmaps/geo-toolkit/calculations/astronomy'

it('keeps PG time on older devices through the former clock changes and preserves historical dates', async () => {
  // Simulate the old Pacific rules without depending on the runner's IANA edition.
  class OldClock extends Intl.DateTimeFormat {
    constructor(...[locales, options]: ConstructorParameters<typeof Intl.DateTimeFormat>) {
      super(
        locales,
        options?.timeZone === 'America/Vancouver' ? { ...options, timeZone: 'America/Los_Angeles' } : options,
      )
    }
  }
  vi.stubGlobal('Intl', Object.create(Intl, { DateTimeFormat: { value: OldClock } }))
  try {
    const { pgDay, pgZoneAt, pgTimeFormatter } = await import('./pgTime')
    const clock = pgTimeFormatter({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    expect(clock(Date.parse('2025-12-29T21:00Z'))).toBe('13:00')
    expect(clock(Date.parse('2026-11-01T08:59Z'))).toBe('01:59')
    expect(clock(Date.parse('2026-11-01T09:00Z'))).toBe('02:00')
    expect(clock(Date.parse('2026-12-29T21:00Z'))).toBe('14:00')
    const midnight = Date.parse('2027-01-01T07:00Z')
    expect(pgDay(midnight - 1)).toBe('2026-12-31')
    expect(pgDay(midnight)).toBe('2027-01-01')
    expect(clock(midnight)).toBe('00:00')
    const spring = Date.parse('2027-03-14T09:30Z')
    expect(zonedTime('2027-03-14', '02:30', pgZoneAt(spring)).getTime()).toBe(spring)
  } finally {
    vi.unstubAllGlobals()
  }
})

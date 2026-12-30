import { timeZoneOffsetMs, zonedClock } from '@pgmaps/geo-toolkit/calculations/astronomy'

export const PG_ZONE = 'America/Vancouver'

// On older devices November 1, 2026 is still a fall-back day in BC. Detect
// those rules once. Keep historical times and up-to-date IANA data intact.
const oldRules = timeZoneOffsetMs(new Date('2026-12-01T12:00:00Z'), PG_ZONE) === -8 * 3_600_000
const november = Date.parse('2026-11-01T07:00:00Z')
// IANA's Etc/GMT sign is reversed. +7 is seven hours west of Greenwich.
const fixed = 'Etc/GMT+7'
export const pgZoneAt = (instant: number) => (oldRules && instant >= november ? fixed : PG_ZONE)
export const pgDay = (instant: number) => zonedClock(new Date(instant), pgZoneAt(instant)).day

/** Select the zone for the observation's own date, even in a much newer report. */
export function pgTimeFormatter(options: Intl.DateTimeFormatOptions) {
  const local = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: PG_ZONE })
  const winter = oldRules ? new Intl.DateTimeFormat('en-CA', { ...options, timeZone: fixed }) : local
  return (instant: number) => (pgZoneAt(instant) === fixed ? winter : local).format(instant)
}

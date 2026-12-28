/**
 * A calendar day as PGMaps records it: `YYYY-MM-DD` in this device's time zone.
 *
 * `new Date().toISOString().slice(0, 10)` is the day in Greenwich, which in British Columbia is
 * tomorrow from four or five in the afternoon: a field check, a review or an export made in the
 * evening was stamped with a day that had not come yet. Stamp and compare "today" with this, and
 * keep `toISOString` for days that are UTC by their source (a satellite pass, a radar listing).
 *
 * An atom takes `localDay` from `src/lib/state/clock.ts` instead, so its tests can set the day.
 * Portable: no DOM, no imports.
 */
export function localDayOf(at: Date | number = Date.now()): string {
  const date = typeof at === 'number' ? new Date(at) : at
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/**
 * Times are UTC milliseconds from the source's fixed-PST columns. They are shown in Pacific local time,
 * the clock people in B.C. read, with the zone the browser's own rules give that moment (PST or PDT).
 * The source's `DATE` text ("… 2PM (PCT)") is never parsed or shown as a zone.
 */
const ZONE = 'America/Vancouver'
const hourFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
})
const tickFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, month: 'short', day: 'numeric' })
const tooltipFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

export const localHour = (time: number) => hourFormat.format(time)
export const dayTick = (time: number) => tickFormat.format(time)
export const hourTip = (time: number) => tooltipFormat.format(time)

export function ageText(observed: number | null, now: number): string {
  if (observed == null) return 'time unknown'
  const minutes = Math.round((now - observed) / 60_000)
  if (minutes < 0) return 'just now'
  if (minutes < 90) return `${Math.max(1, minutes)} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.round(hours / 24)} days ago`
}

/** "Thu, Dec 18, 2:00 p.m. PST (3 h ago)". The time is the hour ending, as the source publishes it. */
export const observedText = (observed: number | null, now: number) =>
  observed == null ? 'at an unknown time' : `${localHour(observed)} (${ageText(observed, now)})`

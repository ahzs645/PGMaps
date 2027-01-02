import { semesterForDate, type Meeting, type Row, type Term } from './schedule'

export const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const calendarLink = 'https://www.unbc.ca/calendar/undergraduate/semester-dates'
// UNBC academic dates, 2026–27. Suppress regular recurrences only.
// A dated one-off or explicit exam takes precedence over a general break.
const breaks = [
  ['2026-09-07', '2026-09-07'],
  ['2026-09-30', '2026-09-30'],
  ['2026-10-12', '2026-10-12'],
  ['2026-11-09', '2026-11-13'],
  ['2026-12-25', '2027-01-01'],
  ['2027-02-15', '2027-02-19'],
  ['2027-03-26', '2027-03-26'],
  ['2027-03-28', '2027-03-29'],
  ['2027-05-24', '2027-05-24'],
  ['2027-06-26', '2027-06-26'],
  ['2027-07-01', '2027-07-01'],
  ['2027-08-02', '2027-08-02'],
]

export function onBreak(date: string) {
  return breaks.some(([a, b]) => a <= date && date <= b)
}

export function termName(term: string) {
  const month: Record<string, string> = {
    '01': 'January',
    '03': 'May',
    '05': 'September',
  }
  return month[term.slice(4)] + ' ' + term.slice(0, 4)
}

export function termsForTime(terms: Term[], date: string) {
  const primary = semesterForDate(date)
  return terms.filter(
    (t) => t.term === primary || (!!t.firstMeeting && t.firstMeeting <= date && date <= t.lastMeeting),
  )
}

export function formatTime(time: string) {
  return time.slice(0, 2) + ':' + time.slice(2)
}
export function validTime(time: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/u.test(time)
}
export function validDate(date: string) {
  return (
    /^20\d\d-\d\d-\d\d$/u.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date)
  )
}

const shortDate = new Intl.DateTimeFormat('en-CA', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})
export function dayName(date: string) {
  return shortDate.format(new Date(date))
}

export function weekday(date: string) {
  return new Date(date).getUTCDay() || 7
}

export function meetingDays(m: Meeting) {
  if (m.days.length > 0) return m.days
  if (m.startDate && m.startDate === m.endDate) return [weekday(m.startDate)]
  return []
}

export function scheduled(m: Meeting) {
  return !!(
    m.startDate &&
    m.endDate &&
    m.beginTime < m.endTime &&
    validTime(formatTime(m.beginTime)) &&
    validTime(formatTime(m.endTime)) &&
    meetingDays(m).length > 0
  )
}

export function nextDate(m: Meeting, from: string) {
  if (!scheduled(m) || m.endDate < from) return
  const day = new Date(Math.max(Date.parse(m.startDate), Date.parse(from)))
  const weekdays = meetingDays(m)
  for (let date = day.toISOString().slice(0, 10); date <= m.endDate; date = day.toISOString().slice(0, 10)) {
    if (weekdays.includes(day.getUTCDay() || 7) && (m.startDate === m.endDate || m.exam || !onBreak(date))) return date
    day.setUTCDate(day.getUTCDate() + 1)
  }
}

function byTime(a: Row, b: Row) {
  return a.meeting.beginTime.localeCompare(b.meeting.beginTime) || a.section.course.localeCompare(b.section.course)
}

// Find the nearest day with results. A class stops being current at its end
// minute. Never turn a blank time or a date range without days into all-day use.
export function happening(rows: Row[], date: string, time: string) {
  const active: Row[] = []
  const next: Row[] = []
  const minute = time.replace(':', '')
  const tomorrow = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10)
  let upcoming = ''
  for (const row of rows) {
    const m = row.meeting
    const day = nextDate(m, m.endTime <= minute ? tomorrow : date)
    if (!day) continue
    if (day === date && m.beginTime <= minute) {
      active.push(row)
      continue
    }
    if (!upcoming || day < upcoming) {
      upcoming = day
      next.length = 0
    }
    if (day === upcoming) next.push(row)
  }
  return { active: active.sort(byTime), next: next.sort(byTime), upcoming }
}

export function roomOf(m: Meeting) {
  if (m.online) return ''
  return m.place?.number ?? m.room.toUpperCase().replace(/^(\d)-/u, '0$1-')
}

export function inSlot(m: Meeting, day: number, hour: number) {
  if (!meetingDays(m).includes(day)) return false
  if (hour < 0) return true
  return scheduled(m) && Number(m.beginTime) < (hour + 2) * 100 && Number(m.endTime) > hour * 100
}

export function semesterRows(rows: Row[], day: number, hour: number) {
  if (!day) return rows
  return rows.filter(({ meeting }) => inSlot(meeting, day, hour)).sort(byTime)
}

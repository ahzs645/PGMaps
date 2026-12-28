import { readCampusTime, writeCampusTime } from '@/pages/dev-indoor-maps/openHours'
import { dayText } from '@/pages/dev-indoor-maps/studyRooms.ts'

const DAYS = 14
const days = (from: string) =>
  Array.from({ length: DAYS }, (_, i) =>
    new Date(Date.parse(from + 'T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10),
  )
const halfHours = Array.from(
  { length: 48 },
  (_, i) => String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'),
)

/** The days and times a trip can be asked for, in campus time wherever the phone is. A link's own time is one of them. */
export function leavingChoices(at: string, now = new Date()) {
  const today = writeCampusTime(now).slice(0, 10)
  const [day, time] = at.split('T')
  const listed = (all: string[], own: string) => (all.includes(own) ? all : [...all, own].sort())
  return {
    day,
    time,
    days: listed(days(today), day).map((value) => ({
      value,
      label: value === today ? 'Today' : dayText(value),
    })),
    times: listed(halfHours, time).map((value) => ({ value, label: value.replace(/^0/, '') })),
  }
}
/** The next half hour on campus, to start from. */
export function nextHalfHour(now = new Date()) {
  return writeCampusTime(new Date(Math.ceil(now.getTime() / 1_800_000) * 1_800_000))
}

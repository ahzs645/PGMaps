import { writeCampusTime } from '../openHours'
import classrooms from './classrooms.json'

export const browseClasses = 'https://selfservice.unbc.ca/StudentRegistrationSsb/ssb/term/termSelection?mode=search'

export type Term = {
  term: string
  description: string
  firstMeeting: string
  lastMeeting: string
  retrieved: string
  sha256: string
}
export type PublishedMeeting = {
  campus: string
  campusDescription: string
  building: string
  days: number[]
  startDate: string
  endDate: string
  beginTime: string
  endTime: string
  buildingDescription: string
  room: string
  meetingTypeDescription: string
  meetingScheduleType: string

  exam: boolean
}
export type Meeting = PublishedMeeting & {
  online: boolean
  place?: { number: string; floor: string }
}
type Section = {
  course: string
  section: string
  crn: string
  title: string
  type: string
  campus: string
  meetings: PublishedMeeting[]
}
export type Snapshot = { term: string; sections: Section[] }

// Some devices still fall back an hour in November 2026 despite BC adopting UTC−7.
const oldZone = writeCampusTime(new Date('2027-01-01T12:00:00Z')) !== '2027-01-01T05:00'
export function campusTime(at: Date) {
  const stamp =
    oldZone && at.getTime() >= Date.UTC(2026, 2, 8, 10)
      ? new Date(at.getTime() - 7 * 3600000).toISOString().slice(0, 16)
      : writeCampusTime(at)
  return { date: stamp.slice(0, 10), time: stamp.slice(11) }
}

export function semesterForDate(date: string) {
  const period = Math.floor((Number(date.slice(5, 7)) - 1) / 4)
  return date.slice(0, 4) + ['01', '03', '05'][period]
}

const buildings: Record<string, string> = {
  ADM: '03',
  LAB: '04',
  LIB: '05',
  CFC: '06',
  AGO: '07',
  LAB8: '08',
  NHSC: '09',
  TAL: '10',
}

export function classroom(number: string) {
  if (Object.hasOwn(classrooms, number)) return { number, floor: classrooms[number as keyof typeof classrooms] }
}

/** Timetables sometimes name another campus or a now-renumbered room. Never guess from the digits. */
export function locate(m: PublishedMeeting): Meeting {
  const number = m.room.toUpperCase().replace(/^(\d)-/u, '0$1-')
  const online = m.campus === 'Z' || m.building === 'ONLINE' || number === 'ONLINE'
  const matches =
    !online &&
    m.campus === 'P' &&
    m.campusDescription === 'Prince George' &&
    buildings[m.building] === number.split('-')[0]
  return { ...m, online, place: matches ? classroom(number) : undefined }
}

export function decodeSchedule(term: string, data: Snapshot) {
  if (data.term !== term) throw new Error('Wrong semester')
  return data.sections
    .filter((s) => s.campus === 'Prince George')
    .flatMap((s) =>
      s.meetings.map((meeting, i) => {
        const m = locate(meeting)
        const fields = [
          s.course,
          s.course + s.section,
          s.title,
          s.crn,
          m.room,
          m.place?.number,
          m.online ? 'Online' : m.building,
          m.buildingDescription,
        ]
        return {
          term,
          id: term + '-' + s.crn + '-' + i,
          section: s,
          meeting: m,
          search: fields.map((v) => compact(v ?? '')).join('|'),
        }
      }),
    )
}

export type Row = ReturnType<typeof decodeSchedule>[number]

function compact(text: string) {
  return text.toLowerCase().replace(/[\s-]/g, '')
}

export function searchMeetings(
  rows: ReturnType<typeof decodeSchedule>,
  query: string,
  exams: boolean,
  mapped: boolean,
) {
  const byRoom = /^\d{1,2}-/u.test(query.trim())
  const text = compact(byRoom ? query.trim().replace(/^0(\d)-/u, '$1-') : query)
  return rows.filter(({ meeting, search }) => {
    if (meeting.exam !== exams || (mapped && !meeting.place)) return false
    return byRoom
      ? [meeting.room, meeting.place?.number].some(
          (room) => room && compact(room.replace(/^0(\d)-/u, '$1-')).startsWith(text),
        )
      : search.includes(text)
  })
}

const weekdays = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const dateFormat = new Intl.DateTimeFormat('en-CA', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
export function meetingTime(m: Meeting) {
  const days = m.days.map((day) => weekdays[day]).join(' ')
  const hours = [m.beginTime, m.endTime]
    .filter(Boolean)
    .map((t) => t.slice(0, 2) + ':' + t.slice(2))
    .join('–')
  const dates = [...new Set([m.startDate, m.endDate].filter(Boolean))]
    .map((date) => dateFormat.format(new Date(date)))
    .join(' – ')
  return [days, hours || 'Time not listed', dates].filter(Boolean).join(' · ')
}

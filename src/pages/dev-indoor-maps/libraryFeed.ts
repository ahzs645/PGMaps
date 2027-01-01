/**
 * Reads the UNBC Library's public booking site (LibCal): its study rooms, their free times and the opening
 * hours. Shared by the page, the small service in `scripts/library-worker` and the script that lists the
 * rooms. It takes what it reads as text or JSON, so it uses no network and no DOM.
 */
export const LIBCAL = 'https://unbc.libcal.com'
/** The library's own numbers on LibCal: its account, its building, and the rooms anyone at UNBC may book. */
export const libcal = { account: 4117, building: 1637, roomGroups: [2928, 2929] } as const
export const bookingPage = (id?: number) => LIBCAL + (id ? '/space/' + id : '/reserve/study-rooms')
export const hoursUrl = (weeks: number) =>
  `${LIBCAL}/api_hours_grid.php?iid=${libcal.account}&format=json&weeks=${weeks}`

/** "YYYY-MM-DDTHH:MM" on the campus clock. These compare as text. */
export type ClockTime = string
export type FreeSpan = [from: ClockTime, to: ClockTime]

export interface StudyRoom {
  /** LibCal's number, which its booking page takes. */
  id: number
  name: string
  /** As the map writes it: "05-243". */
  room: string
  seats: number
  photo?: string
  has: string[]
  access: string[]
  notes?: string[]
  directions: string[]
  power?: boolean
  accessible?: boolean
}

export interface RoomTimes {
  /** When the library was asked, as an ISO time. */
  read: string
  /** The campus dates asked for, the last one not included. */
  from: string
  to: string
  /** The free times of each room by its LibCal number. A room with none has an empty list. */
  rooms: Record<string, FreeSpan[]>
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’' }
const text = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[\da-f]+|\w+);/gi, (whole, name: string) =>
      name[0] === '#'
        ? String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
        : (entities[name] ?? whole),
    )
    .replace(/\s+/g, ' ')
    .trim()
const items = (html: string) => Array.from(html.matchAll(/<li>([\s\S]*?)<\/li>/g), ([, item]) => text(item))
/** Text as a script on the page writes it: "Study\u0020Rooms". */
const written = (value: string) =>
  value.replace(/\\u([\da-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))

/** The rooms on the booking page that anyone may book, with their seats. */
export function readListing(html: string): { id: number; title: string; seats: number; photo?: string }[] {
  const found = Array.from(html.matchAll(/resources\.push\(\{([\s\S]*?)\}\);/g), ([, entry]) => {
    const number = (key: string) => Number(entry.match(new RegExp(`\\b${key}: (\\d+)`))?.[1] ?? NaN)
    const title = written(entry.match(/title: "([^"]*)"/)?.[1] ?? '').replace(/ \(Capacity \d+\)$/, '')
    const photo = entry.match(/thumbnail: "(https:[^"]+)"/)?.[1]
    return { id: number('eid'), group: number('gid'), title, seats: number('capacity'), photo }
  }).filter(({ group }) => (libcal.roomGroups as readonly number[]).includes(group))
  if (!found.length || found.some(({ id, title, seats }) => !(id > 0) || !title || !(seats > 0)))
    throw Error('The booking page no longer lists the study rooms as it did.')
  return found.map(({ id, title, seats, photo }) => ({ id, title, seats, ...(photo && { photo }) }))
}

/** What a room's own page says of it. */
export function readRoomPage(html: string): Omit<StudyRoom, 'id' | 'name' | 'seats' | 'photo'> {
  const section = (name: string) => {
    const start = html.indexOf(`s-lc-section-${name}"`)
    return start < 0 ? '' : html.slice(html.indexOf('>', start) + 1, html.indexOf('</div>', start))
  }
  const description = section('description')
  const directions = section('directions')
  const number = text(directions).match(/\broom number (\d{1,2})-(\d{3}[a-z]?)\b/i)
  if (!number) throw Error('The page gives no library room number.')
  const [before, after = ''] = description.split(/Accessibility information:/i)
  // A list inside an item (the assistive software) joins its item.
  const lists = before.replace(/<li>([^<]*)<ul>([\s\S]*?)<\/ul>\s*<\/li>/g, (_, title: string, inner: string) => {
    return '<li>' + title.trim().replace(/:?$/, ': ') + items(inner).join(', ') + '</li>'
  })
  const notes = Array.from(before.matchAll(/<p>([\s\S]*?)<\/p>/g), ([, p]) => text(p)).filter(
    (p) => p && !/^this room contains/i.test(p),
  )
  return {
    room: number[1].padStart(2, '0') + '-' + number[2].toUpperCase(),
    has: items(lists),
    access: items(after),
    ...(notes.length && { notes }),
    directions: items(directions),
    ...(/fa-plug/.test(description) && { power: true }),
    ...(/fa-wheelchair/.test(description) && { accessible: true }),
  }
}

const zone = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Vancouver',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const campusDate = (at: Date) => {
  const part: Record<string, string> = {}
  for (const { type, value } of zone.formatToParts(at)) part[type] = value
  return `${part.year}-${part.month}-${part.day}`
}
const DAYS = 14
/** What asks LibCal for the free times of two weeks from a moment. It answers anyone but another website's page. */
export function timesRequest(at: Date) {
  const from = campusDate(at)
  const to = new Date(Date.parse(from + 'T00:00:00Z') + DAYS * 86_400_000).toISOString().slice(0, 10)
  const form = { lid: libcal.building, gid: 0, eid: -1, seat: 0, seatId: 0, zone: 0, start: from, end: to }
  return {
    from,
    to,
    url: LIBCAL + '/spaces/availability/grid',
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: bookingPage(),
    },
    body: Object.entries({ ...form, pageIndex: 0, pageSize: 50 })
      .map(([key, value]) => key + '=' + value)
      .join('&'),
  }
}

const clockTime = (value: unknown): ClockTime => {
  const parts = typeof value === 'string' && value.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d):\d\d$/)
  if (!parts) throw Error('The library sent a time that could not be read.')
  return parts[1] + 'T' + parts[2]
}

/** Joins the half hours LibCal lists. One with a class name is booked or held, whatever the class. */
export function readTimes(answer: unknown, ids: readonly number[]): RoomTimes['rooms'] {
  const slots = (answer as { slots?: unknown } | null)?.slots
  if (!Array.isArray(slots)) throw Error('The library’s times could not be read.')
  const rooms: RoomTimes['rooms'] = Object.fromEntries(ids.map((id) => [String(id), []]))
  const free = slots
    .filter((slot: { itemId?: unknown; className?: unknown }) => String(slot.itemId) in rooms && !slot.className)
    .map((slot: { itemId: number; start: unknown; end: unknown }) => ({
      id: String(slot.itemId),
      from: clockTime(slot.start),
      to: clockTime(slot.end),
    }))
    .sort((a, b) => a.from.localeCompare(b.from))
  for (const { id, from, to } of free) {
    const last = rooms[id].at(-1)
    if (last && last[1] >= from) last[1] = to > last[1] ? to : last[1]
    else rooms[id].push([from, to])
  }
  return rooms
}

export interface DayHours {
  date: string
  /** As the library words it: "8:30am - 4:30pm", "24 Hours", "Closed". */
  words: string
  /** Left out where the library only wrote words, or nothing yet. */
  spans?: [open: string, close: string][]
}
export interface PlaceHours {
  id: number
  name: string
  url?: string
  /** One of the library's desks or rooms, not the building. */
  part: boolean
  days: DayHours[]
}

/** "8:30am" as "08:30". */
export function readTimeOfDay(value: string): string {
  const parts = value.trim().match(/^(\d{1,2})(?::(\d\d))?\s*([ap])\.?m\.?$/i)
  if (!parts || +parts[1] < 1 || +parts[1] > 12) throw Error('The library’s hours have a time that could not be read.')
  const hour = (Number(parts[1]) % 12) + (parts[3].toLowerCase() === 'p' ? 12 : 0)
  return String(hour).padStart(2, '0') + ':' + (parts[2] ?? '00')
}

interface HoursDay {
  date: string
  rendered?: string
  times?: { status?: string; hours?: { from: string; to: string }[] }
}
/** The library's opening hours, from the feed LibCal has for other websites. */
export function readLibraryHours(answer: unknown): PlaceHours[] {
  const locations = (answer as { locations?: unknown } | null)?.locations
  if (!Array.isArray(locations) || !locations.length) throw Error('The library’s hours could not be read.')
  return locations.map(
    (place: { lid: number; name: string; url?: string; category?: string; weeks: Record<string, HoursDay>[] }) => ({
      id: Number(place.lid),
      name: String(place.name),
      ...(/^https:/.test(place.url ?? '') && { url: place.url }),
      part: place.category !== 'library',
      days: place.weeks
        .flatMap((week) => Object.values(week))
        .map(({ date, rendered, times }): DayHours => {
          const spans =
            times?.status === '24hours'
              ? [['00:00', '24:00'] as [string, string]]
              : times?.status === 'closed'
                ? []
                : times?.status === 'open' && times.hours
                  ? times.hours
                      .map(({ from, to }): [string, string] => {
                        const close = readTimeOfDay(to)
                        return [readTimeOfDay(from), close === '00:00' ? '24:00' : close]
                      })
                      .sort(([a], [b]) => a.localeCompare(b))
                  : undefined
          return { date, words: text(rendered ?? '') || 'Not published', ...(spans && { spans }) }
        })
        .sort((a, b) => a.date.localeCompare(b.date)),
    }),
  )
}

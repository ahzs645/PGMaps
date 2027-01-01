import { describe, expect, it } from 'vitest'
import { readLibraryHours, readListing, readRoomPage, readTimeOfDay, readTimes } from './libraryFeed'
import {
  asHours,
  campusClock,
  comingDays,
  freeDays,
  freeOn,
  groupRooms,
  openAt,
  opensNext,
  roomStatus,
  studyRooms,
  libraryPlaces,
  studyAvailability,
  studyParams,
  readStudyLink,
  studyWindow,
  studyVisit,
  currentStudyTimes,
  studyRefreshDelay,
  refreshStudyTimes,
} from './studyRooms'
import { hoursText } from './openHours'
import { studyMap } from './studyMap'
import seats from './room-seats.json'

it('shares only the visit length and arrival delay, clearing unrelated values from a pasted link', () => {
  const query = studyParams('view=study&booking=11258&person=example&accessible=1&arriveIn=5&out=lift:West', {
    duration: 30,
    after: 10,
  })
  expect(query.toString()).toBe('view=study&studyFor=30&arriveIn=10')
  expect(readStudyLink(query)).toEqual({ duration: 30, after: 10 })
  expect(studyParams('room=05-161', { duration: -1, after: 10 }).toString()).toBe('view=study')
  expect(studyParams('', { duration: 45, after: 99 }).toString()).toBe('view=study&studyFor=45')
  expect(studyParams('view=study&studyFor=45&arriveIn=10&from=P01').toString()).toBe('from=P01')
  expect(studyParams('view=stats&studyFor=45&floor=2').toString()).toBe('view=stats&floor=2')
})

const push = (eid: number, gid: number, title: string, capacity: number) =>
  `resources.push({ id: "eid_${eid}", title: "${title} (Capacity ${capacity})", eid: ${eid}, gid: ${gid}, lid: 1637, capacity: ${capacity}, thumbnail: "https://example.org/${eid}.jpg", });`
const roomPage = `
<div class="s-lc-section-description" role="region" aria-label="description"><h2>Description</h2>
<p>This room contains:</p><ul>
<li>Desktop computer with this software:<ul><li>JAWS</li><li>Dragon</li></ul></li>
<li>Two outlets &amp; a desk</li></ul>
<p>Please keep noise to a minimum.</p><p>Accessibility information:</p>
<ul><li>Door width: 32&quot; (81cm)</li></ul><i class="fa fa-plug"></i></div>
<div class="s-lc-section-directions" role="region"><p>Room 12 (Library room number 5-219a) is upstairs:</p>
<ol><li>Take the stairs.</li><li>Turn left.</li></ol></div>`

describe('reading the library’s booking site', () => {
  it('lists the rooms anyone may book', () => {
    const html = push(1, 2928, 'Room\\u002001', 4) + push(2, 3891, 'Workstation\\u00201', 1)
    expect(readListing(html)).toEqual([{ id: 1, title: 'Room 01', seats: 4, photo: 'https://example.org/1.jpg' }])
    expect(() => readListing('<p>Moved</p>')).toThrow('no longer lists')
  })
  it('reads what a room has and its number', () => {
    expect(readRoomPage(roomPage)).toEqual({
      room: '05-219A',
      has: ['Desktop computer with this software: JAWS, Dragon', 'Two outlets & a desk'],
      access: ['Door width: 32" (81cm)'],
      notes: ['Please keep noise to a minimum.'],
      directions: ['Take the stairs.', 'Turn left.'],
      power: true,
    })
    expect(() => readRoomPage('<div></div>')).toThrow('room number')
  })
  it('joins free half hours and leaves out the booked ones and the checksums', () => {
    const slot = (itemId: number, start: string, end: string, className?: string) => ({
      itemId,
      start: `2026-12-24 ${start}:00`,
      end: `2026-12-24 ${end}:00`,
      checksum: 'x',
      className,
    })
    const slots = [
      slot(1, '09:00', '09:30'),
      slot(1, '08:30', '09:00'),
      slot(1, '09:30', '10:00', 's-lc-eq-checkout'),
      slot(1, '10:00', '10:30'),
      slot(9, '10:00', '10:30'),
    ]
    expect(readTimes({ slots }, [1, 2])).toEqual({
      '1': [
        ['2026-12-24T08:30', '2026-12-24T09:30'],
        ['2026-12-24T10:00', '2026-12-24T10:30'],
      ],
      '2': [],
    })
    expect(() => readTimes({ error: 'x' }, [1])).toThrow('could not be read')
  })
  it('orders opening periods and treats a midnight closing as the end of that day', () => {
    const [library] = readLibraryHours({
      locations: [
        {
          lid: libraryPlaces.library,
          name: 'Library',
          weeks: [
            {
              Friday: {
                date: '2026-07-24',
                times: {
                  status: 'open',
                  hours: [
                    { from: '2pm', to: '12am' },
                    { from: '9am', to: '12pm' },
                  ],
                },
              },
            },
          ],
        },
      ],
    })
    expect(library.days[0].spans).toEqual([
      ['09:00', '12:00'],
      ['14:00', '24:00'],
    ])
    expect(openAt(library, '2026-07-24T13:00')).toBe(false)
    expect(openAt(library, '2026-07-24T23:59')).toBe(true)
  })
  it('reads the hours feed', () => {
    const day = (date: string, times: object, rendered: string) => ({ date, times, rendered })
    const [library] = readLibraryHours({
      locations: [
        {
          lid: 6514,
          name: 'Library',
          category: 'library',
          url: 'https://library.unbc.ca',
          weeks: [
            {
              Thursday: day(
                '2026-12-24',
                { status: 'open', hours: [{ from: '8:30am', to: '4:30pm' }] },
                '8:30am - 4:30pm',
              ),
              Friday: day('2026-12-25', { status: 'closed' }, 'Closed'),
              Saturday: day('2026-12-26', { status: '24hours' }, '24 Hours'),
              Sunday: day('2026-12-27', { status: 'text', text: 'By appointment' }, 'By appointment'),
            },
          ],
        },
      ],
    })
    expect(library.part).toBe(false)
    expect(library.days.map(({ spans }) => spans)).toEqual([[['08:30', '16:30']], [], [['00:00', '24:00']], undefined])
    expect(openAt(library, '2026-12-24T16:29')).toBe(true)
    expect(openAt(library, '2026-12-24T16:30')).toBe(false)
    expect(openAt(library, '2026-12-26T23:59')).toBe(true)
    expect(openAt(library, '2026-12-27T12:00')).toBeUndefined()
    expect(opensNext(library, '2026-12-24T07:00')).toBe('8:30')
    expect(opensNext(library, '2026-12-24T17:00')).toBe('Sat 0:00')
    expect(opensNext(library, '2026-12-26T09:00')).toBeUndefined()
    expect(comingDays(library, '2026-12-25T10:00').map(({ words }) => words)).toEqual([
      'Closed',
      '24 Hours',
      'By appointment',
    ])
    expect(hoursText(asHours(library), new Date('2026-12-24T20:00:00Z'))).toContain('until')
  })
  it('reads noon and midnight', () => {
    expect(['12am', '12:15pm', '8:30am', '11pm'].map(readTimeOfDay)).toEqual(['00:00', '12:15', '08:30', '23:00'])
    expect(() => readTimeOfDay('13pm')).toThrow()
  })
})

describe('whether a room is free', () => {
  const times: [string, string][] = [
    ['2026-12-24T08:30', '2026-12-24T10:00'],
    ['2026-12-24T14:00', '2026-12-24T16:30'],
    ['2027-01-04T08:00', '2027-01-04T18:00'],
  ]
  it('says so in words', () => {
    const say = (now: string) => roomStatus(times, now).text
    expect(say('2026-12-24T08:30')).toBe('Free until 10:00')
    expect(say('2026-12-24T10:00')).toBe('Next free 14:00')
    expect(say('2026-12-23T17:00')).toBe('Next free Thu 8:30')
    expect(say('2026-12-24T17:00')).toBe('Next free Mon, Jan 4 8:00')
    expect(say('2027-01-04T18:00')).toBe('No free times listed')
    expect(roomStatus(times, '2026-12-24T17:00').state).toBe('none')
    expect(roomStatus(undefined, '2026-12-24T09:00').state).toBe('unknown')
  })
  it('does not call a room taken for the half hour that is running', () => {
    expect(roomStatus(times, '2026-12-24T13:40')).toMatchObject({ state: 'soon', text: 'Free from 14:00' })
    expect(roomStatus(times, '2026-12-24T13:29').state).toBe('later')
  })
  it('puts rooms under the words they share', () => {
    const [a, b, c] = studyRooms
    const answer = { read: '', from: '', to: '', rooms: { [a.id]: times, [b.id]: times, [c.id]: [] } }
    const say = (now: string) =>
      groupRooms([a, b, c], answer, now).map(({ title, rooms }) => [title, ...rooms.map(({ when }) => when)])
    expect(say('2026-12-24T09:00')).toEqual([
      ['Free now until 10:00', '', ''],
      ['No free times listed', ''],
    ])
    expect(say('2026-12-23T17:00')[0]).toEqual(['Free Thu from 8:30', '', ''])
    expect(say('2026-12-24T17:00')[0]).toEqual(['Free Mon, Jan 4 from 8:00', '', ''])
    expect(groupRooms([a], undefined, '2026-12-24T09:00')).toMatchObject([{ title: '', state: 'unknown' }])
  })
  it('lists the days and what is left of them', () => {
    const answer = { read: '', from: '', to: '', rooms: { '1': times } }
    expect(freeDays(answer, '2026-12-24T17:00')).toEqual(['2027-01-04'])
    expect(freeOn(times, '2026-12-24', '2026-12-24T11:00')).toEqual([times[1]])
  })
  it('keeps the campus clock', () => {
    expect(campusClock(new Date('2026-07-01T07:05:00Z'))).toBe('2026-07-01T00:05')
  })
})

it('keeps one entry for each study room, each in the Library', () => {
  expect(studyRooms.length).toBeGreaterThan(10)
  expect(new Set(studyRooms.map(({ room }) => room)).size).toBe(studyRooms.length)
  for (const { room, seats, has, directions, photo } of studyRooms) {
    expect(room).toMatch(/^05-\d{3}[A-Z]?$/)
    expect(seats).toBeGreaterThan(0)
    expect(has.length && directions.length).toBeTruthy()
    if (photo) expect(photo).toMatch(/^https:/)
  }
  expect(Object.keys(seats.rooms).every((room) => /^06-\d{3}$/.test(room))).toBe(true)
})

describe('free for a visit after walking there', () => {
  const [room] = studyRooms
  const now = '2026-07-24T09:00'
  const times = {
    read: '2026-07-24T16:00:00.000Z',
    from: '2026-07-24',
    to: '2026-07-25',
    rooms: {
      [room.id]: [
        [now, '2026-07-24T09:40'],
        ['2026-07-24T09:45', '2026-07-24T11:00'],
      ] as [string, string][],
    },
  }
  const open = (to: string) => ({
    id: libraryPlaces.library,
    name: 'Library',
    part: false,
    days: [{ date: times.from, words: '', spans: [['09:00', to] as [string, string]] }],
  })
  const instant = new Date(times.read)
  const availability = (close?: string) => studyAvailability(times, close ? [open(close)] : undefined, instant)
  const noTimes = studyAvailability(undefined, undefined, instant)
  it('respects a closed building, a late opening and a break in both the directory and map', () => {
    const library = open('12:00')
    const opts = { large: false, accessible: false, after: 0, duration: 0 }
    library.days[0].spans = []
    const closed = studyAvailability(times, [library], instant)
    expect(closed.status(room.id).state).toBe('none')
    expect(closed.times?.rooms[room.id]).toEqual([])
    expect(studyMap(studyVisit(closed, opts), false).notes.get('05')).toBe('Library closed')
    library.days[0].spans = [
      ['09:05', '09:25'],
      ['09:35', '10:00'],
    ]
    const split = studyAvailability(times, [library], instant)
    expect(split.status(room.id).text).toBe('Free from 9:05')
    expect(split.times?.rooms[room.id]).toEqual([
      ['2026-07-24T09:05', '2026-07-24T09:25'],
      ['2026-07-24T09:35', '2026-07-24T09:40'],
      ['2026-07-24T09:45', '2026-07-24T10:00'],
    ])
    expect(studyWindow([room], split, 5, 30)).toHaveLength(0)
    expect(studyMap(studyVisit(split, opts), true).named.get(room.room)?.text).toContain('from 9:05')
    expect(availability('09:25').status(room.id).text).toBe('Free until 9:25')
    expect(availability().status(room.id).text).toBe('Free until 9:40')
  })
  it('clips a booking that crosses midnight at a published closure on the following day', () => {
    const library = open('24:00')
    library.days.push({ date: times.to, words: 'Closed', spans: [] })
    const overnight = studyAvailability(
      { ...times, rooms: { [room.id]: [['2026-07-24T23:30', '2026-07-25T01:00']] } },
      [library],
      instant,
    )
    expect(overnight.times?.rooms[room.id]).toEqual([['2026-07-24T23:30', '2026-07-25T00:00']])
  })
  it('keeps the free times of a day that closes after midnight, into the next morning', () => {
    const library = open('02:00')
    library.days.push({ date: times.to, words: '', spans: [['10:00', '17:00']] })
    const late = studyAvailability(
      {
        ...times,
        rooms: {
          [room.id]: [
            [now, '2026-07-24T12:00'],
            ['2026-07-24T23:30', '2026-07-25T11:00'],
          ],
        },
      },
      [library],
      instant,
    )
    expect(late.open).toBe(true)
    expect(late.times?.rooms[room.id]).toEqual([
      [now, '2026-07-24T12:00'],
      ['2026-07-24T23:30', '2026-07-25T02:00'],
      ['2026-07-25T10:00', '2026-07-25T11:00'],
    ])
    const at = (time: string) => openAt(library, time)
    expect(['2026-07-24T08:59', '2026-07-24T23:59', '2026-07-25T01:59', '2026-07-25T02:00'].map(at)).toEqual([
      false,
      true,
      true,
      false,
    ])
  })
  it('requires one continuous span and accounts for both walking time and closing time', () => {
    const visit = (after: number, duration: number, close = '12:00') =>
      studyWindow([room], availability(close), after, duration)
    expect(visit(0, 45)).toHaveLength(0)
    expect(visit(10, 30)[0].rooms[0].room).toEqual(room)
    expect(visit(15, 30)).toHaveLength(0)
    expect(visit(15, 30, '09:25')).toHaveLength(0)
    expect(visit(0, 30, '09:25')).toHaveLength(0)
    expect(visit(45, 60)).toHaveLength(1)
    expect(visit(45, 60, '10:44')).toHaveLength(0)
  })
  it('gives both clients the same status with and without opening hours', () => {
    const opts = { large: false, accessible: false, after: 10, duration: 30 }
    const visit = studyVisit(availability(), opts)
    expect(visit.title).toBe('1 room fits your visit')
    expect(visit.details).toContain('Building hours unconfirmed')
    expect(studyVisit(availability('09:25'), opts).title).toBe('No listed times cover this visit')
    expect(studyVisit(noTimes, opts).details).toBeUndefined()
  })
  it.each([false, true])('keeps floor colours and the campus badge in step with the visit (dark %s)', (dark) => {
    const draw = (duration: number, after = 0, accessible = false) =>
      studyMap(studyVisit(availability('12:00'), { large: false, accessible, duration, after }), dark)
    const initial = draw(0)
    expect(initial.notes.get('05')).toBe('1 room free')
    const fit = draw(30, 10)
    expect(fit.notes.get('05')).toBe('1 room fits')
    const green = fit.legend.find(({ id }) => id === 'study-free')!
    expect(green.label).toBe('Fits your visit')
    expect(fit.named.get(room.room)?.text).toContain('9:40')
    expect(fit.tint.get('2')?.get(room.room)).toBe(green.colour)
    // A later opening covers the requested window. The first span is not the right label.
    expect(draw(60, 45).named.get(room.room)?.text).toContain('11:00')
    for (const rejected of [draw(45), draw(30, 15), draw(30, 10, true)]) {
      expect(rejected.notes.get('05')).toBe('No matching times')
      expect(rejected.named.has(room.room)).toBe(false)
      expect(rejected.tint.get('2')?.get(room.room)).toBe(
        rejected.legend.find(({ id }) => id === 'study-other')!.colour,
      )
      expect([...rejected.tint.values()].flatMap((floor) => [...floor.values()])).not.toContain(green.colour)
    }
    expect(draw(0, 0, true).named.has(room.room)).toBe(false)
    expect(
      studyMap(studyVisit(noTimes, { large: false, accessible: false, duration: 30, after: 10 }), dark).legend.map(
        (entry) => entry.label,
      ),
    ).toEqual(['Study room'])
  })
  it('keeps the directory while dropping stale, missing and invalid availability', () => {
    const at = Date.parse(times.read)
    expect(studyRefreshDelay(times.read, at + 5000)).toBe(refreshStudyTimes - 5000)
    expect(studyRefreshDelay(times.read, at + 2 * refreshStudyTimes)).toBe(0)
    expect(studyRefreshDelay('malformed', at)).toBe(refreshStudyTimes)
    expect(studyRefreshDelay(undefined, at)).toBe(0)
    expect(currentStudyTimes({ ...times, rooms: {} }, at)).toBeUndefined()
    expect(currentStudyTimes({ ...times, rooms: { '999': [] } }, at)).toBeUndefined()
    expect(currentStudyTimes({ ...times, rooms: { [room.id]: [] } }, at)).toBeDefined()
    expect(
      currentStudyTimes({ ...times, rooms: { [room.id]: [['2026-02-30T10:00', '2026-02-30T11:00']] } }, at),
    ).toBeUndefined()
    expect(currentStudyTimes({ ...times, rooms: { [room.id]: [[now, 'invalid']] } }, at)).toBeUndefined()
    expect(groupRooms([studyRooms[1]], times, now)[0].title).toBe('Availability unknown')
    expect(currentStudyTimes(times, at + refreshStudyTimes)).toEqual(times)
    expect(currentStudyTimes(times, at + 2 * refreshStudyTimes)).toBeUndefined()
    expect(currentStudyTimes(times, at - 90000)).toBeUndefined()
    expect(currentStudyTimes({ ...times, read: 'yesterday' }, at)).toBeUndefined()
    expect(studyWindow([room], noTimes, 5, 45)[0]).toMatchObject({
      state: 'unknown',
      rooms: [{ room }],
    })
  })
})

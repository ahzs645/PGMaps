import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { visitorDirectory } from '../../../../scripts/indoor-maps/directory/rooms.mjs'
import { type Campus } from '../campus'
import { withoutHiddenPlaces } from '../hiddenPlaces'
import { withLowerFloors } from '../lowerFloors'
import { withRoomNames } from '../roomNames'
import { meetingsAtom, scheduleBase, subjectAtom, termsAtom } from '../state/classes'
import { happening, semesterRows, termsForTime, validDate, nextDate } from './classTimes'
import { campusTime, decodeSchedule, locate, meetingTime, searchMeetings, semesterForDate, type Term } from './schedule'
import classrooms from './classrooms.json'

const output = 'vendor/bcdatamapper/datascrapers/bc/unbc-schedule/output/'
const index: { terms: Term[] } = JSON.parse(readFileSync(output + 'index.json', 'utf8'))
const snapshot = (term: string) =>
  decodeSchedule(term, JSON.parse(gunzipSync(readFileSync(output + term + '.json.gz')).toString()))

it('opens each reviewed room on the correct floor of the published visitor', async () => {
  const campus = withRoomNames(withoutHiddenPlaces(withLowerFloors((await visitorDirectory()) as Campus)))
  for (const [number, floor] of Object.entries(classrooms)) {
    expect(campus.directory.pick(number, floor as Campus['floors'][number])?.name, number).toBe(number)
  }
  const used = new Set<string>()
  for (const { term } of index.terms) {
    for (const { meeting } of snapshot(term)) if (meeting.place) used.add(meeting.place.number)
  }
  expect([...used].sort()).toEqual(Object.keys(classrooms).sort())
})

it('reads only the selected semester and, on request, its matching subject from the data host', async () => {
  const paths: string[] = []
  function read(path: string) {
    paths.push(path)
    return readFileSync(output + path.slice(scheduleBase.length).split('?')[0])
  }
  const registry = testRegistry({
    dataFiles: {
      json: async (path) => JSON.parse(read(path).toString()),
      bytes: async (path) => new Uint8Array(read(path)),
    },
  })
  const terms = await settledValue(registry, termsAtom)
  const january = terms.find((t) => t.term === '202701')!
  const rows = await settledValue(registry, meetingsAtom([january]))
  expect(paths).toEqual([scheduleBase + 'index.json', scheduleBase + '202701.json.gz?v=' + january.sha256])
  expect(rows.filter((row) => !row.meeting.exam)).toHaveLength(694)
  expect(rows.filter((row) => !row.meeting.exam && row.meeting.place)).toHaveLength(624)
  const { versions } = await settledValue(registry, subjectAtom('CPSC'))
  expect(versions.find((v) => v.course === 'CPSC 101' && v.terms.includes('202701'))?.description).toBeTruthy()
  expect(paths).toHaveLength(4)
  await expect(settledValue(registry, meetingsAtom([{ ...january, sha256: '0'.repeat(64) }]))).rejects.toThrow(
    /changed/,
  )
  registry.dispose()
})

it('refuses to map mismatched, online and ambiguous rooms', () => {
  const m = searchMeetings(snapshot('202701'), '8-457', false, true)[0].meeting
  for (const changed of [
    { campus: 'Z' },
    { campus: 'X' },
    { campusDescription: 'Terrace' },
    { building: 'LAB' },
    { building: 'ONLINE' },
    { room: '8-457A' },
    { room: '' },
  ]) {
    expect(locate({ ...m, ...changed }).place).toBeUndefined()
  }
})
const semesterAt = (d: Date) => semesterForDate(campusTime(d).date)
it('Class and exam rooms stay separate, including older semesters', () => {
  const rows = snapshot('200501')
  const [lecture] = searchMeetings(rows, 'ANTH101', false, true)
  assert.equal(lecture.meeting.place?.number, '08-166')
  assert.match(meetingTime(lecture.meeting), /10:00–11:20/)
  assert.equal(searchMeetings(rows, '10001', true, false)[0].meeting.place?.number, '06-213')
  for (const query of ['anth 101 A1', '8-166', '08-166', lecture.section.title]) {
    assert.ok(searchMeetings(rows, query, false, false).includes(lecture))
  }
  const later = snapshot('202401')
  assert.equal(searchMeetings(later, 'anth102', false, false)[0].meeting.place?.number, '07-212')
  assert.equal(searchMeetings(later, 'anth102', true, false)[0].meeting.place?.number, '08-164')
  const missing = snapshot('201603')
  assert.equal(searchMeetings(missing, 'anth102', false, false)[0].meeting.room, '10-4074')
  assert.equal(searchMeetings(missing, 'anth102', false, true).length, 0)
})

it('Term changes follow Prince George civil time', () => {
  assert.equal(semesterAt(new Date('2026-05-01T03:00:00Z')), '202601')
  assert.equal(semesterAt(new Date('2026-05-01T10:00:00Z')), '202603')
  assert.equal(semesterAt(new Date('2026-09-01T12:00:00Z')), '202605')
})

it('The campus clock follows Pacific time across the 2026 change and midnight', () => {
  assert.deepEqual(campusTime(new Date('2025-01-08T07:01:00Z')), {
    date: '2025-01-07',
    time: '23:01',
  })
  assert.deepEqual(campusTime(new Date('2027-01-08T07:01:00Z')), {
    date: '2027-01-08',
    time: '00:01',
  })
  assert.equal(semesterAt(new Date('2027-01-01T07:00:00Z')), '202701')
  assert.equal(validDate('2027-02-29'), false)
  assert.equal(validDate('2024-02-29'), true)
})

it("A room's weekly grid and clock respect class boundaries, weekdays and breaks", () => {
  const rows = snapshot('202701')
  const room = searchMeetings(rows, '8-457', false, true)
  assert.equal(room.length, 7)
  const friday = semesterRows(room, 5, 14)
  assert.deepEqual(
    friday.map((r) => r.section.course + ' ' + r.section.section),
    ['CPSC 101 L1'],
  )
  assert.equal(semesterRows(friday, 5, 16).length, 0)
  const meeting = friday[0].meeting
  assert.equal(nextDate(meeting, '2027-01-01'), '2027-01-08')
  assert.equal(nextDate(meeting, '2027-02-19'), '2027-02-26')
  assert.equal(nextDate(meeting, '2027-03-26'), '2027-04-02')
  assert.equal(nextDate(meeting, '2027-04-10'), undefined)
  assert.deepEqual(happening(friday, '2027-01-08', '14:29').active, [])
  assert.equal(happening(friday, '2027-01-08', '14:30').active[0], friday[0])
  assert.equal(happening(friday, '2027-01-08', '15:49').active[0], friday[0])
  assert.deepEqual(happening(friday, '2027-01-08', '15:50'), {
    active: [],
    next: friday,
    upcoming: '2027-01-15',
  })
  assert.deepEqual(happening(friday, '2027-01-07', '14:35').active, [])
  assert.equal(nextDate({ ...meeting, days: [] }, '2027-01-01'), undefined)
  assert.equal(nextDate({ ...meeting, beginTime: '' }, '2027-01-01'), undefined)
  assert.equal(
    nextDate({ ...meeting, days: [], startDate: '2027-03-26', endDate: '2027-03-26' }, '2027-01-01'),
    '2027-03-26',
  )
})

it('Time search includes overlapping semesters without filling missing terms', () => {
  const active = termsForTime(index.terms, '2027-01-11')
  assert.deepEqual(
    active.map((t) => t.term),
    ['202701', '202605'],
  )
  const rows = active.flatMap((t) => snapshot(t.term))
  const found = happening(searchMeetings(rows, 'ENGR 400', false, true), '2027-01-11', '14:35')
  assert.equal(found.active[0].term, '202605')
  assert.equal(found.active[0].meeting.place?.number, '10-2522')
  assert.equal(termsForTime(index.terms, '2012-01-12').length, 0)
  assert.equal(termsForTime(index.terms, '2027-09-12').length, 0)
})

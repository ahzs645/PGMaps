import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  formatReviewed,
  problems,
  type Reviewed,
  type ReviewedGroup,
} from '../../../scripts/indoor-maps/directory/build.mjs'
import type { OfficePacket } from './offices'
import { officeTable, readOfficeTable, readWeek, writeWeek } from './officeTable'
import { changeGroup, emptyDraft, groupNow, reviewedWith, type Desk } from './organizationDraft'

const text = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const saved = text('../../../scripts/indoor-maps/directory/organizations.json')
const packet: OfficePacket = JSON.parse(text('./campus-directory.json'))
const desk: Desk = { file: JSON.parse(saved) as Reviewed, packet, draft: emptyDraft('one') }
const ids = packet.groups.map(({ id }) => id)

const full: Partial<ReviewedGroup> = {
  name: 'Paper, "Over the Edge"',
  links: [
    { title: 'Book a room', url: 'https://example.ca/book?a=1,2' },
    { title: 'Menu', url: 'https://example.ca/menu' },
  ],
  hours: {
    week: {
      mon: [['08:30', '16:30']],
      tue: [['08:30', '16:30']],
      thu: [
        ['08:30', '12:00'],
        ['20:00', '02:00'],
      ],
    },
    dates: [
      { from: '2027-02-15', to: '2027-02-19', spans: [], note: 'Reading week' },
      { from: '2027-03-01', spans: [['10:00', '14:00']] },
    ],
    source: 'Posted on the door',
    checked: '2026-12-01',
  },
  icon: 'news',
  show: 'icon',
  note: '=1+1',
}
const edited: Desk = { ...desk, draft: changeGroup(desk, 'over-the-edge', full) }
const read = (csv: string, from = desk) => readOfficeTable(from, ids, csv, 'offices.csv')
/** The table with one cell changed. */
const cell = (id: string, column: string, value: string) => 'id,' + column + '\r\n' + id + ',' + value + '\r\n'

describe('the offices as a spreadsheet', () => {
  it('changes nothing when it comes back as it was', () => {
    const plan = read(officeTable(desk, ids))
    expect(plan).toMatchObject({ changes: [], errors: [], unknown: [], absent: 0 })
    expect(plan.draft).toBe(desk.draft)
    expect(formatReviewed(reviewedWith(desk.file, plan.draft))).toBe(saved)
  })

  it('carries every new field there and back', () => {
    const table = officeTable(edited, ids)
    expect(read(table, edited)).toMatchObject({ changes: [], errors: [] })
    const plan = read(table)
    expect(plan.errors).toEqual([])
    expect(plan.changes.map(({ id }) => id)).toEqual(['over-the-edge'])
    expect(groupNow({ ...desk, draft: plan.draft }, 'over-the-edge')).toEqual(groupNow(edited, 'over-the-edge'))
    expect(problems(reviewedWith(desk.file, plan.draft), { packet })).toEqual([])
  })

  it('survives what a spreadsheet does to it: other line ends, and semicolons', () => {
    const table = officeTable(edited, ids)
    expect(read(table.replace(/\r\n/g, '\n').replace('\uFEFF', ''), edited)).toMatchObject({ changes: [], errors: [] })
    expect(read('id;name\n' + 'over-the-edge;Edge, the paper\n').changes[0].cells).toEqual([
      { column: 'name', was: 'Over the Edge', now: 'Edge, the paper' },
    ])
  })

  it('stops a spreadsheet from running a cell or reading a room as a date', () => {
    const table = officeTable(edited, ids)
    expect(table).toContain("'=1+1")
    expect(table).toContain("'06-370")
    expect(table).not.toMatch(/(^|,)[=+@]/m)
  })

  it('names the row of each error and leaves only those out', () => {
    const plan = read(
      [
        'id,name,type,website,hours,icon',
        'over-the-edge,Over the Edge,student,http://paper.example/,,',
        'nugss,NUGSS renamed,student,https://www.nugss.ca/,,',
        'nbcgss,Same,student,https://nbcgss.unbc.ca/,Mon-Fri early,',
        'moose,Same,student,https://nbcgss.unbc.ca/,,spoon',
        'nugss,Again,student,https://www.nugss.ca/,,',
        'nobody-here,,,,,',
      ].join('\n'),
    )
    expect(plan.errors.map(({ row }) => row)).toEqual([2, 4, 5, 6, 7])
    expect(plan.errors.map(({ message }) => message).join('\n')).toMatch(
      /https[^]*Mon-Fri 08:30-16:30[^]*icon[^]*Row 3 is the same[^]*needs a name/,
    )
    expect(plan.changes.map(({ row, id }) => [row, id])).toEqual([[3, 'nugss']])
    expect(plan.absent).toBeGreaterThan(100)
    expect(problems(reviewedWith(desk.file, plan.draft), { packet })).toEqual([])
  })

  it('adds an organization, and leaves alone those it does not have', () => {
    const plan = read(
      'name,type,website,rooms,hours,hours from,hours checked,colour\n' +
        'Test Desk,service,https://example.ca/,7-168,Mon-Fri 8:30-16:30,On the door,2026-12-01,red\n',
    )
    expect(plan.errors).toEqual([])
    expect(plan.unknown).toEqual(['colour'])
    const [added] = plan.changes
    expect(added).toMatchObject({ row: 2, added: true, id: 'test-desk' })
    const group = groupNow({ ...desk, draft: plan.draft }, 'test-desk')
    expect(group).toMatchObject({ kind: 'service', rooms: [{ room: '07-168', source: 'reported' }] })
    expect(group?.hours?.week.fri).toEqual([['08:30', '16:30']])
    expect(plan.absent).toBe(ids.length)
  })

  it('keeps what is known of a room that stays', () => {
    const before = groupNow(desk, 'nugss')!.rooms![0]
    const plan = read(cell('nugss', 'rooms', '"06-370, 06-352"'))
    expect(groupNow({ ...desk, draft: plan.draft }, 'nugss')?.rooms).toEqual([
      before,
      { room: '06-352', source: 'reported' },
    ])
  })

  it('needs a first row that names the columns', () => {
    expect(() => read('Over the Edge,student\n')).toThrow(/first row/)
    expect(() => read('id,name,name\n')).toThrow(/twice/)
  })

  it('reads a week the way people write one', () => {
    expect(readWeek('Monday to Wednesday 8:30-12:00, 13:00-16:30; Sat closed')).toEqual({
      mon: [
        ['08:30', '12:00'],
        ['13:00', '16:30'],
      ],
      tue: expect.anything(),
      wed: expect.anything(),
      sat: [],
    })
    expect(writeWeek(full.hours!)).toBe('Mon-Tue 08:30-16:30\nThu 08:30-12:00 20:00-02:00')
    expect(readWeek(writeWeek(full.hours!))).toEqual(full.hours!.week)
    expect(() => readWeek('08:30-16:30')).toThrow(/days first/)
    expect(() => readWeek('Fri-Mon 08:30-16:30')).toThrow(/days first/)
    expect(() => readWeek('Mon 08:30-16:30; Mon 18:00-20:00')).toThrow(/already/)
  })
})

import { describe, expect, it } from 'vitest'
import {
  dayText,
  hoursText,
  isOpen,
  nextChange,
  parseHours,
  readCampusTime,
  writeCampusTime,
  type Hours,
} from './openHours'

const at = (text: string) => readCampusTime(text)!
const next = (hours: Hours, text: string) => {
  const change = nextChange(hours, at(text))
  return change && writeCampusTime(change)
}
const weekday: [string, string][] = [['08:30', '17:00']]
// 13 July 2026 is a Monday.
const office = parseHours({ week: { mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: weekday } })

describe('reading hours', () => {
  it('keeps what a file says', () => {
    const given = {
      week: {
        mon: [
          ['08:30', '12:00'],
          ['13:00', '16:30'],
        ],
        sun: [],
      },
      dates: [{ from: '2026-12-25', to: '2027-01-03', spans: [], note: 'Winter closure' }],
      source: 'Posted on the door',
      checked: '2026-12-01',
    }
    expect(parseHours(given)).toEqual(given)
    expect(parseHours({ week: {} })).toEqual({ week: {} })
  })
  it.each([
    [undefined, /object/],
    [{}, /week/i],
    [{ week: { monday: [] } }, /"monday"/],
    [{ week: { mon: [['8:30', '17:00']] } }, /Monday.*08:30/],
    [{ week: { mon: [['24:00', '03:00']] } }, /Monday/],
    [{ week: { mon: [['08:30']] } }, /opening and a closing/],
    [
      {
        week: {
          mon: [
            ['08:00', '12:00'],
            ['11:00', '13:00'],
          ],
        },
      },
      /overlap/,
    ],
    [{ week: {}, dates: [{ from: '2026-02-30', spans: [] }] }, /not a date/],
    [{ week: {}, dates: [{ from: '2026-03-02', to: '2026-03-01', spans: [] }] }, /before the first/],
    [{ week: {}, dates: [{ from: '2026-03-02' }] }, /list of times/],
    [{ week: {}, checked: 'yesterday' }, /day checked/],
    [{ week: {}, open: true }, /"open"/],
  ])('refuses %j', (value, message) => {
    expect(() => parseHours(value)).toThrow(message)
  })
})

describe('a week', () => {
  it('is open from the first minute to just before the last', () => {
    expect(['08:29', '08:30', '16:59', '17:00'].map((t) => isOpen(office, at('2026-07-13T' + t)))).toEqual([
      false,
      true,
      true,
      false,
    ])
  })
  it('goes by the campus clock, wherever the viewer is', () => {
    expect(isOpen(office, new Date('2026-07-13T15:29:59Z'))).toBe(false)
    expect(isOpen(office, new Date('2026-07-13T15:30:00Z'))).toBe(true)
    expect(isOpen(office, new Date('2026-07-14T01:00:00+09:00'))).toBe(true)
  })
  it('finds the next change across a break and a weekend', () => {
    const split = parseHours({
      week: {
        mon: [
          ['13:00', '16:30'],
          ['08:30', '12:00'],
        ],
      },
    })
    expect(next(split, '2026-07-13T09:00')).toBe('2026-07-13T12:00')
    expect(next(split, '2026-07-13T12:00')).toBe('2026-07-13T13:00')
    expect(next(split, '2026-07-13T16:30')).toBe('2026-07-20T08:30')
    expect(next(office, '2026-07-17T17:00')).toBe('2026-07-20T08:30')
  })
  it('runs past midnight', () => {
    const late = parseHours({ week: { fri: [['18:00', '02:00']], sat: [['12:00', '24:00']] } })
    expect(isOpen(late, at('2026-07-18T01:59'))).toBe(true)
    expect(isOpen(late, at('2026-07-18T02:00'))).toBe(false)
    expect(isOpen(late, at('2026-07-17T01:00'))).toBe(false)
    expect(next(late, '2026-07-17T23:00')).toBe('2026-07-18T02:00')
    expect(next(late, '2026-07-18T13:00')).toBe('2026-07-19T00:00')
    // Sunday's last hours run into Monday.
    const sunday = parseHours({ week: { sun: [['22:00', '01:00']] } })
    expect(isOpen(sunday, at('2026-07-20T00:30'))).toBe(true)
  })
  it('joins days that meet at midnight', () => {
    const all = Object.fromEntries(
      ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['00:00', '24:00']]]),
    )
    const always = parseHours({ week: all })
    expect(isOpen(always, at('2026-07-14T00:00'))).toBe(true)
    expect(nextChange(always, at('2026-07-14T10:00'))).toBeUndefined()
    const saturday = parseHours({ week: { ...all, sat: [] } })
    expect(next(saturday, '2026-07-12T10:00')).toBe('2026-07-18T00:00')
    const closed = parseHours({ week: { ...all }, dates: [{ from: '2027-05-01', spans: [] }] })
    expect(next(closed, '2026-07-12T10:00')).toBe('2027-05-01T00:00')
  })
  it('never opens without any times', () => {
    const never = parseHours({ week: {} })
    expect(isOpen(never, at('2026-07-13T10:00'))).toBe(false)
    expect(nextChange(never, at('2026-07-13T10:00'))).toBeUndefined()
  })
})

describe('dated hours', () => {
  const term = parseHours({
    week: office.week,
    dates: [
      { from: '2026-09-08', to: '2026-12-04', spans: [['07:00', '22:00']], note: 'Fall term' },
      { from: '2026-10-12', spans: [], note: 'Thanksgiving' },
      { from: '2026-12-24', to: '2027-01-03', spans: [] },
    ],
  })
  it('take the place of the week, the shorter one first', () => {
    expect(isOpen(term, at('2026-09-07T20:00'))).toBe(false)
    expect(isOpen(term, at('2026-10-11T20:00'))).toBe(true)
    expect(isOpen(term, at('2026-10-12T12:00'))).toBe(false)
    expect(isOpen(term, at('2026-12-04T21:59'))).toBe(true)
    expect(isOpen(term, at('2026-12-07T18:00'))).toBe(false)
  })
  it('are skipped to find when it next opens', () => {
    expect(next(term, '2026-12-23T18:00')).toBe('2027-01-04T08:30')
  })
  it('do not cut short an opening from the day before', () => {
    const late = parseHours({ week: { thu: [['20:00', '02:00']] }, dates: [{ from: '2026-12-25', spans: [] }] })
    expect(isOpen(late, at('2026-12-25T01:00'))).toBe(true)
  })
})

describe('clock changes', () => {
  // The clocks went forward on 9 March 2025 and back on 2 November 2025.
  it('keeps the posted time on both sides', () => {
    expect(nextChange(office, new Date('2025-03-08T20:00:00Z'))!.toISOString()).toBe('2025-03-10T15:30:00.000Z')
    expect(nextChange(office, new Date('2025-03-07T10:00:00Z'))!.toISOString()).toBe('2025-03-07T16:30:00.000Z')
    expect(nextChange(office, new Date('2025-11-01T20:00:00Z'))!.toISOString()).toBe('2025-11-03T16:30:00.000Z')
  })
  it('opens at the change where its time is skipped', () => {
    const early = parseHours({ week: { sun: [['02:30', '05:00']] } })
    expect(nextChange(early, new Date('2025-03-09T08:00:00Z'))!.toISOString()).toBe('2025-03-09T10:00:00.000Z')
    const gone = parseHours({ week: { sun: [['02:00', '02:45']] } })
    expect(isOpen(gone, new Date('2025-03-09T10:00:00Z'))).toBe(false)
  })
  it('takes the first of a time shown twice', () => {
    const late = parseHours({ week: { sat: [['22:00', '01:30']] } })
    expect(nextChange(late, new Date('2025-11-02T06:00:00Z'))!.toISOString()).toBe('2025-11-02T08:30:00.000Z')
  })
  it('counts 23 and 25 hours in those days', () => {
    const sunday = parseHours({ week: { sun: [['00:00', '24:00']] } })
    const hours = (from: string) => {
      const open = nextChange(sunday, new Date(from))!
      return (nextChange(sunday, open)!.getTime() - open.getTime()) / 3_600_000
    }
    expect([hours('2025-03-08T12:00:00Z'), hours('2025-11-01T12:00:00Z'), hours('2025-07-05T12:00:00Z')]).toEqual([
      23, 25, 24,
    ])
  })
})

describe('campus times', () => {
  it('reads and writes the campus clock', () => {
    expect(readCampusTime('2025-07-01T09:15')!.toISOString()).toBe('2025-07-01T16:15:00.000Z')
    expect(readCampusTime('2025-01-15T09:15')!.toISOString()).toBe('2025-01-15T17:15:00.000Z')
    expect(writeCampusTime(new Date('2025-01-16T07:59:59Z'))).toBe('2025-01-15T23:59')
    for (const bad of [
      '',
      '2025-07-01',
      '2025-13-01T09:00',
      '2025-02-29T09:00',
      '2025-07-01T24:00',
      '2025-07-01T09:15Z',
    ])
      expect(readCampusTime(bad)).toBeUndefined()
  })
})

describe('the words', () => {
  it.each([
    ['2026-07-13T10:00', 'Open until 17:00'],
    ['2026-07-13T07:00', 'Opens at 8:30'],
    ['2026-07-13T18:00', 'Opens Tuesday at 8:30'],
    ['2026-07-18T10:00', 'Opens Monday at 8:30'],
  ])('at %s', (text, words) => {
    expect(hoursText(office, at(text))).toBe(words)
  })
  it('names a day further off, midnight and what never changes', () => {
    const late = parseHours({
      week: { fri: [['18:00', '02:00']], sat: [['12:00', '24:00']] },
      dates: [{ from: '2026-07-24', to: '2026-07-31', spans: [] }],
    })
    expect(hoursText(late, at('2026-07-17T20:00'))).toBe('Open until 2:00')
    expect(hoursText(late, at('2026-07-18T13:00'))).toBe('Open until midnight')
    expect(hoursText(late, at('2026-07-19T13:00'))).toBe('Opens 1 August at 12:00')
    const always = parseHours({
      week: Object.fromEntries('mon tue wed thu fri sat sun'.split(' ').map((d) => [d, [['00:00', '24:00']]])),
    })
    expect(hoursText(always, at('2026-07-19T13:00'))).toBe('Open')
    expect(hoursText(parseHours({ week: {} }), at('2026-07-19T13:00'))).toBe('Closed')
    const weekend = parseHours({ week: { ...always.week, sat: [] } })
    expect(hoursText(weekend, at('2026-07-12T10:00'))).toBe('Open until Saturday at midnight')
    expect(['2027-01-05', '2027-01-05T08:30', '2027-01-05T00:00'].map(dayText)).toEqual([
      '5 January',
      '5 January at 8:30',
      '5 January at midnight',
    ])
  })
})

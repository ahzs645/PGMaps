import { describe, expect, it } from 'vitest'
import { comingDates, dateText, datesText, readableHours, spansText, todayHours, weekRows } from './hoursText'
import type { Hours } from './openHours'

const week: Hours['week'] = {
  mon: [['08:30', '16:30']],
  tue: [['08:30', '16:30']],
  wed: [
    ['08:30', '12:00'],
    ['13:00', '16:30'],
  ],
  fri: [['20:00', '02:00']],
}
const hours: Hours = {
  week,
  dates: [
    { from: '2027-02-15', to: '2027-02-19', spans: [], note: 'Reading week' },
    { from: '2027-02-17', spans: [['10:00', '14:00']], note: 'Open house' },
  ],
}

describe('opening hours in words', () => {
  it('writes the times of a day', () => {
    expect(spansText(week.mon)).toBe('8:30–16:30')
    expect(spansText(week.wed)).toBe('8:30–12:00, 13:00–16:30')
    expect(spansText(week.fri)).toBe('20:00–2:00')
    expect(spansText([['18:00', '24:00']])).toBe('18:00–midnight')
    expect(spansText([['00:00', '24:00']])).toBe('Open all day')
    expect(spansText([])).toBe('Closed')
    expect(spansText()).toBe('Closed')
  })

  it('puts days with the same hours in one row', () => {
    expect(weekRows(hours).map(({ first, last, spans }) => [first, last, spans.length])).toEqual([
      ['mon', 'tue', 1],
      ['wed', 'wed', 2],
      ['thu', 'thu', 0],
      ['fri', 'fri', 1],
      ['sat', 'sun', 0],
    ])
  })

  it('takes the day at the campus, not the day of the device or in UTC', () => {
    // Wednesday 14 July, 23:30 in Prince George, is Thursday in UTC.
    expect(todayHours(hours, new Date('2027-07-15T06:30:00Z')).spans).toEqual(week.wed)
    expect(todayHours(hours, new Date('2027-07-15T07:00:00Z')).spans).toEqual([])
  })

  it('keeps the day right when the clocks change', () => {
    const sunday: Hours = { week: { sun: [['10:00', '12:00']] } }
    // The first and last minute of a day with an hour more, and of one with an hour less.
    for (const [first, last] of [
      ['2025-11-02T07:00:00Z', '2025-11-03T07:59:00Z'],
      ['2026-03-08T08:00:00Z', '2026-03-09T06:59:00Z'],
    ]) {
      const around = [Date.parse(first) - 60_000, Date.parse(first), Date.parse(last), Date.parse(last) + 60_000]
      expect(
        around.map((at) => todayHours(sunday, new Date(at)).spans.length),
        first,
      ).toEqual([0, 1, 1, 0])
    }
  })

  it('gives a date its own hours and note, and the shorter of two', () => {
    const on = (day: string) => todayHours(hours, new Date(day + 'T20:00:00Z'))
    expect(on('2027-02-15')).toMatchObject({ spans: [], note: 'Reading week' })
    expect(on('2027-02-17')).toMatchObject({ spans: [['10:00', '14:00']], note: 'Open house' })
    expect(on('2027-02-22')).toEqual({ spans: week.mon })
  })

  it('lists the dates that are not over', () => {
    const left = (day: string) => comingDates(hours, new Date(day + 'T20:00:00Z')).map(({ from }) => from)
    expect(left('2027-01-01')).toEqual(['2027-02-15', '2027-02-17'])
    expect(left('2027-02-19')).toEqual(['2027-02-15'])
    expect(left('2027-02-20')).toEqual([])
    expect(datesText(hours.dates![0])).toBe('15 February 2027 to 19 February 2027')
    expect(datesText(hours.dates![1])).toBe('17 February 2027')
    expect(dateText('2027-01-04')).toBe('4 January 2027')
  })

  it('shows nothing while a time is half typed', () => {
    expect(readableHours(undefined)).toBeUndefined()
    expect(readableHours({ week: { mon: [['08:30', '']] } })).toBeUndefined()
    expect(readableHours(hours)?.week.mon).toEqual(week.mon)
  })
})

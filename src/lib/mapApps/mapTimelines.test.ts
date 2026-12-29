import { describe, expect, it } from 'vitest'
import { violationWindow } from './foodView'
import { LINK_CONTROLS, phoneLink, readPhoneLink } from './links'
import {
  countTimeline,
  dayOf,
  inSpan,
  MAP_TIMELINES,
  readTimelineLink,
  resolveTimelineDay,
  timelineBuckets,
  timelineLabel,
  timelineRange,
  timelineSpan,
  timelineView,
  TO_DATE,
  writeTimelineLink,
  yearInSpan,
  type TimelineMapId,
} from './mapTimelines'

const ids = Object.keys(MAP_TIMELINES) as TimelineMapId[]

describe('one window rule', () => {
  it('ends every window at the chosen date', () => {
    expect(timelineSpan('month', '2024-03-18', 3)).toEqual({ from: '2024-01-01', to: '2024-03-31' })
    expect(timelineSpan('month', '2024-02-01', 12)).toEqual({ from: '2023-03-01', to: '2024-02-29' })
    expect(timelineSpan('year', '2023-06-01', 5)).toEqual({ from: '2019-01-01', to: '2023-12-31' })
    // 6 August 2023 is a Sunday.
    expect(timelineSpan('week', '2023-08-09', 2)).toEqual({ from: '2023-07-30', to: '2023-08-12' })
    for (const step of ['week', 'month', 'year'] as const)
      expect(timelineSpan(step, '2024-03-18', TO_DATE).from).toBe('')
  })
  it('gives Food the window its counts already used', () => {
    for (const { value } of MAP_TIMELINES.food.windows) {
      const { start, end } = violationWindow(new Date(2024, 2, 1), value === TO_DATE ? 0 : value)
      expect(timelineSpan('month', '2024-03-01', value)).toEqual({ from: start ? dayOf(start) : '', to: dayOf(end) })
    }
  })
  it('keeps both ends, and leaves out a record without a day', () => {
    const span = timelineSpan('month', '2024-03-01', 3)
    for (const day of ['2024-01-01', '2024-03-31']) expect(inSpan(day, span)).toBe(true)
    for (const day of ['2023-12-31', '2024-04-01', '', undefined]) expect(inSpan(day, span)).toBe(false)
    const years = timelineSpan('year', '2022-01-01', 2)
    expect([2020, 2021, 2022, 2023].filter((year) => yearInSpan(year, years))).toEqual([2021, 2022])
    expect(yearInSpan(2009, timelineSpan('year', '2022-01-01', TO_DATE))).toBe(true)
  })
  it('highlights the bars whose records the map keeps', () => {
    const days = ['2023-11-02', '2023-12-31', '2024-01-01', '2024-02-29', '2024-03-05', '2024-04-30']
    const range = timelineRange(days)!
    const counts = countTimeline('month', days, (day) => day)
    const buckets = timelineBuckets('month', range)
    for (const window of [1, 3, 6, TO_DATE])
      for (const date of ['2023-11', '2024-01', '2024-03', '2024-04']) {
        const view = timelineView('month', buckets, range, { date, window })
        const bars = buckets.slice(view.range.start, view.range.end + 1)
        expect(bars.reduce((sum, { key }) => sum + (counts.get(key) ?? 0), 0)).toBe(
          days.filter((day) => inSpan(day, view.span)).length,
        )
      }
    const view = timelineView('month', buckets, range, { date: '2024-03', window: 3 })
    expect(timelineLabel(view, 3)).toBe('Jan 2024 – Mar 2024')
    expect(timelineLabel(view, 3, true)).toBe('Jan–Mar 2024')
  })
})

describe('one link format', () => {
  it('opens every map on the same date and window in both apps', () => {
    for (const id of ids) {
      expect(LINK_CONTROLS[id], id).toEqual(expect.arrayContaining(['date', 'window']))
      const { step, windows, opening } = MAP_TIMELINES[id]
      const date = { week: '2023-08-06', month: '2023-08', year: '2023' }[step]
      for (const window of windows.length ? windows.map(({ value }) => value) : [opening]) {
        const params = new URLSearchParams()
        writeTimelineLink(id, params, { date, window })
        const carried = new URLSearchParams(readPhoneLink(phoneLink({ id, selection: params.toString() }))?.selection)
        expect(readTimelineLink(id, carried)).toEqual({ date, window })
      }
      expect(windows.length === 0 || windows.some(({ value }) => value === opening), id).toBe(true)
    }
  })
  it('leaves the opening window out, and clears itself', () => {
    const params = new URLSearchParams('tab=icbc')
    writeTimelineLink('icbc', params, { date: '2021', window: 1 })
    expect(params.toString()).toBe('tab=icbc&date=2021')
    writeTimelineLink('icbc', params, { date: '2021', window: TO_DATE })
    expect(params.toString()).toBe('tab=icbc&date=2021&window=all')
    writeTimelineLink('icbc', params)
    expect(params.toString()).toBe('tab=icbc')
  })
  it('still opens links made before the names were shared', () => {
    const read = (id: TimelineMapId, query: string) => readTimelineLink(id, new URLSearchParams(query))
    expect(read('food', 'date=2024-03&months=3')).toEqual({ date: '2024-03', window: 3 })
    expect(read('food', 'months=0').window).toBe(TO_DATE)
    expect(read('food', 'violationTimeline=cumulative').window).toBe(TO_DATE)
    expect(read('assessment', 'assessmentYear=2019').date).toBe('2019')
    const params = new URLSearchParams('months=3&violationTimeline=cumulative')
    writeTimelineLink('food', params, { date: '2024-03', window: 6 })
    expect(params.toString()).toBe('date=2024-03&window=6')
  })
  it('falls back on a date or a window the map does not have', () => {
    for (const query of ['date=soon', 'date=2024-13', 'date=2024-02-31', 'window=4', 'window=-1', 'window=1e1'])
      expect(readTimelineLink('crime', new URLSearchParams(query))).toEqual({ date: '', window: 1 })
  })
  it('keeps a date inside the record, and opens on the latest without one', () => {
    const range = { from: '2020-12-30', to: '2026-04-02' }
    expect(resolveTimelineDay('month', '2024-03-18', range)).toBe('2024-03-01')
    expect(resolveTimelineDay('month', '2024', range)).toBe('2024-12-01')
    expect(resolveTimelineDay('month', '2019-01', range)).toBe('2020-12-01')
    expect(resolveTimelineDay('month', '2026-11', range)).toBe('2026-04-01')
    expect(resolveTimelineDay('month', '', range)).toBe('2026-04-01')
    expect(resolveTimelineDay('year', '2022-05', range)).toBe('2022-01-01')
  })
})

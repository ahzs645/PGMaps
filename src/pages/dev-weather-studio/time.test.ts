import { describe, expect, it } from 'vitest'
import {
  closest,
  dateLabel,
  timeLabel,
  forecastIndex,
  HOUR,
  matchedForecast,
  progressIndex,
  resolveTime,
  tickIndexes,
} from './time'

describe('Weather Studio timeline', () => {
  const start = Date.UTC(2024, 10, 19, 0)
  const times = [0, 3, 6, 12].map((h) => start + h * HOUR)

  it('describes a daily composite by its UTC date without inventing a pass time', () => {
    expect(timeLabel(start, 'local', true)).toBe('19 Nov 2024 UTC')
    expect(timeLabel(start, 'utc')).toContain('00:00')
  })
  it('distinguishes an unmatched hour and a tie from a missing collection', () => {
    const model = { times, stepHours: 3 }
    expect(closest([], start)).toBe(-1)
    expect(closest(times, start - HOUR)).toBe(0)
    expect(closest(times, start + 20 * HOUR)).toBe(3)
    expect(forecastIndex(model, start + 4.5 * HOUR)).toBe(1)
    expect(forecastIndex(model, start + 4.5 * HOUR + 1)).toBe(2)
    expect(forecastIndex(model, start + 9 * HOUR)).toBe(-1)
    expect(forecastIndex(model, start + 13.5 * HOUR + 1)).toBe(-1)
    expect(forecastIndex(model, start - 1.5 * HOUR - 1)).toBe(-1)
  })

  it('keeps the same valid time when a provider removes the oldest frame', () => {
    expect(resolveTime({ times, initial: 2 })).toMatchObject({ time: times[2], index: 2 })
    expect(resolveTime({ times: times.slice(1), initial: 0 }, times[2])).toMatchObject({ time: times[2], index: 1 })
    expect(resolveTime({ times, current: times[3] }).index).toBe(3)
    expect(resolveTime({ times: [], initial: 9 }, times[1])).toMatchObject({ index: -1, time: null })
  })

  it('keeps archived wind out of Latest and advances a live run only within its horizon', () => {
    const model = { times, currentIndex: 2, stepHours: 3 }
    const now = times[3]
    expect(matchedForecast(model, 'latest', -1, null, true, now)).toBe(-1)
    expect(matchedForecast(model, 'latest', -1, null, false, times[2])).toBe(2)
    expect(matchedForecast(model, 'latest', -1, null, false, now)).toBe(3)
    expect(matchedForecast(model, 'latest', -1, null, false, now + 2 * HOUR)).toBe(-1)
    expect(matchedForecast(model, 'cams', -1, null, true, now)).toBe(-1)
    expect(matchedForecast(model, 'cams', -1, null, false, now)).toBe(3)
    expect(matchedForecast(model, 'forecast', 1, times[1], true, now)).toBe(1)
    expect(matchedForecast(model, 'goes', 0, times[2] + HOUR, false, now)).toBe(2)
    expect(matchedForecast(model, 'goes', 1, times[2] + 2 * HOUR, false, now)).toBe(-1)
    expect(matchedForecast(null, 'forecast', 1, times[1], false, now)).toBe(-1)
  })

  it('can hold or loop at either end including one-frame reports', () => {
    expect(progressIndex(3, 1, 4, true)).toBe(0)
    expect(progressIndex(3, 1, 4, false)).toBe(3)
    expect(progressIndex(0, -1, 4, true)).toBe(3)
    expect(progressIndex(0, -1, 4, false)).toBe(0)
    expect(progressIndex(0, 1, 1, true)).toBe(0)
    expect(progressIndex(-1, 1, 0, false)).toBe(0)
  })

  it('labels midnight in UTC without shifting the date', () => {
    expect(dateLabel(start, 'utc', 'hour')).toBe('00:00')
    expect(dateLabel(start, 'utc', 'date')).toBe('19 Nov 2024')
    expect(dateLabel(start, 'utc', 'day')).toBe('19 Nov')
    expect(dateLabel(start, 'utc')).toContain('UTC')
  })

  it('keeps endpoints and reserves room for the full date on short radar sequences', () => {
    expect(tickIndexes(0, 5)).toEqual([])
    expect(tickIndexes(1, 5)).toEqual([0])
    expect(tickIndexes(9, 7, true)).toEqual([0, 3, 4, 5, 8])
    for (const length of [2, 3, 9, 24, 72, 480]) {
      for (const capacity of [2, 3, 4, 7, 18]) {
        const labels = tickIndexes(length, capacity, true)
        expect(labels[0]).toBe(0)
        expect(labels[labels.length - 1]).toBe(length - 1)
        expect(labels.every((v, i) => i === 0 || v > labels[i - 1])).toBe(true)
        expect(labels.length).toBeLessThanOrEqual(capacity)
      }
    }
  })
})

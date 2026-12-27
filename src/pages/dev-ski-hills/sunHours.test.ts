import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { skiDestinations } from './skiDestinations'
import { itemProfile, hillItems, skiHillPlace, steepestPart, type SkiHill } from './skiHill'
import { hillClock, horizonAt, sunHours, sunInShort, type HillHorizon } from './sunHours'

const PLACE = { lng: -118.16, lat: 50.96 }
/** Before British Columbia stopped putting its clocks back, so an older time zone table reads it the same. */
const WINTER_DAY = new Date('2025-12-21T19:00:00Z')
/** A place whose ground rises to an angle, in degrees, in some of the directions. */
const place = (angle: (bearing: number) => number) =>
  Array.from({ length: 72 }, (_, i) =>
    Math.round(angle(i * 5) * 3)
      .toString(16)
      .padStart(2, '0'),
  ).join('')
const horizon = (...places: string[]): HillHorizon => ({ directions: 72, stepsPerDegree: 3, lines: { run: places } })
const read = (file: string) => JSON.parse(readFileSync(`src/pages/dev-ski-hills/data/${file}`, 'utf8'))

describe('horizonAt', () => {
  it('reads between two directions, and round past north', () => {
    const ground = horizon(place((bearing) => (bearing === 0 ? 30 : bearing === 90 ? 20 : 0)))
    expect(horizonAt(ground.lines.run[0], 90, ground)).toBeCloseTo(20)
    expect(horizonAt(ground.lines.run[0], 92.5, ground)).toBeCloseTo(10)
    expect(horizonAt(ground.lines.run[0], 357.5, ground)).toBeCloseTo(15)
    expect(horizonAt(ground.lines.run[0], -2.5, ground)).toBeCloseTo(15)
  })
})

describe('sunHours', () => {
  it('has the whole of a short winter day on open ground', () => {
    const sun = sunHours(horizon(place(() => 0)), 'run', PLACE, WINTER_DAY)!
    expect(sun.cells).toHaveLength(18)
    expect(sun.most).toBe(1)
    // Revelstoke on the solstice: up at about 7:50, down at about 15:45.
    expect(sunInShort(sun)).toMatch(/^In the sun until 15:4\d$/)
    expect(sun.cells.at(-1)).toBe(0)
  })
  it('is shaded all day under a wall to the south, and until noon under one to the south-east', () => {
    const wall = (from: number, to: number) => place((bearing) => (bearing > from && bearing < to ? 60 : 0))
    expect(sunInShort(sunHours(horizon(wall(90, 270)), 'run', PLACE, WINTER_DAY)!)).toBe('In the shade all day')
    const morning = sunHours(horizon(wall(60, 180)), 'run', PLACE, WINTER_DAY)!
    expect(morning.cells[2]).toBe(0)
    expect(morning.cells[12]).toBe(1)
    expect(morning.spells).toHaveLength(1)
  })
  it('counts the share of the line that is lit', () => {
    const half = sunHours(
      horizon(
        place(() => 0),
        place(() => 80),
      ),
      'run',
      PLACE,
      WINTER_DAY,
    )!
    expect(half.most).toBe(0.5)
  })
  it('knows nothing of a line that is not in the file', () => {
    expect(sunHours(horizon(place(() => 0)), 'other', PLACE, WINTER_DAY)).toBeNull()
  })
  it('reads the clock of the hill, not of the browser', () => {
    expect(hillClock(new Date('2025-12-21T20:30:00Z'), PLACE)).toBe(12 * 60 + 30)
  })
})

describe('the words', () => {
  const said = (...spells: Array<[number, number]>) => sunInShort({ cells: [], most: 1, spells })
  it('leaves out an end that is only the end of the bar', () => {
    expect(said([480, 1020])).toBe('In the sun all day')
    expect(said([600, 1020])).toBe('In the sun from 10:00')
    expect(said([600, 725])).toBe('In the sun 10:00 to 12:05')
    expect(said([480, 600], [700, 800])).toBe('In the sun 8:00 to 10:00 and 11:40 to 13:20')
    expect(said([480, 500], [520, 540], [560, 600])).toBe('On and off from 8:00 to 10:00')
    expect(said()).toBe('Mostly in the shade')
  })
})

describe.each(Object.keys(skiDestinations))('%s', (id) => {
  const hill: SkiHill = read(`${id}.json`)
  const ground: HillHorizon = read(`${id}-horizon.json`)
  const items = hillItems(hill, id).filter((item) => item.type === 'run' || item.type === 'lift')
  it('has a horizon for every run and lift, and for nothing else', () => {
    expect(Object.keys(ground.lines).sort()).toEqual(items.map((item) => item.id).sort())
    for (const places of Object.values(ground.lines))
      for (const one of places) expect(one).toMatch(new RegExp(`^[0-9a-f]{${ground.directions * 2}}$`))
    expect(sunHours(ground, items[0].id, skiHillPlace(hill), WINTER_DAY)).not.toBeNull()
  })
  it('finds the steepest 100 m where the card says it is that steep', () => {
    for (const item of items) {
      if (item.type !== 'run') continue
      const { line } = itemProfile(item)!
      const part = steepestPart(line)
      if (item.run.steepestGrade == null) continue
      expect(part, item.title).not.toBeNull()
      expect(Math.abs(part!.grade - item.run.steepestGrade), item.title).toBeLessThanOrEqual(1.5)
    }
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { inside } from './exposure'
import type { Point } from './model'
import {
  busiest,
  byKilometre,
  countBetween,
  groundWithin,
  impactRadius,
  peopleWords,
  type People,
  type PeopleLine,
} from './people'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const people: People = read('./data/people.json')
const north = people.lines['westcoast-north']

describe('how far a break could reach', () => {
  it('follows the US rule for natural gas', () => {
    // 1,000 psi in a 30-inch pipe: 0.69 × √(1000 × 900) = 654.6 ft.
    expect(impactRadius(6894.757, 762)).toBeCloseTo(654.6 * 0.3048, 0)
    for (const line of Object.values(people.lines))
      expect(impactRadius(line.maxKpa, line.diameterMm)).toBeCloseTo(line.radiusM, 0)
  })

  it('is worked out for the gas lines alone', () => {
    expect(Object.keys(people.lines).sort()).toEqual(['westcoast', 'westcoast-north'])
  })

  it('shades the ground within that distance and no more', () => {
    const route: Point[] = [
      [-122.6, 54],
      [-122.6, 54.02],
      [-122.57, 54.02],
    ]
    for (const [from, to] of [
      [1000, 1000],
      [500, 3000],
    ]) {
      const ground = groundWithin(route, from, to, 230)
      expect(ground).toHaveLength(1)
      for (const point of ground[0][0] as Point[]) expect(nearestOnLine(point, route).distance).toBeLessThan(232)
    }
    const [[ring]] = groundWithin(route, 500, 3000, 230)
    expect(inside([-122.6, 54.02], ring as Point[])).toBe(true)
    expect(inside([-122.6, 54.0], ring as Point[])).toBe(false)
  })
})

describe('who is inside', () => {
  const line: PeopleLine = {
    ...north,
    lengthM: 400,
    // Three buildings: one seen from the start, one from 200 m on, one only at the end.
    rows: [
      [1, 1, 2, 2, 5, 5],
      [1, 0, 2, 0, 5, 1],
      [2, 1, 4, 2, 5, 1],
      [1, 0, 2, 0, 5, 1],
      [2, 1, 4, 2, 5, 1],
    ],
    crowds: [['school', 0, 1]],
  }

  it('counts a building once along a stretch', () => {
    expect(countBetween(line, 400, 0, 400).buildings).toBe(3)
    expect(countBetween(line, 400, 200, 400).buildings).toBe(3)
    expect(countBetween(line, 400, 300).buildings).toBe(1)
    expect(countBetween(line, 400, 0, 400).people).toEqual([6, 9])
    expect(countBetween(line, 400, 400, 0)).toEqual(countBetween(line, 400, 0, 400))
  })

  it('names a crowded place only where it is in reach', () => {
    expect(countBetween(line, 400, 0).crowds).toEqual(['school'])
    expect(countBetween(line, 400, 300).crowds).toEqual([])
  })

  it('holds the same number of people whichever way they are said', () => {
    expect(peopleWords([0, 0])).toBe('None')
    expect(peopleWords([0, 0.6])).toBe('0 to 1')
    expect(peopleWords([24, 109])).toBe('20 to 110')
    expect(peopleWords([41, 43])).toBe('About 40')
  })

  it('finds the kilometre with the most, and nothing on an empty line', () => {
    const kilometres = byKilometre(north, north.lengthM)
    expect(kilometres.at(-1)!.to).toBe(north.lengthM)
    const most = busiest(kilometres)!
    expect(Math.max(...kilometres.map((item) => item.buildings))).toBe(most.buildings)
    expect(busiest(byKilometre({ ...line, rows: [[0, 0, 0, 0, 0, 0]] }, 400))).toBeNull()
  })

  it('agrees with the report that nobody lived within 1 km of the break', () => {
    const { rings, id } = people.rupture
    const shelley = read('./data/shelley.json')
    const broke = shelley.incidents.find((item: { id: string }) => item.id === id)
    const route = shelley.lines.find((item: { id: string }) => item.id === 'westcoast-north').path
    const here = countBetween(north, north.lengthM, nearestOnLine(broke.point, route).along)
    expect(here.buildings).toBe(0)
    expect(rings[0][1]).toBe(0)
    expect(rings.find(([metres]) => metres === 1000)![1]).toBe(0)
  })

  it('gives away no place: only counts by distance along a line', () => {
    const text = JSON.stringify(people)
    expect(text.length).toBeLessThan(60_000)
    expect(text).not.toMatch(/-12[0-3]\.\d{3}/)
  })
})

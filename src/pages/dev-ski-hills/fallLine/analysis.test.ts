import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadPackage } from '../../../../vendor/hart-ski-hill/src/hill/package.fixture'
import { skiDestinations } from '../skiDestinations'
import { hillItems, type SkiHill } from '../skiHill'
import {
  analyseRuns,
  fallAt,
  onGround,
  percentages,
  prepareRuns,
  pullShares,
  shapeOf,
  surfaceFor,
  type Ground,
  type Point,
  type RunItem,
} from './analysis'
import { dropBalls } from './flow'
import { makeRibbon, tiltColour } from './ribbon'

const item: RunItem = {
  id: 'fork',
  type: 'run',
  title: 'Fork',
  points: [],
  subtitle: '',
  run: {
    id: 'fork',
    name: 'Fork',
    slow: false,
    park: false,
    gladed: false,
    groomed: null,
    lengthM: 140,
    dropM: 30,
    topM: 100,
    bottomM: 70,
    averageGrade: 20,
    steepestGrade: null,
    profile: null,
    parts: [
      { way: 1, rating: 'intermediate', line: [] },
      { way: 2, rating: 'easy', line: [] },
    ],
  },
}
const north = [
  { x: 100, z: 160 },
  { x: 100, z: 60 },
]
const east = [
  { x: 150, z: 30 },
  { x: 190, z: 30 },
]
const grid = (elevationAt: Ground['elevationAt']): Ground => ({
  localWidth: 200,
  localHeight: 200,
  pixelSize: 2,
  elevationAt,
})
const plane = grid((x, z) => 100 - 0.25 * x + 0.2 * z)
function survey(terrain = plane, local: Point[] = north, depthM = 0) {
  const surface = surfaceFor(terrain, terrain.pixelSize, depthM)
  const runs = prepareRuns(
    {
      terrain,
      trees: [],
      runs: [
        { osmWayId: 2, local: east },
        { osmWayId: 1, local, widthM: 16 },
      ],
    },
    [item],
  )
  return { surface, run: analyseRuns(surface, runs)[0] }
}

describe('fall lines in local metres', () => {
  it('points to skier’s right going north and left going east, even when a way was drawn uphill', () => {
    const { run } = survey(plane, [north[1], north[1], north[0]])
    const [a, b] = run.parts
    expect(a.samples[0]).toMatchObject({ x: 100, z: 160, left: 8, right: 8, leftSource: 'mapped' })
    expect(a.samples[0].pull).toBeCloseTo(14.036, 3)
    expect(a.samples[0].pitch).toBeCloseTo(11.31, 2)
    expect(pullShares(a)).toEqual({ left: 0, mild: 0, right: 100 })
    expect(pullShares(b)).toEqual({ left: 100, mild: 0, right: 0 })
    expect(b.samples[0].pull).toBeCloseTo(-11.31, 2)
    expect(b.samples[0].pitch).toBeCloseTo(14.036, 3)
    expect(run.length).toBe(140)
    expect(run.estimated).toBeCloseTo(40 / 140)
    expect(percentages(run)).toEqual({ straight: 0, sideways: 100, trough: 0, ridge: 0 })
    expect(north[0].z).toBe(160)
  })

  it('weights sections by distance with half-weight ends and never joins a gap', () => {
    const { run } = survey(grid((x, z) => 100 + z * 0.25 - Math.max(0, x - 130) * 0.2))
    expect(run.parts).toHaveLength(2)
    expect(run.shares.straight).toBeCloseTo(100 / 140)
    expect(run.dominant).toBe('straight')
    expect(percentages(run).sideways).toBe(29)
    expect(run.parts[0].samples).toHaveLength(21)
  })

  it('looks at both sides on ridges and in troughs, and keeps the chosen thresholds inclusive', () => {
    for (const sign of [1, -1]) {
      const { run } = survey(grid((x, z) => 0.3 * z + sign * 0.02 * (x - 100) ** 2))
      expect(run.parts.find((part) => part.way === 1)?.samples[5].shape).toBe(sign === 1 ? 'trough' : 'ridge')
    }
    expect(shapeOf(20, 4, 0, 0)).toBe('sideways')
    expect(shapeOf(-20, -3.99, 0, 0)).toBe('straight')
    expect(shapeOf(19, 8, 0, 0)).toBe('straight')
    expect(shapeOf(30, 4, -5, 5)).toBe('ridge')
  })

  it('uses supporting trees, discounts an isolated trunk and ignores trees in glades', () => {
    const trees = [88, 89, 115].map((x) => ({ x, z: 110, heightM: 12, crownM: 1 }))
    const hill = { terrain: plane, runs: [{ osmWayId: 1, local: north }], trees }
    const [wooded, glade] = prepareRuns(hill, [item, { ...item, run: { ...item.run, gladed: true } }])
    expect(wooded.parts[0].samples[10]).toMatchObject({
      left: (10 * 10.5 + 6 * 7) / 16,
      right: 7,
      leftSource: 'trees',
      rightSource: 'estimated',
    })
    expect(glade.parts[0].samples[10]).toMatchObject({ left: 7, right: 7, leftSource: 'estimated' })
  })

  it('keeps the centre in the middle of the strip when one side meets the edge of the grid', () => {
    const local = north.map((p) => ({ ...p, x: 3 }))
    const { surface, run } = survey(plane, local)
    const [row] = makeRibbon(run.parts[0], surface)
    expect(row.left.x).toBe(0)
    expect(row.right.x).toBe(11)
    expect(row.cuts.map((p) => p.across).filter((_, i) => i % 5 === 0)).toEqual([-3, 0, 8])
    expect(row.cuts[5].colour).toBe(tiltColour(row.sample.pull))
    expect(tiltColour(-40)).toBe(tiltColour(-25))
    expect(tiltColour(40)).toBe(tiltColour(25))
    expect(tiltColour(25)).not.toBe(tiltColour(-25))
  })

  it('fills hollows, leaves a plane’s direction alone and respects the survey limits', () => {
    const { surface } = survey(plane, north, 1)
    expect(surface.elevation(100, 50)).toBeCloseTo(plane.elevationAt(100, 50) + 1)
    expect(fallAt(surface, 100, 50).x).toBeCloseTo(0.25)
    const dip = grid((x) => (x - 100) ** 2)
    expect(surfaceFor(dip, 2, 1).elevation(100, 100)).toBe(1.75)
    expect(surfaceFor(dip, 2, 0.27).elevation(100, 100)).toBeCloseTo(1.75 * 0.27)
    expect(fallAt(surfaceFor(plane, 30), 0, 200).z).toBeCloseTo(-0.2)
    expect(survey(plane, [north[0], { x: -1, z: 100 }]).run.parts.map((p) => p.way)).toEqual([2])
    expect(survey(plane, [north[0], north[0]]).run.parts).toHaveLength(1)
  })

  it('drops five balls across each row and follows gravity for at most 100 m', () => {
    const { surface, run } = survey()
    const balls = dropBalls(surface, run.parts[0])
    expect(balls.traces).toHaveLength(15)
    expect(balls.stayed).toBe(0)
    for (const { points, exit } of balls.traces) {
      expect(exit).toBe('right')
      expect(points.length).toBeGreaterThan(1)
      expect(
        points.every((p, i) => onGround(plane, p.x, p.z) && p.distance <= 100 && (!i || p.y < points[i - 1].y)),
      ).toBe(true)
    }
    for (const slope of [0.25, 0]) {
      const straight = survey(grid((_, z) => z * slope))
      const balls = dropBalls(straight.surface, straight.run.parts[0])
      expect(balls.stayed).toBe(balls.traces.length)
      if (!slope) expect(balls.traces[0].points).toHaveLength(1)
    }
  })

  it('uses the distance to the shared corner when a ball passes outside a bend', () => {
    // North, then east, with an 8 m half width. The ball in the middle heads for
    // a hollow northwest of the bend, beyond the endpoints of both segments.
    const bend = [
      { x: 100, z: 115 },
      { x: 100, z: 110 },
      { x: 105, z: 110 },
    ]
    const roll = (x: number, z: number) => {
      const { surface, run } = survey(
        grid((u, v) => (u - x) ** 2 + (v - z) ** 2),
        bend,
      )
      const part = run.parts.find((p) => p.way === 1)!
      return dropBalls(surface, part).traces[2].exit
    }
    expect(roll(95.2, 104.6)).toBeNull()
    expect(roll(94.2, 103.6)).toBe('left')
  })

  it('ends each trace at the last cross section even between integration steps', () => {
    const { surface, run } = survey(
      grid((_, z) => z / 4),
      [north[0], { x: 100, z: 151 }],
    )
    const balls = dropBalls(surface, run.parts[0])
    expect(balls.stayed).toBe(5)
    for (const { points } of balls.traces) {
      expect(points[points.length - 1]).toMatchObject({ z: 151, distance: 9 })
    }
  })
})

for (const entry of Object.values(skiDestinations)) {
  it(
    'measures every downhill section in ' + entry.name + ' on its own grid',
    () => {
      const hill = loadPackage(entry.ride.package)
      const data = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/' + entry.id + '.json', 'utf8')) as SkiHill
      const prepared = prepareRuns(hill, hillItems(data, entry.name))
      expect(prepared).toHaveLength(data.runs.length)
      for (const depthM of [0, 1]) {
        const surface = surfaceFor(hill.terrain, entry.ride.groundSpacingM, depthM)
        for (const run of analyseRuns(surface, prepared)) {
          expect(run.parts.map((part) => part.way).sort(), run.item.title).toEqual(
            run.item.run.parts.map((p) => p.way).sort(),
          )
          expect(Object.values(percentages(run)).reduce((sum, n) => sum + n, 0)).toBe(100)
          for (const part of run.parts) {
            expect(part.samples.length).toBeGreaterThan(1)
            expect(Object.values(pullShares(part)).reduce((n, share) => n + share, 0)).toBe(100)
            expect(part.length / (part.samples.length - 1)).toBeLessThanOrEqual(5)
            expect(
              part.samples.every(
                (s) => Number.isFinite(s.pull + s.pitch + s.offset + s.y) && s.left >= 0 && s.right >= 0,
              ),
            ).toBe(true)
            const balls = dropBalls(surface, part)
            expect(balls.traces.length).toBeGreaterThanOrEqual(5)
            expect(
              balls.traces.every((b) =>
                b.points.every(
                  (p, i) =>
                    onGround(hill.terrain, p.x, p.z) &&
                    p.distance <= 100 &&
                    (!i || (p.y < b.points[i - 1].y && p.distance > b.points[i - 1].distance)),
                ),
              ),
            ).toBe(true)
          }
        }
      }
    },
    60000,
  )
}

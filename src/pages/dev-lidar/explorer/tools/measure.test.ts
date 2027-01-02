import { expect, it } from 'vitest'
import type { Cloud, Coordinates } from '../cloud'
import { measureNotice, sceneMeasure, sceneStats } from './measure'

const cloud = {} as Cloud
const read = (shape: Parameters<typeof sceneStats>[0], points: Coordinates[]) =>
  Object.fromEntries(
    sceneMeasure(cloud)
      .readout(shape, sceneStats(shape, points))
      .map(({ label, value }) => [label, value]),
  )

it('adds up a line over several returns in space and seen from above', () => {
  const stats = sceneStats('line', [
    [0, 0, 8],
    [3, 4, -4],
    [3, 4, 0],
  ])!
  expect(stats).toMatchObject({ length: 17, plan: 5, rise: -8 })
  expect(read('line', [[1, 1, 1]])).toEqual({ Length: '—', Horizontal: '—', 'Δ height': '—' })
})
it('gives the area of a tilted square on its own surface and from above', () => {
  const square: Coordinates[] = [
    [0, 0, 0],
    [3, 0, 4],
    [3, 5, 4],
    [0, 5, 0],
  ]
  const stats = sceneStats('polygon', square)!
  expect(stats.area).toBeCloseTo(25)
  expect(stats.planArea).toBeCloseTo(15)
  expect(stats.length).toBeCloseTo(20)
  // A wall covers nothing from above, and the way round makes no difference.
  const wall = square.map(([x, y]) => [x, 0, y] as Coordinates)
  expect(sceneStats('polygon', wall)).toMatchObject({ planArea: 0, area: 15 })
  expect(sceneStats('polygon', wall.reverse())!.area).toBe(15)
})
it('measures an angle at the second point, and none where two points coincide', () => {
  const angle = (...points: Coordinates[]) => sceneStats('angle', points)!.angle
  expect(angle([0, 0, 5], [0, 0, 0], [2, 0, 0])).toBeCloseTo(90)
  expect(angle([1, 0, 0], [0, 0, 0], [-4, 0, 0])).toBeCloseTo(180)
  expect(angle([1, 1, 1], [1, 1, 1], [2, 2, 2])).toBeNull()
  expect(angle([1, 1, 1], [2, 2, 2])).toBeNull()
})
it('reads a height with its slope', () => {
  expect(
    read('height', [
      [0, 0, 12],
      [3, 4, 7],
    ] as Coordinates[]),
  ).toEqual({
    'Δ height': '5 m',
    Horizontal: '5 m',
    Slope: '45°',
  })
})
it('says what to do next and the values so far', () => {
  const state = {
    mode: 'drawing',
    shape: 'line',
    points: [
      [0, 0, 0],
      [0, 0, 2],
    ] as Coordinates[],
  } as const
  expect(measureNotice(cloud, { state, stats: sceneStats('line', state.points) } as never)).toMatch(
    /Finish to end\. Length 2 m Horizontal 0 m Δ height 2 m$/,
  )
})

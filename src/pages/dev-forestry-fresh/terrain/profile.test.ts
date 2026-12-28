import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { TreeCase } from '../trees/replay'
import { elevationProfile, steepestLeg, type TerrainData } from './profile'

const data: TerrainData = JSON.parse(readFileSync(new URL('../data/terrain.json', import.meta.url), 'utf8'))
const trees: TreeCase = JSON.parse(readFileSync(new URL('../data/trees-q.json', import.meta.url), 'utf8'))

it('measures horizontal distance along the path in travel order', () => {
  expect(
    elevationProfile({
      ...data.runs[0].traces[0],
      path: [
        [0, 0],
        [3, 4],
        [3, 2],
      ],
      elevations_m: [8, 12, 6],
    }),
  ).toEqual([
    { distance: 0, elevation: 8 },
    { distance: 5, elevation: 12 },
    { distance: 7, elevation: 6 },
  ])
})

it.each(data.runs)('matches the Quesnel all-stems replay and sampled surface at $site', (run) => {
  const replay = trees.runs.find((r) => r.site === run.site && r.key === 'all')!
  expect(replay.landing).toEqual({ x: run.x, y: run.y })
  expect(replay.skidder_distance_m).toBeCloseTo(run.dem_distance_m, 5)
  const movements = replay.events.filter((e) => e.machine === 'H2' && e.type.startsWith('travel'))
  expect(movements).toHaveLength(run.traces.length)
  expect(movements.reduce((total, e) => total + (e.end_s - e.start_s), 0)).toBeCloseTo(run.flat_travel_s, 5)
  expect(run.traces[steepestLeg(run.traces)].max_grade_pct).toBeCloseTo(run.max_grade_pct, 5)
  const { x, y, z, n } = data.crop
  let distance = 0
  let seconds = 0
  run.traces.forEach((leg, i) => {
    const { type, x0, y0, x1, y1 } = movements[i]
    expect(leg.type).toBe(type)
    expect(leg.path[0]).toEqual([x0, y0])
    expect(leg.path[leg.path.length - 1]).toEqual([x1, y1])
    expect(leg.elevations_m).toEqual(
      leg.path.map(([east, north]) => z[Math.floor(y - north) * n + Math.floor(east - x)]),
    )
    const profile = elevationProfile(leg)
    distance += profile[profile.length - 1].distance
    seconds += leg.end_s - leg.start_s
  })
  expect(distance).toBeCloseTo(run.dem_distance_m, 5)
  expect(seconds).toBeCloseTo(run.dem_travel_s, 5)
})

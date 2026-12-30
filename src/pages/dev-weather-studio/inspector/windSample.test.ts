import { expect, it } from 'vitest'
import { nativeSlices } from '../forecast/native'
import { buildRun } from '../forecast/run'
import { sampleWind, windSpeedKmh } from '../forecast/sample'
import { gridSeries, windProfile } from './gridPoint'
import { reading } from './measurements'

const grid = { width: 2, height: 2, west: -133, east: -131, north: 48, south: 46 }
const point = { lng: -132, lat: 47 }

function model(u: number[], v: number[]) {
  return buildRun(
    { grid, model: 'gfs_native', stepHours: 3, attribution: '', sourceUrl: '' },
    nativeSlices(
      grid,
      850,
      [0],
      [{ u: Float32Array.from(u), v: Float32Array.from(v), pressure: new Float32Array(4).fill(990) }],
    ),
  )
}

it('reports calm when opposing winds cancel, preserving all four model node speeds', () => {
  const run = model([10, -10, 10, -10], [0, 0, 0, 0])
  const frame = run.frame(0, 850)
  expect(gridSeries(run, point, 850, 3)!.hours[0]).toMatchObject({ wind: 0, direction: NaN })
  expect(windProfile(run, point, 0)).toEqual([{ level: 850, wind: 0, direction: NaN }])
  expect([...frame.fields.wind]).toEqual([36, 36, 36, 36])
  expect(gridSeries(run, { lng: -133, lat: 48 }, 850, 3)!.hours[0]).toMatchObject({ wind: 36, direction: 270 })
})

it('uses one interpolated vector for the meteorological bearing and speed in km/h', () => {
  const run = model([3, -3, 6, 6], [0, 8, 4, 4])
  const vector = sampleWind(run.frame(0, 850), point.lng, point.lat)!
  expect(vector).toEqual({ u: 3, v: 4 })
  const hour = gridSeries(run, point, 850, 3)!.hours[0]
  expect(hour.wind).toBe(windSpeedKmh(vector.u, vector.v))
  expect(hour.direction).toBeCloseTo(216.87, 2)
  expect(reading('wind', hour.wind, 'metric')).toBe('18 km/h')
  expect(reading('wind', hour.wind, 'imperial')).toBe('11 mph')
})

it('masks speed and direction together when one contributing component is missing', () => {
  const run = model([3, 3, 3, 3], [4, NaN, 4, 4])
  expect(gridSeries(run, point, 850, 3)!.hours[0]).toMatchObject({ wind: NaN, direction: NaN, pressure: 990 })
  expect(windProfile(run, point, 0)[0]).toMatchObject({ wind: NaN, direction: NaN })
  // The missing NE sample has zero weight on the western edge.
  expect(gridSeries(run, { lng: -133, lat: 47 }, 850, 3)!.hours[0].wind).toBe(18)
})

import { expect, it } from 'vitest'
import { NAZKO, type Cloud } from '../cloud'
import { PLOTS } from '../usePlot'
import { placeOf } from './place'

const core: Cloud = {
  id: PLOTS[0],
  label: 'Core',
  size: 50,
  crs: 3157,
  sourceCount: 1,
  origin: [516400, 5975500],
  positions: new Float32Array(3),
  ids: new Uint32Array(1),
  source: 'fixture',
  heightRange: [0, 20],
  models: [],
}
const metres = ([lng, lat]: readonly number[], [lng2, lat2]: readonly number[]) =>
  Math.hypot((lng2 - lng) * 111320 * Math.cos((lat * Math.PI) / 180), (lat2 - lat) * 111320)

it('has no place for a local file or a plot outside the published ones', () => {
  const local = { normalized: true, format: 3, originZ: 0, segments: false, withheld: 0 }
  expect(placeOf({ ...core, local })).toBeNull()
  expect(placeOf({ ...core, id: 'somewhere' })).toBeNull()
  expect(placeOf({ ...core, crs: 32610 })).toBeNull()
})

it('puts the middle of the plot at its centre and keeps its size on the ground', () => {
  const { lngLat, toLngLat, beside } = placeOf(core)!
  expect(metres(lngLat, toLngLat(25, 25))).toBeLessThan(0.01)
  // A degree of latitude is 111.3 km at the equator and about 0.1% less here.
  expect(Math.abs(metres(toLngLat(0, 0), toLngLat(50, 0)) - 50)).toBeLessThan(0.3)
  expect(Math.abs(metres(toLngLat(0, 0), toLngLat(0, 50)) - 50)).toBeLessThan(0.3)
  const [w, s, e, n] = beside
  for (const [x, y] of [
    [-45, -45],
    [95, 95],
  ]) {
    const [lng, lat] = toLngLat(x, y)
    expect(lng > w - 1e-9 && lng < e + 1e-9 && lat > s - 1e-9 && lat < n + 1e-9).toBe(true)
  }
})

it('turns grid north from true north on BC Albers', () => {
  const nazko = placeOf({ ...core, id: NAZKO, size: 100, crs: 3005, origin: [1200000, 900000] })!
  const [lng, lat] = nazko.toLngLat(0, 0)
  const [lng2, lat2] = nazko.toLngLat(0, 100)
  const east = (lng2 - lng) * Math.cos((lat * Math.PI) / 180)
  // Albers' central meridian is 126 degrees west. Away from it grid north leans from true north.
  expect(Math.abs(east / (lat2 - lat))).toBeGreaterThan(0.01)
})

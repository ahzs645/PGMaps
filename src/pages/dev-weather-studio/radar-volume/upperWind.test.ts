import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { decodeSurfaceFlow } from '../storm/surfaceFlow'
import type { StormUpperWind } from './types'
import { decodeUpperWind, sampleUpperWind, upperWindRange, type ProfileArchive } from './upperWind'

function archive(key: 'pacific' | 'milton') {
  const surfaceFile = readFileSync(new URL('../storm/' + key + '-wind.json', import.meta.url))
  const file = readFileSync(
    new URL('../../../../public/weather-studio/' + key + '-wind-profile.json.gz', import.meta.url),
  )
  const [surface] = decodeSurfaceFlow(JSON.parse(surfaceFile.toString()))
  const raw: ProfileArchive = JSON.parse(gunzipSync(file).toString())
  return { raw, surface }
}

// Native GRIB samples independently checked with GDAL. The 975 hPa
// surface is below the model surface in the Pacific low.
it.each([
  {
    key: 'pacific',
    issuedAt: Date.UTC(2024, 10, 19),
    hours: 24,
    lng: -132,
    lat: 46.5,
    bottom: 168,
    top: 20446,
    first: 925,
    u: 13.595,
    v: 8.943,
    count: 33982,
  },
  {
    key: 'milton',
    issuedAt: Date.UTC(2024, 9, 9, 12),
    hours: 7,
    lng: -83.25,
    lat: 26.75,
    bottom: 116,
    top: 20728,
    first: 975,
    u: 2.118,
    v: 39.203,
    count: 63487,
  },
] as const)(
  'uses local $key geopotential heights and keeps the archive mask',
  ({ key, issuedAt, hours, lng, lat, bottom, top, first, u, v, count }) => {
    const { raw, surface } = archive(key)
    const profile = decodeUpperWind(raw, surface)
    expect(profile.issuedAt).toBe(issuedAt)
    expect(profile.time).toBe(issuedAt + hours * 3600000)
    expect(profile.levels.reduce((n, level) => n + level.height.filter(Number.isFinite).length, 0)).toBe(count)
    expect(upperWindRange(profile, lng, lat)).toEqual({ bottom, top })
    expect(sampleUpperWind(profile, lng, lat, bottom)).toMatchObject({ lower: first, upper: first })
    expect(sampleUpperWind(profile, lng, lat, top)).toMatchObject({ lower: 50, upper: 50 })
    for (const z of [bottom - 1, top + 1, NaN]) expect(sampleUpperWind(profile, lng, lat, z)).toBeNull()
    const wind = sampleUpperWind(profile, lng, lat, 3000)
    expect(wind).toMatchObject({ lower: 700, upper: 500 })
    expect(wind?.u).toBeCloseTo(u, 3)
    expect(wind?.v).toBeCloseTo(v, 3)
  },
)

it('interpolates heights and components horizontally first, then by height without bridging gaps', () => {
  const profile: StormUpperWind = {
    provider: 'Example',
    sourceUrl: 'https://example.com/',
    issuedAt: 0,
    time: 0,
    grid: { width: 2, height: 2, west: 0, east: 1, north: 1, south: 0 },
    levels: [
      {
        level: 925,
        height: Float32Array.of(400, 600, 800, 1000),
        u: Float32Array.of(4, 8, 12, 16),
        v: Float32Array.of(2, 4, 6, 8),
      },
      {
        level: 850,
        height: Float32Array.of(1200, 1200, 1600, 1600),
        u: new Float32Array(4).fill(-10),
        v: new Float32Array(4).fill(-5),
      },
      { level: 700, height: new Float32Array(4).fill(3000), u: new Float32Array(4), v: new Float32Array(4) },
    ],
  }
  // At the cell centre the heights are 700 and 1400 gpm, the vectors opposite.
  expect(sampleUpperWind(profile, 0.5, 0.5, 1050)).toEqual({ lower: 925, upper: 850, u: 0, v: 0 })
  profile.levels[1].u[0] = NaN
  expect(sampleUpperWind(profile, 0.5, 0.5, 1050)).toBeNull()
  expect(sampleUpperWind(profile, 0.5, 0.5, 2000)).toBeNull()
  expect(sampleUpperWind(profile, 1, 1, 900)).toEqual({ lower: 925, upper: 850, u: -1, v: -0.5 })
  expect(sampleUpperWind(profile, 2, 1, 900)).toBeNull()
  expect(upperWindRange(profile, 2, 1)).toBeNull()
})

it('rejects a changed run, time, source, footprint, unit, pressure plane, grid size or inverted column', () => {
  const { raw, surface } = archive('pacific')
  for (const patch of [
    { issuedAt: raw.time },
    { time: raw.issuedAt },
    { sourceUrl: 'https://example.com/' },
    { grid: { ...raw.grid, north: raw.grid.north + 1 } },
    { units: { ...raw.units, height: 'ft' } },
    { levels: raw.levels.slice(1) },
    { levels: [...raw.levels].reverse() },
  ])
    expect(() => decodeUpperWind({ ...raw, ...patch }, surface)).toThrow(/wind profile/)
  raw.levels[2].height[0] = raw.levels[1].height[0]
  expect(() => decodeUpperWind(raw, surface)).toThrow(/wind profile/)
  raw.levels[1].height[0] = null
  const plane = decodeUpperWind(raw, surface).levels[1]
  expect(plane.u[0]).toBeNaN()
  expect(plane.v[0]).toBeNaN()
  raw.levels[0].u.pop()
  expect(() => decodeUpperWind(raw, surface)).toThrow(/wind profile/)
})

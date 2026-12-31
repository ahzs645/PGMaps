import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { afterEach, expect, it, vi } from 'vitest'
import { decodeAtlas, loadAtlasDetail } from './atlasDetail'

const point = (lng: number, lat: number): GeoJSON.Point => ({ type: 'Point', coordinates: [lng, lat] })
const square = [0, 0, 10000, 0, 0, 10000, -10000, 0, 0, -10000]
const pack = { scale: 10000, land: [[square]], lakes: [], rivers: [] }

afterEach(() => vi.unstubAllGlobals())

it('keeps coastal waters distinct from land in the regional replays', () => {
  const archive = readFileSync(new URL('./atlas-detail.json.gz', import.meta.url))
  const { land, lakes, rivers } = decodeAtlas(JSON.parse(gunzipSync(archive).toString()))
  const terrestrial = (lng: number, lat: number) => land.some((f) => booleanPointInPolygon(point(lng, lat), f))
  expect(terrestrial(-125, 49.5)).toBe(true) // Vancouver Island
  expect(terrestrial(-123.6, 49.22)).toBe(false) // Strait of Georgia
  expect(terrestrial(-82.56, 27.8)).toBe(false) // Tampa Bay
  expect(terrestrial(-81.39, 28.54)).toBe(true) // Orlando
  expect(lakes.some((f) => booleanPointInPolygon(point(-122.56, 49.42), f))).toBe(true) // Pitt Lake
  expect(
    rivers.some((f) => f.geometry.coordinates.some(([x, y]) => x > -122.82 && x < -122.69 && y > 53.88 && y < 53.98)),
  ).toBe(true)
})

it('restarts deltas at each ring, preserves holes and rejects truncated geometry', () => {
  const hole = [1000, 1000, 0, 4000, 4000, 0, 0, -4000, -4000, 0]
  const feature = decodeAtlas({ ...pack, land: [[square, hole]] }).land[0]
  expect(feature.bbox).toEqual([0, 0, 1, 1])
  expect(booleanPointInPolygon(point(0.3, 0.2), feature)).toBe(false)
  expect(booleanPointInPolygon(point(0.8, 0.2), feature)).toBe(true)
  for (const ring of [square.slice(1), square.slice(0, -2), [...square, 1810000, 0, -1810000, 0]]) {
    expect(() => decodeAtlas({ ...pack, land: [[ring]] })).toThrow(/incomplete/)
  }
})

it('shares the transfer across renderers without letting a closed viewer consume the result', async () => {
  vi.stubGlobal('location', { href: 'https://example.test/dev/weather-studio' })
  const request = vi.fn(async () => Response.json(pack))
  vi.stubGlobal('fetch', request)
  const a = new AbortController(),
    b = new AbortController(),
    c = new AbortController()
  try {
    const closed = loadAtlasDetail(a.signal)
    const current = loadAtlasDetail(b.signal)
    a.abort()
    await expect(closed).rejects.toMatchObject({ name: 'AbortError' })
    const resolved = await current
    expect(await loadAtlasDetail(b.signal)).toBe(resolved)
    expect(request).toHaveBeenCalledTimes(1)
    b.abort()
    expect(await loadAtlasDetail(c.signal)).not.toBe(resolved)
    expect(request).toHaveBeenCalledTimes(2)
  } finally {
    a.abort()
    b.abort()
    c.abort()
  }
})

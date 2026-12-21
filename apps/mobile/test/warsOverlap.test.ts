import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { it, expect } from 'vitest'
import { rangeSummary, reportCoordinates } from '../src/maps/rangeSummary'
import { decodeChunks } from '../src/maps/source'
import { warsIntensity } from '../src/maps/warsIntensity'
import type { Place } from '@/lib/mapApps/places'
import { DEFAULT_WARS_HEATMAP } from '@/maps/pgdata/warsDensity'
import {
  computeWinterRangeOverlap,
  processWinterRangeSource,
  type WinterRangePoint,
} from '@/maps/pgdata/warsWinterRangeCore'
const point = (x: number, y: number): Place => ({
  title: 'Moose',
  layer: 'Wildlife',
  detail: [],
  geometry: { type: 'Point', coordinates: [x, y] },
})
it('uses the same peak at a coincident report while excluding points outside the viewport', () => {
  const settings = DEFAULT_WARS_HEATMAP,
    camera = { lng: -122, lat: 54, z: 12, bearing: 34 }
  const near = point(camera.lng, camera.lat),
    far = point(-123, 54)
  const one = warsIntensity([near], settings, camera, 328, 612)
  expect(warsIntensity([near, far], settings, camera, 328, 612)).toBeCloseTo(one)
  expect(warsIntensity([near, near], settings, camera, 328, 612)).toBeCloseTo(one / 2)
})
it('retains holes and duplicate reports across arbitrary compressed stream boundaries', () => {
  const rows = [point(1, 1), point(1, 1), point(5, 5), point(12, 4)]
  const data = JSON.stringify({
    type: 'FeatureCollection',
    metadata: { featureCount: 1 },
    features: [
      {
        type: 'Feature',
        properties: { SPECIES_1: 'M-ALAM' },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 10],
              [0, 0],
            ],
            [
              [3, 3],
              [7, 3],
              [7, 7],
              [3, 7],
              [3, 3],
            ],
          ],
        },
      },
    ],
  })
  const summary = rangeSummary(rows)
  for (let i = 0; i < data.length; i += 7) summary.push(Buffer.from(data.slice(i, i + 7)))
  const count = summary.finish()
  expect(count?.(reportCoordinates(rows))).toEqual({ withinExtent: 3, insideRange: 2 })
  expect(count?.(reportCoordinates(rows.slice(1)))).toEqual({ withinExtent: 2, insideRange: 1 })
  const broken = rangeSummary(rows)
  broken.push(Buffer.from(data.slice(0, -5)))
  expect(broken.finish()).toBeNull()
})
it.skipIf(process.env.PGMAPS_COLLISION_SNAPSHOTS !== '1')(
  'matches the web polygon index over all reports and moose only',
  async () => {
    const collection: GeoJSON.FeatureCollection<GeoJSON.Point, { species: string }> = JSON.parse(
      gunzipSync(readFileSync('../../public/data/wars/northern_region_wildlife_accidents.geojson.gz')).toString(),
    )
    const rows: Place[] = collection.features.map((f) => ({
      title: f.properties.species,
      layer: 'Wildlife',
      detail: [],
      geometry: f.geometry,
    }))
    const bytes = readFileSync('../../public/data/boundaries/BCUWR/ungulate_winter_range.geojson.gz')
    const stream = rangeSummary(rows)
    await decodeChunks(bytes, new AbortController().signal, stream.push)
    const count = stream.finish()
    expect(count).toBeTruthy()
    const reference = processWinterRangeSource(JSON.parse(gunzipSync(bytes).toString()))
    for (const sample of [rows, rows.filter((p) => p.title === 'Moose')]) {
      const points = reportCoordinates(sample)
      const expected = computeWinterRangeOverlap(points as unknown as WinterRangePoint[], reference.mooseFootprint)
      console.log(sample.length, expected)
      expect(count!(points)).toEqual(expected)
    }
  },
  45000,
)

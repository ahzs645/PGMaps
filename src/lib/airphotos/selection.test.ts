import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { parseCentroids } from './frames'
import { bestPerYear, coverageBy, EDGE_BAND, framesOverPoint, selectMinimal } from './selection'
import { frame } from './testFrames'
import type { XY } from './footprint'

const centre: XY = [1_200_000, 1_000_000]
const at = (dx: number, dy: number): XY => [centre[0] + dx, centre[1] + dy]
const lngLat = (dx: number, dy: number) => albersToLngLat(...at(dx, dy))

describe('frames over a point', () => {
  // Lone frames (no neighbours on their rolls): axis-aligned footprints, film 1:12000 is 2743.2 m across.
  const frames = [
    frame({ id: 1, roll: 'a', year: 1975, date: '1975-07-01', xy: at(0, 0) }),
    frame({ id: 2, roll: 'b', year: 1975, date: '1975-08-01', scale: '1:31680', scaleNumber: 31680, xy: at(0, 0) }),
    frame({ id: 3, roll: 'c', year: 1980, date: '1980-06-01', xy: at(1300, 0) }),
    frame({ id: 4, roll: 'd', year: 1980, date: '1980-06-02', scale: '1:20000', scaleNumber: 20000, xy: at(200, 0) }),
    frame({ id: 5, roll: 'e', year: 1990, date: '1990-06-01', xy: at(5000, 0) }),
  ]
  const [lon, lat] = lngLat(0, 0)
  const hits = framesOverPoint(frames, lon, lat)

  it('keeps only the frames whose estimated footprint holds the point', () => {
    expect(hits.map((h) => h.frame.id).sort()).toEqual([1, 2, 3, 4])
    expect(hits.find((h) => h.frame.id === 3)!.centrality).toBeCloseTo(1300 / 1371.6, 4)
  })

  it('takes the finest frame of each year, unless the point is at its edge', () => {
    const years = bestPerYear(hits)
    expect(years.map((y) => [y.year, y.best.frame.id])).toEqual([
      [1975, 1],
      // Frame 3 is finer, but the point is past EDGE_BAND of its half width: 1:20000 wins.
      [1980, 4],
    ])
    expect(1300 / 1371.6).toBeGreaterThan(EDGE_BAND)
    expect(years[0].frames.map((f) => f.frame.id)).toEqual([1, 2])
    expect(years[0].reason).toMatch(/1:12000, 2\.7 km across/)
  })

  it('reads the frames of a real catalogue answer', () => {
    const features = frames.map((f) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [f.lon, f.lat] },
      properties: {
        AIRP_ID: f.id,
        PHOTO_DATE: `${f.date}Z`,
        SCALE: f.scale,
        MEDIA: f.media,
        FILM_ROLL: f.roll,
        FRAME_NUMBER: 1,
      },
    }))
    expect(framesOverPoint(parseCentroids([...features, features[0]]), lon, lat)).toHaveLength(4)
  })
})

describe('area coverage and the fewest frames (fly_coverage, fly_select minimal)', () => {
  // A square block 2 frames wide, and one frame centred on each quarter.
  const w = 2743.2
  const ring = [at(-w, -w), at(w, -w), at(w, w), at(-w, w), at(-w, -w)].map((p) => albersToLngLat(...p))
  const block: GeoJSON.Polygon = { type: 'Polygon', coordinates: [ring] }
  const quarters = [
    [-w / 2, -w / 2],
    [w / 2, -w / 2],
    [w / 2, w / 2],
    [-w / 2, w / 2],
  ].map(([dx, dy], i) => frame({ id: i + 1, roll: `r${i}`, year: i < 2 ? 1970 : 1980, xy: at(dx, dy) }))

  it('reports each group’s covered area and share', () => {
    const c = coverageBy(quarters, block)
    expect(c.map((g) => [g.group, g.frames, g.coveragePct])).toEqual([
      ['1970', 2, 50],
      ['1980', 2, 50],
    ])
    expect(c[0].coveredKm2).toBeCloseTo((2 * w * w) / 1e6, 1)
    expect(coverageBy(quarters, block, () => 'all')[0].coveragePct).toBe(100)
  })

  it('adds the frame covering most uncovered ground until the target is reached', () => {
    // A 1:31680 frame over the block's centre covers all of it, and is taken alone.
    const wide = frame({ id: 9, roll: 'm', scale: '1:31680', scaleNumber: 31680, xy: at(0, 0) })
    const s = selectMinimal([...quarters, wide], block, 0.8)
    expect(s.chosen.map((f) => f.id)).toEqual([9])
    expect(s.cumulativePct).toEqual([100])
    const all = selectMinimal(quarters, block, 1)
    expect(all.chosen).toHaveLength(4)
    expect(all.cumulativePct).toEqual([25, 50, 75, 100])
  })

  it('counts unsized frames apart and stops when nothing adds coverage', () => {
    const unsized = frame({ id: 7, media: 'Digital - Colour', xy: at(0, 0) })
    const s = selectMinimal([unsized, quarters[0]], block, 0.9)
    expect(s.unsized).toBe(1)
    expect(s.chosen.map((f) => f.id)).toEqual([1])
    expect(s.cumulativePct).toEqual([25])
  })
})

describe('coverage on frames that broke exact polygon unions', () => {
  // Synthetic rolls (a seeded search, no catalogue record), centroids to 4 decimals as the catalogue
  // gives them. polygon-clipping threw on both, as it did on 6 of 22 real years over a sample block:
  // "Unable to complete output ring" and "Unable to find segment … in SweepLine tree".
  const roll = (scale: number, rows: [string, number, number, number][]) =>
    rows.map(([r, n, lon, lat], i) =>
      frame({ id: i + 1, roll: r, frame: n, scale: `1:${scale}`, scaleNumber: scale, xy: lngLatToAlbers(lon, lat) }),
    )
  const twoByTwo = roll(60000, [
    ['r0', 1, -122.7646, 53.9815],
    ['r0', 2, -122.6772, 53.9816],
    ['r1', 1, -122.7542, 53.9699],
    ['r1', 2, -122.8405, 53.97],
  ])
  const twoByFour = roll(20000, [
    ['r0', 1, -122.7274, 53.9623],
    ['r0', 2, -122.697, 53.9624],
    ['r0', 3, -122.6665, 53.9624],
    ['r0', 4, -122.636, 53.9625],
    ['r1', 1, -122.7661, 53.9652],
    ['r1', 2, -122.736, 53.9646],
    ['r1', 3, -122.706, 53.964],
    ['r1', 4, -122.6759, 53.9634],
  ])
  const block: GeoJSON.Polygon = {
    type: 'Polygon',
    coordinates: [
      [
        [-122.7701, 53.99],
        [-122.7611, 53.99],
        [-122.7611, 53.995],
        [-122.7701, 53.995],
        [-122.7701, 53.99],
      ],
    ],
  }

  it('two rolls of two 1:60000 frames ("Unable to complete output ring")', () => {
    expect(coverageBy(twoByTwo, block).map((g) => [g.frames, g.coveragePct])).toEqual([[4, 100]])
    expect(selectMinimal(twoByTwo, block).cumulativePct).toEqual([100])
  })

  it('two rolls of four 1:20000 frames ("Unable to find segment")', () => {
    const c = coverageBy(twoByFour, block)[0]
    expect(c.frames).toBe(8)
    expect(c.coveragePct).toBeGreaterThanOrEqual(0)
    expect(c.coveragePct).toBeLessThanOrEqual(100)
    expect(selectMinimal(twoByFour, block).cumulativePct.at(-1) ?? 0).toBeCloseTo(c.coveragePct, 5)
  })
})

describe('the minimal selection stops at frames that add almost nothing', () => {
  // A 4 km square, one frame over 40.66% of it, and two that each graze its east edge by 6 m (0.074%).
  const ring = [at(-2000, -2000), at(2000, -2000), at(2000, 2000), at(-2000, 2000), at(-2000, -2000)]
  const area: GeoJSON.Polygon = { type: 'Polygon', coordinates: [ring.map((p) => albersToLngLat(...p))] }
  const big = frame({ id: 1, roll: 'big', xy: at(-1000, 0) })
  const slivers = [-1400, 1400].map((dy, i) => frame({ id: 10 + i, roll: `s${i}`, xy: at(2000 + 1371.6 - 6, dy) }))

  it('takes a frame only if it adds MIN_GAIN of the area', () => {
    const s = selectMinimal([...slivers, big], area)
    expect(s.chosen.map((f) => f.id)).toEqual([1])
    expect(s.cumulativePct).toHaveLength(1)
    // Within the grid's tolerance (4 m cells; edges along the grid err by up to half a cell).
    expect(Math.abs(s.cumulativePct[0] - 40.66)).toBeLessThan(0.1)
  })

  it('takes every frame that adds anything with minGain 0', () => {
    const s = selectMinimal([...slivers, big], area, 0.95, { minGain: 0 })
    expect(s.chosen.map((f) => f.id)).toEqual([1, 10, 11])
    expect(Math.abs(s.cumulativePct[2] - 40.81)).toBeLessThan(0.15)
  })
})

/**
 * fly's own published numbers (README, v0.24.3) on its bundled sample, the 20 photos of 1968 over the
 * Upper Bulkley floodplain. The sample is not committed (the catalogue is "Access Only"); to run this,
 * convert fly's `inst/testdata/photo_centroids.gpkg` and `aoi.gpkg` to GeoJSON
 * (`ogr2ogr -f GeoJSON photo_centroids.geojson photo_centroids.gpkg`) and set PGMAPS_FLY_TESTDATA to
 * their folder.
 */
const flyData = process.env.PGMAPS_FLY_TESTDATA
describe.skipIf(!flyData || !existsSync(join(flyData, 'aoi.geojson')))('against fly’s README on its own sample', () => {
  const read = (name: string) => JSON.parse(readFileSync(join(flyData!, name), 'utf8'))
  const load = () => {
    const centroids = read('photo_centroids.geojson').features.map((f: { properties: Record<string, unknown> }) => ({
      ...f,
      properties: Object.fromEntries(Object.entries(f.properties).map(([k, v]) => [k.toUpperCase(), v])),
    }))
    return { frames: parseCentroids(centroids), aoi: read('aoi.geojson').features[0].geometry }
  }

  it('reads all 20 frames', () => expect(load().frames).toHaveLength(20))

  it('covers the floodplain by scale as fly_coverage reports', () => {
    const { frames, aoi } = load()
    const c = coverageBy(frames, aoi, (f) => f.scale)
    // README: 1:12000 10 photos 14.8 km² 59.5%; 1:31680 10 photos 24.8 km² 100%.
    expect(c.map((g) => [g.group, g.frames])).toEqual([
      ['1:12000', 10],
      ['1:31680', 10],
    ])
    expect(c.map((g) => [g.coveredKm2, g.coveragePct])).toEqual([
      [14.8, 59.5],
      [24.8, 100],
    ])
  })

  it('selects 3 photos for 81.6% as fly_select(minimal, 0.8) does', () => {
    const { frames, aoi } = load()
    const s = selectMinimal(frames, aoi, 0.8)
    expect(s.chosen).toHaveLength(3)
    expect(s.cumulativePct.at(-1)).toBe(81.6)
  })
})

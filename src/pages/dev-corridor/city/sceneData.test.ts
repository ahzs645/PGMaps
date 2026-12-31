import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pointInRings } from '@/lib/geo/pointInRing'
import { toGeo } from './cityModel'
import { areaHa } from './features'
import { withParcelYears, optionalParcelYears } from './parcelYears'
import type { CityData, Outline, XY } from './sceneData'
import { corridorJson } from '@/pages/dev-corridor/testing/corridorFile'

const base: CityData = corridorJson('city-8km/downtown.json')
const years = JSON.parse(readFileSync(new URL('./parcel-years.json', import.meta.url), 'utf8'))
const city = withParcelYears(base, years)
const [west, north, east, south] = city.bounds
const edition = Number(city.asOf.slice(0, 4))
const inside = ([x, z]: XY) =>
  Number.isFinite(x) && Number.isFinite(z) && x >= west && x <= east && z >= north && z <= south
const same = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1]
const line = (p: XY[]) => p.length >= 2 && p.every((v, i) => inside(v) && (!i || !same(v, p[i - 1])))
const area = (p: XY[]) => Math.abs(p.slice(1).reduce((a, [x, z], i) => a + p[i][0] * z - p[i][1] * x, 0) / 2)
const polygon = (rings: Outline) =>
  rings.length > 0 && rings.every((p) => p.length >= 4 && line(p) && same(p[0], p[p.length - 1]) && area(p) > 0)
const year = (y: number | null) => y === null || (Number.isInteger(y) && y >= 1800 && y <= edition)
const positive = (n: number | null) => n === null || (Number.isFinite(n) && n > 0)

describe('Downtown Prince George display geometry', () => {
  it('places City Hall in the downtown frame with east and south measured in metres', () => {
    expect(city.origin).toEqual([-122.746, 53.916])
    expect(city.bounds).toEqual([-4000, -4000, 4000, 4000])
    const hall = city.buildings.find((b) => b.name.split(' · ')[0] === 'City Hall')!
    const [lon, lat] = toGeo(hall.at, city.origin)
    expect(lon).toBeCloseTo(-122.74542, 4)
    expect(lat).toBeCloseTo(53.91284, 4)
    expect(hall.kind).toBe('Government')
    expect(hall.height).toBeGreaterThan(20)
    expect(hall.ground).toBeGreaterThan(560)
  })

  it('preserves complete footprint areas, internal labels and unknown assessments', () => {
    expect(city.buildings.length).toBeGreaterThan(4000)
    expect(new Set(city.buildings.map((b) => b.id)).size).toBe(city.buildings.length)
    expect(
      city.buildings.every((b) => {
        if (!polygon(b.rings) || !pointInRings(...b.at, b.rings)) return false
        const [outer, ...holes] = b.rings
        const footprint = area(outer) - holes.reduce((total, ring) => total + area(ring), 0)
        return (
          Math.abs(footprint - b.area) <= 0.051 &&
          positive(b.height) &&
          positive(b.ground) &&
          year(b.year) &&
          (b.year === null || b.area >= 50)
        )
      }),
    ).toBe(true)
    expect(city.buildings.some((b) => b.year === null)).toBe(true)
    expect(base.buildings.every((b) => b.year === null)).toBe(true)
    expect(city.buildings.filter((b) => b.year !== null)).toHaveLength(years.pairs.length)
    if (years.pairs.length) {
      expect(city.buildings.some((b) => b.year !== null && b.year < 1950)).toBe(true)
      expect(city.buildings.some((b) => b.year !== null && b.year >= 2010)).toBe(true)
    }
  })
  it('keeps city geometry independent of absent, invalid and mismatched assessment data', () => {
    const [a, b] = base.buildings.filter((h) => h.area > 50)
    const pairs = [
      [a.id, 1965],
      [b.id, 2015],
    ]
    const valid = { asOf: base.asOf, outlines: base.buildings.length, pairs }
    const joined = withParcelYears(base, valid)
    expect(joined.buildings.find((h) => h.id === b.id)?.year).toBe(2015)
    expect(a.year).toBeNull()
    for (const raw of [
      undefined,
      null,
      [],
      { ...valid, pairs: [] },
      { ...valid, pairs: [pairs[1], pairs[1]] },
      { ...valid, asOf: '1900-01-01' },
      { ...valid, pairs: [[a.id, 2101]] },
      { ...valid, pairs: [pairs[0], [9001000000, 1913]] },
      { ...valid, pairs: [[b.id, 1990, 'extra']] },
    ])
      expect(optionalParcelYears(base, raw)).toBe(base)
  })

  it('keeps separate water, sanitary and storm lines with only public display attributes', () => {
    const fields = (m: (typeof city.mains)[number]) =>
      (m.depth ? 'depth,' : '') +
      (m.kind === 'water' ? 'diameter,id,kind,material,path,waterClass,year' : 'diameter,id,kind,material,path,year')
    expect(
      city.mains.every(
        (m) => Object.keys(m).sort().join() === fields(m) && line(m.path) && positive(m.diameter) && year(m.year),
      ),
    ).toBe(true)
    for (const kind of ['water', 'sanitary', 'storm']) {
      const paths = city.mains.filter((m) => m.kind === kind)
      expect(paths.length).toBeGreaterThan(900)
      expect(new Set(paths.map((m) => m.id)).size).toBe(paths.length)
      expect(paths.some((m) => m.material && m.diameter && m.year)).toBe(true)
    }
    expect(city.mains.some((m) => m.kind === 'storm' && m.diameter === null)).toBe(true)
  })

  it('gives a believable depth at both ends to most sewers, to a few storm drains and to no water main', () => {
    const deep = city.mains.filter((m) => m.depth)
    const count = (kind: string) => deep.filter((m) => m.kind === kind).length
    expect(['water', 'sanitary', 'storm'].map(count)).toEqual([0, 2183, 65])
    expect(deep.every((m) => m.depth!.length === 2 && m.depth!.every((d) => d >= 0.5 && d <= 12))).toBe(true)
    const middles = deep
      .filter((m) => m.kind === 'sanitary')
      .map((m) => (m.depth![0] + m.depth![1]) / 2)
      .sort((a, b) => a - b)
    expect(middles[middles.length >> 1]).toBeCloseTo(2.9, 0)
  })

  it('clips land, roads and water to the same frame and keeps holes for river islands', () => {
    expect(city.zones.length).toBeGreaterThan(1000)
    expect(city.parks.length).toBeGreaterThan(50)
    expect(city.flood.length).toBeGreaterThan(0)
    expect(city.rivers.some((rings) => rings.length > 1)).toBe(true)
    expect(
      [
        ...city.rivers,
        ...city.flood.map((f) => f.rings),
        ...city.zones.map((z) => z.rings),
        ...city.parks.map((p) => p.rings),
      ].every(polygon),
    ).toBe(true)
    expect(city.roads.every((r) => line(r.path))).toBe(true)
    expect(new Set(city.roads.map((r) => r.kind))).toEqual(new Set(['street', 'rail', 'trail']))
  })

  it('labels clipped areas and counts the current inventory in each disjoint hazard polygon', () => {
    const plots = [...city.flood, ...city.parks, ...city.zones]
    expect(plots.filter((p) => !pointInRings(...p.at, p.rings)).map((p) => p.at)).toEqual([])
    expect(city.flood.reduce((n, r) => n + areaHa(r.rings), 0)).toBeCloseTo(1288.553, 2)
    expect(city.flood.reduce((n, p) => n + p.riverHa, 0)).toBeCloseTo(532.165, 2)
    expect(city.flood.every((p) => p.riverHa >= 0 && p.riverHa <= areaHa(p.rings) + 0.001)).toBe(true)
    expect(city.flood.map((p) => p.labels).sort((a, b) => a - b)).toEqual([2, 8, 10, 201, 639])
  })
  it('retains located public features and leaves unmeasured trees without heights', () => {
    expect(city.addresses.length).toBeGreaterThan(5000)
    expect(city.addresses.every((a) => a.name && inside(a.at))).toBe(true)
    expect(city.addresses.some((a) => /1100 patricia/i.test(a.name))).toBe(true)
    expect(city.trees.length).toBeGreaterThan(2000)
    expect(city.trees.every((t) => inside(t.at) && positive(t.height))).toBe(true)
    expect(city.trees.some((t) => t.height === null)).toBe(true)
    expect(city.lights.length).toBeGreaterThan(1500)
    expect(city.lights.every(inside)).toBe(true)
    expect(city.places.every((p) => p.name && inside(p.at))).toBe(true)
    expect(city.places.some((p) => p.name === 'Cottonwood Island Park')).toBe(true)
  })
})

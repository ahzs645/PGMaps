import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { inkRegion, inkRegionContains, mercatorUnit } from '@pgmaps/geo-toolkit/patterns'
import { describe, expect, it } from 'vitest'
import { letteringFontFromBytes } from './letteringFont'
import {
  filterPolygons,
  letteredName,
  namesGeoJson,
  riversGeoJson,
  ringKm2,
  shoresGeoJson,
  unpackPolygons,
  type LiveAtlasFile,
  type LivePolygons,
} from './liveAtlas'

const file = JSON.parse(
  gunzipSync(readFileSync('public/illustrated-map/live/atlas.json.gz')).toString('utf8'),
) as LiveAtlasFile
const box = (w: number, s: number, e: number, n: number): [number, number][] => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
]

describe('the live atlas', () => {
  const land = unpackPolygons(file.land, file.unit)
  const bc = unpackPolygons(file.bcLand, file.unit)
  const region = inkRegion(land.flat())
  const province = inkRegion(bc.flat())
  const holds = (r: typeof region, lng: number, lat: number) => inkRegionContains(r, ...mercatorUnit(lng, lat))

  it('has the province whole, wet and dry in their places', () => {
    for (const [lng, lat] of [
      [-122.75, 53.92], // Prince George
      [-120.85, 56.25], // Fort St. John
      [-122.7, 58.8], // Fort Nelson
      [-123.12, 49.26], // Vancouver
      [-132.1, 53.6], // Graham Island
    ]) {
      expect(holds(region, lng, lat)).toBe(true)
      expect(holds(province, lng, lat)).toBe(true)
    }
    for (const [lng, lat] of [
      [-123.7, 49.3], // Strait of Georgia
      [-131, 53], // Hecate Strait
      [-124.45, 54.525], // Stuart Lake
      [-124, 56], // Williston Lake
    ])
      expect(holds(region, lng, lat)).toBe(false)
    // Calgary is land, not the province.
    expect(holds(region, -114.07, 51.05)).toBe(true)
    expect(holds(province, -114.07, 51.05)).toBe(false)
  })

  it('brings mountains in with room round each, on the province', () => {
    const metres = 40_075_016.7 * Math.cos((54 * Math.PI) / 180)
    const placed = file.peaks.map(([lng, lat, , , level]) => ({ at: mercatorUnit(lng, lat), level }))
    // Border summits fall either side of the simplified line: 8 of some 20,000 when this was built.
    expect(file.peaks.filter(([lng, lat]) => !holds(province, lng, lat)).length).toBeLessThan(15)
    // The first two levels, and only summits with a name.
    const first = placed.filter(({ level }) => level <= 7)
    expect(first.length).toBeGreaterThan(300)
    expect(file.peaks.filter((p) => p[4] <= 7).every((p) => p[5])).toBe(true)
    for (const [i, { at }] of first.entries())
      for (const other of first.slice(0, i)) {
        const scale = Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * at[1])))) / Math.cos((54 * Math.PI) / 180)
        const apart = Math.hypot(at[0] - other.at[0], at[1] - other.at[1]) * metres * scale
        // 92 CSS pixels at the level the later one comes in (`PEAK_SPACING`), less Albers' distortion.
        expect(apart).toBeGreaterThan(((92 * metres) / (512 * 2 ** 7)) * 0.95)
      }
  })

  it('hatches the coast without gaps, and stops before the plateau', () => {
    const coastal = inkRegion(unpackPolygons(file.coastal, file.unit).flat())
    // Alpine tops and valley floors between Terrace and the Nass, which the coastal zones leave out,
    // then the ice above Bella Coola and the Homathko.
    for (const [lng, lat] of [
      [-128.6, 54.52],
      [-128.75, 55.0],
      [-128.2, 55.0],
      [-129.0, 54.9],
      [-126.2, 52.2],
      [-125.0, 51.3],
      [-123.1, 50.0],
    ])
      expect(holds(coastal, lng, lat), `${lng}, ${lat}`).toBe(true)
    for (const [name, lng, lat] of [
      ['Smithers', -127.17, 54.78],
      ['Burns Lake', -125.76, 54.23],
      ['Tatla Lake', -124.6, 51.9],
      ['Lillooet', -121.93, 50.69],
      ['Prince George', -122.75, 53.92],
    ] as const)
      expect(holds(coastal, lng, lat), name).toBe(false)
    // One outline each, no holes.
    expect(file.coastal.every((rings) => rings.length === 1)).toBe(true)
  })

  it('keeps mountains to the ranges: none on the plateaus or the Peace plains until close by', () => {
    const within = ([w, s, e, n]: number[], level: number) =>
      file.peaks.filter(([lng, lat, , , l]) => l <= level && lng > w && lng < e && lat > s && lat < n)
    const flat = {
      'Nechako Plateau': [-125.5, 53.3, -122.3, 54.4],
      'Fraser Plateau': [-123.8, 51.9, -121.6, 53.2],
      'Peace plains': [-121.4, 55.9, -120.1, 58.5],
    }
    for (const [name, box] of Object.entries(flat)) expect(within(box, 9), name).toHaveLength(0)
    // A named hill there still comes in once it fills the view.
    expect(within(flat['Nechako Plateau'], 10).map((p) => p[5])).toContain('Sinkut Mountain')
    const ranges = {
      'Coast Mountains': [-126, 50.8, -124, 52],
      Rockies: [-119.5, 52, -117, 53.3],
      Selkirks: [-118.2, 50.5, -116.8, 51.8],
      'Vancouver Island': [-126.6, 49.4, -125, 50.4],
      Muskwa: [-126, 57.3, -123.8, 58.6],
    }
    for (const [name, box] of Object.entries(ranges)) expect(within(box, 8).length, name).toBeGreaterThan(8)
  })

  it('has rivers that stop at the shore of a lake', () => {
    const { features } = riversGeoJson(file)
    const names = new Set(file.rivers.map((r) => r[1]))
    for (const name of ['Fraser River', 'Skeena River', 'Peace River', 'Nechako River']) expect(names).toContain(name)
    const points = features.flatMap((f) => (f.geometry as GeoJSON.LineString).coordinates)
    const wet = points.filter(([lng, lat]) => lng > -124.8 && lng < -124.1 && lat > 54.4 && lat < 54.7)
    // Stuart Lake lies along this box.
    expect(wet.filter(([lng, lat]) => !holds(region, lng, lat)).length).toBeLessThan(wet.length * 0.35 + 1)
  })

  it('letters what matters first, and leaves out what the drawing letters itself', () => {
    const { features } = namesGeoJson(file, new Set(['prince george']))
    expect(features.some((f) => f.properties!.name === 'Prince George')).toBe(false)
    const zoom = (name: string) => features.find((f) => f.properties!.name === name)?.properties!.zoom as number
    expect(zoom('Strait of Georgia')).toBeLessThan(7)
    expect(zoom('Coal Harbour')).toBeGreaterThan(zoom('Strait of Georgia') + 1)
    // A gap in a lake is a strait to the gazetteer, and no sea.
    expect(zoom('Towboat Strait')).toBeUndefined()
    // A name under one of the drawing's pieces waits until it is clear of it.
    const [lng, lat] = (features.find((f) => f.properties!.name === 'Fort Nelson')!.geometry as GeoJSON.Point)
      .coordinates
    const standing = [{ lngLat: [lng, lat + 0.005] as const, box: [-40, -40, 80, 80] as const, scale: () => 1 }]
    const moved = namesGeoJson(file, new Set(), standing).features.find((f) => f.properties!.name === 'Fort Nelson')!
    expect(moved.properties!.zoom).toBeGreaterThan(zoom('Fort Nelson'))
  })
})

describe('name lettering', () => {
  const great = (file: string) =>
    letteringFontFromBytes(new Uint8Array(readFileSync(`public/illustrated-map/fonts/great-forest/${file}`)))

  it('sets names in capitals, and as written where Great Forest lacks a letter', () => {
    expect(letteredName('Squamish')).toBe('SQUAMISH')
    expect(letteredName('Tête Jaune Cache')).toBe('TÊTE JAUNE CACHE')
    expect(letteredName('Ḵ’wa')).toBeNull()
    const { features } = namesGeoJson(file)
    const plain = features.filter((f) => f.properties!.plain)
    expect(plain.length).toBeGreaterThan(0)
    expect(plain.length).toBeLessThan(40)
    for (const { properties } of plain) expect(properties!.text).toBe(properties!.name)
  })

  it('never sets a letter the font files lack', () => {
    const fonts = [great('GreatForest-SmallCaps-website.ttf'), great('GreatForestv2-Simplified.ttf')]
    const letters = new Set(
      namesGeoJson(file)
        .features.filter((f) => !f.properties!.plain)
        .flatMap((f) => [...(f.properties!.text as string)]),
    )
    for (const font of fonts) expect([...letters].filter((letter) => !font.glyph(letter))).toEqual([])
    // A theme's own font decides for itself.
    const none = { name: 'No Q', unitsPerEm: 1000, glyph: (c: string) => (c === 'Q' ? undefined : fonts[0].glyph(c)) }
    expect(letteredName('Squamish', none)).toBeNull()
    expect(letteredName('Hope', none)).toBe('HOPE')
  })
})

describe('live land', () => {
  const lake = box(-123, 53, -122, 54)
  const island = box(-122.6, 53.4, -122.4, 53.6)
  const land: LivePolygons = [[box(-125, 52, -120, 55), lake], [island], [box(-126.02, 52, -126, 52.02)]]

  it('fills a lake with its islands, and drops the smallest islands', () => {
    expect(filterPolygons(land)).toBe(land)
    const filled = filterPolygons(land, { lakes: false })
    expect(filled).toHaveLength(2)
    expect(filled[0]).toHaveLength(1)
    expect(filterPolygons(land, { minIslandKm2: 100 })).toHaveLength(2)
    expect(filterPolygons(land, { minLakeKm2: ringKm2(lake) + 1 })[0]).toHaveLength(1)
  })

  it('leaves the straight edges of the data out of the shore', () => {
    const shores = shoresGeoJson([[box(-125, 52, -120, 55)], [island]])
    expect(shores.features).toHaveLength(1)
    expect(shores.features[0].properties!.km2).toBeCloseTo(ringKm2(island), 1)
  })
})

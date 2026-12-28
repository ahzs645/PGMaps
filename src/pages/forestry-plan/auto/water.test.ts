import { describe, expect, it } from 'vitest'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { classText, waterAnswer } from '../waterAnswer'
import { DEFERRALS, readDeferrals, readDeferralShapes } from './deferrals'
import { readReserves, readWater } from './readWater'
import { lakeClass, RESERVES, reserveWidths, streamClasses, wetlandClass, wetlandComplexes } from './water'

describe('the class of a stream, wetland or lake', () => {
  it('takes every stream to have fish, and names the class next door where the width is close', () => {
    expect(streamClasses(0.6, 1)).toEqual({ class: 'S4' })
    expect(streamClasses(1.2, 1)).toEqual({ class: 'S4', could: ['S3'] })
    expect(streamClasses(1.7, 2)).toEqual({ class: 'S3', could: ['S4'] })
    expect(streamClasses(6.4, 4)).toEqual({ class: 'S2', could: ['S3'] })
    expect(streamClasses(70, 6, { river: true })).toEqual({ class: 'S1-B' })
    expect(streamClasses(130, 7, { river: true })).toEqual({ class: 'S1-A' })
  })
  it('does not second-guess a measured width, and gives no class to an unknown one', () => {
    expect(streamClasses(1.2, 1, { field: true })).toEqual({ class: 'S4' })
    expect(streamClasses(undefined, 1)).toEqual({ could: ['S4', 'S3'] })
    expect(streamClasses(undefined, 4)).toEqual({ could: ['S4', 'S3', 'S2'] })
    expect(reserveWidths(streamClasses(undefined, 1))).toEqual({ likely: 0, least: 0, most: 20 })
    expect(classText(streamClasses(1.7, 2))).toBe('likely S3 or S4')
  })
  it('sizes wetlands and lakes by the zone they are in', () => {
    const dry = { zone: 'IDF', subzone: 'xm' }
    const wet = { zone: 'SBS', subzone: 'wk' }
    expect([6, 3, 0.6, 0.2].map((ha) => wetlandClass(ha, wet))).toEqual(['W1', 'W3', undefined, undefined])
    expect([6, 3, 0.6, 0.2].map((ha) => wetlandClass(ha, dry))).toEqual(['W1', 'W2', 'W4', undefined])
    expect(wetlandClass(0.4, { zone: 'CDF', subzone: 'mm' })).toBeUndefined()
    expect([2000, 6, 3, 0.6].map((ha) => lakeClass(ha, wet))).toEqual(['L1-A', 'L1-B', 'L3', undefined])
    expect([3, 0.6].map((ha) => lakeClass(ha, dry))).toEqual(['L2', 'L4'])
  })
  it('counts wetlands close together as one only from 5 ha between them', () => {
    const apart = (metres: number) => () => metres
    expect([...wetlandComplexes([3, 3], apart(50))]).toEqual([0, 1])
    expect(wetlandComplexes([3, 3], apart(70)).size).toBe(0)
    expect(wetlandComplexes([3, 6], apart(70)).size).toBe(2)
    expect(wetlandComplexes([6, 6], apart(95)).size).toBe(2)
    expect(wetlandComplexes([2, 2], apart(10)).size).toBe(0)
  })
})

const box = (west: number, south: number, east: number, north: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]], // prettier-ignore
})
// About 655 m by 556 m: 36 ha.
const block = box(-122.5, 54, -122.49, 54.005)
const across = (lat: number): GeoJSON.LineString => ({
  type: 'LineString',
  coordinates: [
    [-122.51, lat],
    [-122.48, lat],
  ],
})
type Row = { geometry: GeoJSON.Geometry; properties: Record<string, unknown> }
/** DataBC's layers by the end of their name, and the widths by stream piece. */
function server(layers: Record<string, Row[]>, widths?: Record<number, number>) {
  const asked: string[] = []
  const fetch: Fetch = async (url, init) => {
    asked.push(String(url) + (init?.body ?? ''))
    if (String(url).includes('fwa_streams_vw')) {
      if (!widths) return { ok: false, status: 503, json: async () => ({}) }
      const features = Object.entries(widths).map(([id, width]) => ({
        type: 'Feature',
        geometry: across(54),
        properties: { linear_feature_id: Number(id), blue_line_key: 1, channel_width: width, channel_width_source: 'MODELLED' }, // prettier-ignore
      }))
      return { ok: true, status: 200, json: async () => ({ features }) }
    }
    const layer = new URLSearchParams(String(init?.body)).get('typeNames')!
    const features = Object.entries(layers).find(([name]) => layer.includes(name))?.[1] ?? []
    return { ok: true, status: 200, json: async () => ({ features }) }
  }
  return { fetch, asked }
}
const stream = (id: number, lat: number, rest = {}): Row => ({
  geometry: across(lat),
  properties: { LINEAR_FEATURE_ID: id, BLUE_LINE_KEY: id, STREAM_ORDER: 1, GNIS_NAME: null, ...rest },
})

describe('water on a block', () => {
  it('measures the strip a stream’s likely class keeps, and the most it could', async () => {
    const { fetch } = server({ STREAM_NETWORKS: [stream(1, 54.0025)] }, { 1: 1.2 })
    const water = await readWater(block, fetch)
    expect(water.bodies).toMatchObject([{ kind: 'stream', class: 'S4', could: ['S3'], widthM: 1.2, metres: 0 }])
    expect(water.bodies[0].insideM! / 655).toBeCloseTo(1, 1)
    expect(water.reserveHa).toBe(0)
    // 20 m each side of a 1.2 m stream, and 30 m each side for the management zone.
    expect(water.mostHa).toBeCloseTo((655 * 41.2) / 10_000, 1)
    expect(water.managementHa).toBeCloseTo((655 * 61.2) / 10_000, 1)
    expect(water.reserve).toBeUndefined()
    expect(waterAnswer(water, 36)).not.toHaveProperty('closed')
    expect(await readReserves(block, fetch)).toEqual([])
  })
  it('says how streams split the block, and what is left in narrow strips', async () => {
    // 60 m apart: the strip between them is too narrow to log on its own.
    const { fetch } = server({ STREAM_NETWORKS: [stream(1, 54.0025), stream(2, 54.00304)] }, { 1: 0.6, 2: 0.6 })
    const water = await readWater(block, fetch)
    expect(water.split!.pieces).toHaveLength(3)
    expect(water.split!.pieces.at(-1)).toBeCloseTo((655 * 59) / 10_000, 0)
    expect(water.split!.narrowHa).toBeCloseTo((655 * 59) / 10_000, 0)
    expect(waterAnswer(water, 36).words).toMatch(/^The water splits the block into 3 pieces: .* narrower than 100 m\./)
  })
  it('puts a gully before the width of the reserve', async () => {
    const { fetch } = server({ STREAM_NETWORKS: [stream(1, 54.0025)] }, { 1: 0.6 })
    const water = await readWater(block, fetch)
    const gullies = box(-122.5, 54.002, -122.49, 54.003)
    const relief = { lidar: true, steepHa: 0, gullyHa: 7, gullyM: 400, deepestM: 10.4, widestM: 64, gullies }
    const answer = waterAnswer(water, 36, relief)
    expect(answer).toMatchObject({
      verdict: 'settle',
      next: expect.stringMatching(/^Set the edge at the top of the gully/),
    })
    expect(answer.words).toContain('400 m of stream runs in a gully up to 10 m deep and 64 m across.')
    expect(answer.assumes).not.toContain('LiDAR')
    const coarse = { lidar: false, steepHa: 0, gullyHa: 0, gullyM: 0, deepestM: 0, widestM: 0 }
    expect(waterAnswer(water, 36, coarse).assumes).toContain('a narrow gully would not show')
  })
  it('offers a likely reserve to be taken out, wetlands with it', async () => {
    const { fetch } = server(
      {
        STREAM_NETWORKS: [stream(1, 54.0025, { GNIS_NAME: 'Test Creek' })],
        WETLANDS: [{ geometry: box(-122.5, 54, -122.498, 54.001), properties: { WATERBODY_POLY_ID: 9, AREA_HA: 6 } }],
      },
      { 1: 3 },
    )
    const water = await readWater(block, fetch)
    expect(water.bodies.map((b) => b.class).sort()).toEqual(['S3', 'W1'])
    // The wetland lies in the corner, 131 by 111 m, with 10 m round it.
    expect(water.reserveHa).toBeCloseTo((655 * 43 + 141 * 121) / 10_000, 1)
    expect(water.reserve).toBeDefined()
    const answer = waterAnswer(water, 36)
    expect(answer).toMatchObject({ verdict: 'settle', closed: [RESERVES] })
    expect(answer.words).toContain('likely in a reserve')
    expect(await readReserves(block, fetch)).toHaveLength(2)
  })
  it('still finds the water when the widths cannot be read, and says so', async () => {
    const water = await readWater(block, server({ STREAM_NETWORKS: [stream(1, 54.0025)] }).fetch)
    expect(water).toMatchObject({ noWidths: true, reserveHa: 0 })
    expect(water.bodies[0].class).toBeUndefined()
    const { verdict, words, assumes } = waterAnswer(water, 36)
    expect(verdict).toBe('settle')
    expect(words).toMatch(/could be in a reserve, depending on how wide/)
    expect(assumes).toContain('widths could not be read')
  })
  it('leaves out water too far to keep anything, and never says there are no streams on the ground', async () => {
    const water = await readWater(block, server({ STREAM_NETWORKS: [stream(1, 54.0065)] }, { 1: 0.5 }).fetch)
    expect(water.bodies).toEqual([])
    expect(waterAnswer(water, 36)).toMatchObject({ verdict: 'meets', assumes: expect.stringContaining('missing') })
  })
  it('sends a box and no name', async () => {
    const { fetch, asked } = server({ STREAM_NETWORKS: [stream(1, 54.0025)] }, { 1: 1 })
    await readWater(block, fetch)
    expect(asked.join(' ')).not.toMatch(/-122\.50000|54\.00500/)
  })
})

describe('proposed old growth deferrals', () => {
  it('counts each kind, overlaps once, and what has been field checked', async () => {
    const row = (geometry: GeoJSON.Polygon, properties = {}): Row => ({ geometry, properties: { OBJECTID: 1, ...properties } }) // prettier-ignore
    const half = box(-122.5, 54, -122.495, 54.005)
    const { fetch } = server({
      OGSR_PRIORITY: [row(half), row(half, { ANCIENT_FOREST_IND: 'Y', FIELD_VERIFIED_IND: 'Y' })],
    })
    const found = await readDeferrals(block, fetch)
    expect(found.ha).toBeCloseTo(18.2, 0)
    expect(found.checkedHa).toBeCloseTo(found.ha, 3)
    expect(found.kinds.map((k) => k.what).sort()).toEqual(['ancient forest', 'big-treed old growth'])
    expect(await readDeferralShapes(block, fetch)).toHaveLength(2)
    expect(DEFERRALS).toBe('old-growth-deferrals')
  })
})

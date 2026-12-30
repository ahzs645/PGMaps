import Pbf from 'pbf'
import { afterEach, expect, it, vi } from 'vitest'
import type { CityPoint } from './types'
import { cityVector, parseCityVector } from './vector'

// A tile centre just north and east of the prime meridian/equator.
const centre = { name: 'Square', lat: (Math.atan(Math.sinh(Math.PI / 16384)) * 180) / Math.PI, lng: 180 / 16384 }
type Shape = [paths: CityPoint[][], tags: Record<string, number | boolean | string>]
const box = (left: number, top: number, right: number, bottom: number): CityPoint[] => [
  [left, top],
  [right, top],
  [right, bottom],
  [left, bottom],
]

// Exercise the actual protobuf, ring grouping, coordinate inversion and
// buffered seam handling without shipping a third-party tile fixture.
function tile(layers: Record<string, Shape[]>) {
  const pbf = new Pbf()
  for (const [name, features] of Object.entries(layers)) {
    const polygon = name !== 'transportation'
    pbf.writeMessage(
      3,
      (_, layer) => {
        layer.writeVarintField(15, 2)
        layer.writeStringField(1, name)
        layer.writeVarintField(5, 4096)
        let index = 0
        for (const [paths, properties] of features) {
          const tags: number[] = []
          for (const [key, value] of Object.entries(properties)) {
            tags.push(index, index)
            index++
            layer.writeStringField(3, key)
            layer.writeMessage(
              4,
              (_, p) => {
                if (typeof value === 'string') p.writeStringField(1, value)
                else if (typeof value === 'boolean') p.writeBooleanField(7, value)
                else p.writeDoubleField(3, value)
              },
              null,
            )
          }
          const commands: number[] = []
          let x = 0,
            y = 0
          const zig = (value: number) => (value < 0 ? -2 * value - 1 : 2 * value)
          for (const path of paths) {
            path.forEach(([a, b], i) => {
              if (i === 0) commands.push(9)
              if (i === 1) commands.push((path.length - 1) * 8 + 2)
              commands.push(zig(a - x), zig(b - y))
              x = a
              y = b
            })
            if (polygon) commands.push(15)
          }
          layer.writeMessage(
            2,
            (_, f) => {
              f.writeVarintField(1, 1)
              f.writePackedVarint(2, tags)
              f.writeVarintField(3, polygon ? 3 : 2)
              f.writePackedVarint(4, commands)
            },
            null,
          )
        }
      },
      null,
    )
  }
  return pbf.finish()
}
const decode = (layers: Record<string, Shape[]>) => parseCityVector(centre, [{ x: 8192, y: 8191, data: tile(layers) }])
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('preserves distinct components, courtyards, heights and raised parts within a shared feature', () => {
  const { buildings, credit } = decode({
    building: [
      [
        [box(1800, 1800, 1900, 1900), box(1820, 1820, 1880, 1880).reverse(), box(2000, 2000, 2100, 2100)],
        { render_height: 34, render_min_height: 12 },
      ],
      [[box(2110, 2110, 2210, 2210)], { render_height: 8 }],
      [[box(2230, 2110, 2300, 2210)], {}],
      [[box(2340, 2110, 2400, 2210)], { height: 15, name: 'Hall' }],
      [[box(2110, 2110, 2210, 2210)], { hide_3d: true, render_height: 55 }],
      [[box(2000, 2000, 2100, 2100)], { render_height: 8, render_min_height: 9 }],
      [[box(10, 10, 100, 100)], { render_height: 20 }],
    ],
  })
  expect(buildings).toHaveLength(5)
  expect(buildings[0]).toMatchObject({ height: 34, baseHeight: 12, estimated: false })
  expect(buildings[0].rings).toHaveLength(2)
  expect(buildings[0].rings[0][0][0]).toBeLessThan(0)
  expect(buildings[0].rings[0][0][1]).toBeGreaterThan(0)
  expect(buildings[1].rings).toHaveLength(1)
  expect(buildings[2]).toMatchObject({ height: 8, estimated: true })
  expect(buildings[3]).toMatchObject({ height: 5, estimated: true })
  expect(buildings[4]).toMatchObject({ height: 15, name: 'Hall', estimated: false })
  expect(credit).toContain('OpenStreetMap contributors (ODbL)')
})

it('uses a mapped podium only if it covers an unsupported tower and matches its base', () => {
  const outline: Shape = [[box(1700, 1700, 2300, 2300)], { render_height: 15, hide_3d: true }]
  const tower: Shape = [[box(2000, 2000, 2200, 2200)], { render_height: 51, render_min_height: 14 }]
  expect(decode({ building: [outline, tower] }).buildings.map((b) => b.height)).toEqual([51, 15])
  const other: Shape = [[box(1900, 1900, 2200, 2200)], { render_height: 14 }]
  expect(decode({ building: [outline, tower, other] }).buildings.map((b) => b.height)).toEqual([51, 14])
  const off: Shape = [[box(2170, 2170, 2300, 2300)], outline[1]]
  expect(decode({ building: [off, tower] }).buildings.map((b) => b.height)).toEqual([51])
  expect(decode({ building: [[outline[0], { hide_3d: true, render_height: 51 }], tower] }).buildings).toHaveLength(1)
})

it('clips real path segments and polygons to the square and excludes tunnels, pools and intermittent water', () => {
  const region = box(0, 0, 4096, 4096)
  const { roads, water, parks } = decode({
    transportation: [
      [
        [
          [
            [0, 1900],
            [3600, 1900],
            [3600, 2250],
            [0, 2250],
          ],
        ],
        { class: 'primary' },
      ],
      [
        [
          [
            [3600, 1900],
            [0, 1900],
          ],
        ],
        { class: 'primary' },
      ],
      [
        [
          [
            [0, 2100],
            [4096, 2100],
          ],
        ],
        { class: 'primary', brunnel: 'tunnel' },
      ],
      [
        [
          [
            [0, 2120],
            [4096, 2120],
          ],
        ],
        { class: 'rail' },
      ],
    ],
    water: [
      [[region], { class: 'swimming_pool' }],
      [[region], { class: 'pond', intermittent: 1 }],
      [[box(0, 0, 2048, 4096)], { class: 'river' }],
    ],
    landcover: [[[box(2048, 0, 4096, 4096)], { class: 'wood' }]],
    landuse: [[[region], { class: 'commercial' }]],
    park: [[[box(2100, 1400, 2500, 2000)], { class: 'nature_reserve' }]],
  })
  expect(roads.map((r) => r.points.map((p) => p[0]))).toEqual([
    [-500, 500],
    [500, -500],
  ])
  expect(water).toHaveLength(1)
  expect(parks).toHaveLength(1)
  expect(water[0][0]).toEqual([
    [-500, -500],
    [0, -500],
    [0, 500],
    [-500, 500],
    [-500, -500],
  ])
  expect(parks[0][0]).toEqual([
    [0, -500],
    [500, -500],
    [500, 500],
    [0, 500],
    [0, -500],
  ])
})

it.each([0, 180, -180])('joins a buffered footprint at longitude %s including the date line', (lng) => {
  const payload = (x: number) =>
    tile({
      building: [[[box(x - 35, 1900, x + 35, 2100)], { render_height: 18 }]],
      transportation: [
        [
          [
            [
              [x, 1900],
              [x, 2100],
            ],
          ],
          { class: 'minor' },
        ],
      ],
    })
  const west = { x: lng === 0 ? 8191 : 16383, y: 8191, data: payload(4096) }
  const east = { x: lng === 0 ? 8192 : 0, y: 8191, data: payload(0) }
  const { buildings, roads } = parseCityVector({ ...centre, lng }, [east, west])
  expect(buildings).toHaveLength(1)
  expect(buildings[0].rings[0]).toHaveLength(5)
  const xs = buildings[0].rings[0].map((p) => p[0])
  expect(Math.min(...xs)).toBeCloseTo(-20.88, 1)
  expect(Math.max(...xs)).toBeCloseTo(20.88, 1)
  expect(roads).toHaveLength(1)
  expect(() => parseCityVector({ ...centre, lng }, [east])).toThrow(/incomplete/)
})

it('discovers the live revision once and permits a pinned, deterministic preset', async () => {
  const url = 'https://tiles.openfreemap.org/planet'
  const fake = vi.fn(async (request: string) =>
    request === url
      ? Response.json({ tiles: [url + '/current/{z}/{x}/{y}.pbf'], maxzoom: 14 })
      : new Response(new Uint8Array(tile({ building: [[[box(2000, 2000, 2100, 2100)], { render_height: 11 }]] }))),
  )
  vi.stubGlobal('fetch', fake)
  const signal = new AbortController().signal
  const live = await cityVector(centre, signal)
  expect(live.buildings).toHaveLength(1)
  expect(await cityVector(centre, signal, '20261227_080001_pt')).toEqual(live)
  expect(fake.mock.calls.map(([request]) => request)).toEqual([
    url,
    url + '/current/14/8192/8191.pbf',
    url + '/20261227_080001_pt/14/8192/8191.pbf',
  ])
})

it('aborts sibling fetches on a missing tile and rejects invalid, oversized or cancelled requests', async () => {
  const abort = new AbortController()
  abort.abort()
  const fake = vi.fn(async (_url: string, _options: RequestInit) => new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fake)
  await expect(cityVector(centre, abort.signal)).rejects.toMatchObject({ name: 'AbortError' })
  const signal = new AbortController().signal
  await expect(cityVector({ ...centre, lat: 86 }, signal)).rejects.toThrow(/Web Mercator/)
  await expect(cityVector(centre, signal, '../wrong')).rejects.toThrow(/release/)
  expect(fake).not.toHaveBeenCalled()
  await expect(cityVector({ ...centre, lng: 0, lat: 0 }, signal, 'pinned')).rejects.toThrow(/HTTP 503/)
  expect(fake).toHaveBeenCalledTimes(4)
  expect(fake.mock.calls.every(([, options]) => options.signal?.aborted)).toBe(true)
  fake.mockResolvedValue(new Response(null, { headers: { 'Content-Length': String(5 * 1024 * 1024) } }))
  await expect(cityVector(centre, signal, 'pinned')).rejects.toThrow(/detail limit/)
})

it('lets a new browser selection interrupt a decode after tile download', async () => {
  const body = new Uint8Array(tile({ building: [[[box(1800, 1800, 2000, 2000)], { render_height: 64 }]] }))
  const controller = new AbortController()
  const fake = vi.fn(async () => new Response(body))
  vi.stubGlobal('fetch', fake)
  vi.stubGlobal('window', {})
  let tick = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (tick += 12))
  const pending = cityVector(centre, controller.signal, 'pinned')
  setTimeout(() => controller.abort(), 0)
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(fake).toHaveBeenCalledTimes(1)
  expect(tick).toBeGreaterThan(12)
})

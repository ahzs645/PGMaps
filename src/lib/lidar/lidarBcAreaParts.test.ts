import { describe, expect, it } from 'vitest'
import type { MultiPolygon } from 'geojson'
import { productById } from './bcLidarIndex'
import {
  AREA_MAX_PARTS,
  AREA_MAX_TILES,
  AREA_PAGE,
  AREA_PART_LANES,
  areaParts,
  areaTilesRequest,
  hullRing,
  parseAreaTiles,
  readProductTiles,
  type ProductTiles,
  type TileOutline,
} from './lidarBcArea'

const square = (x: number) => [
  [
    [x, 54],
    [x + 0.01, 54],
    [x + 0.01, 54.01],
    [x, 54.01],
    [x, 54],
  ],
]
const area = (parts: number): MultiPolygon => ({
  type: 'MultiPolygon',
  coordinates: Array.from({ length: parts }, (_, i) => square(-122 + i * 0.02)),
})

const outline = (id: number): TileOutline => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: square(0) },
  properties: { OBJECTID: id, maptile: `t${id}`, year: 2024, oper_name: 'Test', s3Url: 'https://example/x.laz' },
})

/**
 * A stand-in for the index: part `i` lists the tiles `ids(i)`, paged as the service pages them. It
 * answers after a delay that differs by part, so parts read side by side finish out of order.
 */
function service(ids: (part: number) => number[]) {
  const rings = new globalThis.Map<string, number>()
  let inFlight = 0
  let most = 0
  let requests = 0
  const fetcher = (async (_url: string, init: { body: URLSearchParams }) => {
    const ring = JSON.parse(init.body.get('geometry')!).rings[0]
    const part = rings.get(JSON.stringify(ring))!
    const offset = Number(init.body.get('resultOffset'))
    requests++
    inFlight++
    most = Math.max(most, inFlight)
    await new Promise((resolve) => setTimeout(resolve, (part * 7) % 5))
    inFlight--
    const all = ids(part)
    const page = all.slice(offset, offset + AREA_PAGE)
    return Response.json({
      type: 'FeatureCollection',
      features: page.map(outline),
      properties: { exceededTransferLimit: offset + AREA_PAGE < all.length },
    })
  }) as unknown as typeof fetch
  return {
    fetcher,
    know: (shape: MultiPolygon) => areaParts(shape).forEach((part, i) => rings.set(JSON.stringify(hullRing(part)), i)),
    stats: () => ({ most, requests }),
  }
}

/** The read as it was before 11 December 2026: one part after another. */
async function oneAtATime(shape: MultiPolygon, fetcher: typeof fetch): Promise<ProductTiles> {
  const product = productById('pointcloud')!
  const byId = new globalThis.Map<number, TileOutline>()
  let truncated = false
  for (const part of areaParts(shape)) {
    const ring = hullRing(part)
    for (let offset = 0; ; offset += AREA_PAGE) {
      const { url, body } = areaTilesRequest(product, ring, offset)
      const response = await fetcher(url, { method: 'POST', body } as RequestInit)
      const page = parseAreaTiles(await response.json())
      for (const tile of page.tiles) byId.set(Number(tile.properties.OBJECTID), tile)
      if (byId.size >= AREA_MAX_TILES) {
        truncated = page.more || byId.size > AREA_MAX_TILES
        break
      }
      if (!page.more || !page.tiles.length) break
    }
    if (truncated) break
  }
  const tiles = [...byId.values()].sort((a, b) => a.properties.OBJECTID - b.properties.OBJECTID)
  return { productId: 'pointcloud', tiles: tiles.slice(0, AREA_MAX_TILES), truncated }
}

const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i)

async function both(parts: number, ids: (part: number) => number[]) {
  const shape = area(parts)
  const before = service(ids)
  before.know(shape)
  const after = service(ids)
  after.know(shape)
  const expected = await oneAtATime(shape, before.fetcher)
  const actual = await readProductTiles(productById('pointcloud')!, shape, after.fetcher)
  const ids_ = (r: ProductTiles) => r.tiles.map((t) => t.properties.OBJECTID)
  return { expected, actual, ids: { expected: ids_(expected), actual: ids_(actual) }, stats: after.stats() }
}

describe('reading an area’s parts side by side', () => {
  it('lists the same tiles as reading them one after another, a few parts at a time', async () => {
    // Neighbouring parts share tiles; some parts list none.
    const { expected, actual, ids, stats } = await both(AREA_MAX_PARTS, (part) =>
      part % 5 === 0 ? [] : range(part * 10, 15),
    )
    expect(ids.actual).toEqual(ids.expected)
    expect(actual.truncated).toBe(expected.truncated)
    expect(actual.truncated).toBe(false)
    expect(stats.most).toBeGreaterThan(1)
    expect(stats.most).toBeLessThanOrEqual(AREA_PART_LANES)
    expect(stats.requests).toBe(AREA_MAX_PARTS)
  })

  it('pages through a part the service lists in several pages', async () => {
    const { expected, actual, ids } = await both(3, (part) => range(part * 10_000, part === 1 ? 4500 : 10))
    expect(ids.actual).toEqual(ids.expected)
    expect(actual.tiles).toHaveLength(4520)
    expect(actual.truncated).toBe(expected.truncated)
  })

  it('cuts the list at the same page when the parts together pass the limit', async () => {
    // Parts 0–2 hold 2,500 tiles each: the third part's second page takes the list past 6,000.
    const { expected, actual, ids } = await both(6, (part) => range(part * 2500, 2500))
    expect(ids.actual).toEqual(ids.expected)
    expect(actual.tiles).toHaveLength(AREA_MAX_TILES)
    expect(actual.truncated).toBe(true)
    expect(actual.truncated).toBe(expected.truncated)
  })

  it('cuts within one large part the same way', async () => {
    const { expected, actual, ids } = await both(2, (part) => range(part * 100_000, part === 0 ? 9000 : 50))
    expect(ids.actual).toEqual(ids.expected)
    expect(actual.truncated).toBe(expected.truncated)
  })

  it('refuses an area of more parts than it reads', async () => {
    await expect(
      readProductTiles(productById('pointcloud')!, area(AREA_MAX_PARTS + 1), service(() => []).fetcher),
    ).rejects.toThrow(`at most ${AREA_MAX_PARTS} polygons`)
  })

  it('stops starting parts once one fails, and passes the failure on', async () => {
    let asked = 0
    const fetcher = (async () => {
      asked++
      throw new DOMException('The read was cancelled.', 'AbortError')
    }) as unknown as typeof fetch
    await expect(readProductTiles(productById('pointcloud')!, area(20), fetcher)).rejects.toThrow('cancelled')
    expect(asked).toBeLessThanOrEqual(AREA_PART_LANES)
  })
})

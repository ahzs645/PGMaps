import { describe, expect, it, vi } from 'vitest'
import {
  AVALANCHE_AREAS_URL,
  AVALANCHE_PRODUCTS_URL,
  avalancheOffer,
  loadAvalancheRegions,
  offersAvalanche,
  readAvalancheRegions,
  regionPoints,
  withAvalancheDefault,
} from './avalancheOffer'
import { avalancheSamplePoints } from './snapshots'
import type { PackSelector } from './model'

const square = (w: number, s: number, e: number, n: number) => [
  [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ],
]

// Two regions: Glacier (a square around Rogers Pass) and a North Columbia multipolygon with a hole.
const areas = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'glacier',
      properties: {},
      geometry: { type: 'Polygon', coordinates: square(-117.8, 51.1, -117.3, 51.5) },
    },
    {
      type: 'Feature',
      id: 'north-columbia',
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [...square(-119, 51.5, -118, 52.5), square(-118.6, 51.9, -118.4, 52.1)[0]],
          square(-120, 53, -119.5, 53.5),
        ],
      },
    },
    {
      type: 'Feature',
      id: 'no-product',
      properties: {},
      geometry: { type: 'Polygon', coordinates: square(-125, 49, -124, 50) },
    },
  ],
}
const products = [
  { area: { id: 'glacier' }, report: { title: 'Glacier', validUntil: '2026-12-20T23:00:00.000Z' } },
  { area: { id: 'north-columbia' }, report: { title: 'North Columbia', validUntil: '2026-12-18T23:00:00Z' } },
  // A later product for the same area wins.
  { area: { id: 'north-columbia' }, report: { title: 'North Columbia', validUntil: '2026-12-20T23:00:00Z' } },
  { area: { id: 'glacier' }, report: { validUntil: 'soon' } },
  'junk',
]
const regions = readAvalancheRegions(areas, products)
const now = new Date('2026-12-19T19:00:00Z')
const bounds = (w: number, s: number, e: number, n: number): PackSelector => ({ kind: 'bounds', bounds: [w, s, e, n] })

describe('the avalanche offer', () => {
  it('joins areas to their latest product', () => {
    expect(regions.map((r) => [r.id, r.validUntil])).toEqual([
      ['glacier', '2026-12-20T23:00:00.000Z'],
      ['north-columbia', '2026-12-20T23:00:00Z'],
      ['no-product', null],
    ])
    expect(regions[1].bounds).toEqual([-120, 51.5, -118, 53.5])
  })

  it('offers it only where the area overlaps a region with a current forecast', () => {
    // Rogers Pass, inside Glacier.
    expect(avalancheOffer(regions, bounds(-117.55, 51.28, -117.45, 51.33), now).regions.map((r) => r.id)).toEqual([
      'glacier',
    ])
    // Prince George: no region.
    expect(offersAvalanche(avalancheOffer(regions, bounds(-122.85, 53.85, -122.7, 53.97), now))).toBe(false)
    // A region with no product.
    expect(offersAvalanche(avalancheOffer(regions, bounds(-124.6, 49.4, -124.4, 49.6), now))).toBe(false)
    // An area larger than the region, holding it whole: no vertex of the area is inside, the region's are.
    expect(offersAvalanche(avalancheOffer(regions, bounds(-118, 51, -117, 52), now))).toBe(true)
    // Crossing an edge with no vertex of either inside the other.
    expect(offersAvalanche(avalancheOffer(regions, bounds(-117.9, 51.2, -117.2, 51.3), now))).toBe(true)
  })

  it('treats a hole and the bounding box gap as outside', () => {
    // Inside the North Columbia hole.
    expect(offersAvalanche(avalancheOffer(regions, bounds(-118.55, 51.95, -118.45, 52.05), now))).toBe(false)
    // Between the two parts of the multipolygon, inside its bounds.
    expect(offersAvalanche(avalancheOffer(regions, bounds(-119.4, 52.7, -119.1, 52.9), now))).toBe(false)
    // The second part.
    expect(offersAvalanche(avalancheOffer(regions, bounds(-119.8, 53.2, -119.7, 53.3), now))).toBe(true)
  })

  it('reads a corridor by its outline', () => {
    const corridor: PackSelector = {
      kind: 'corridor',
      line: [
        [-117.9, 51.05],
        [-117.6, 51.05],
      ],
      bufferMetres: 2000,
    }
    // The line runs 5.6 km south of Glacier: neither 2 km nor 5 km each side reaches it; 1.1 km south, 2 km does.
    expect(offersAvalanche(avalancheOffer(regions, corridor, now))).toBe(false)
    expect(offersAvalanche(avalancheOffer(regions, { ...corridor, bufferMetres: 5000 }, now))).toBe(false)
    expect(
      offersAvalanche(
        avalancheOffer(
          regions,
          {
            ...corridor,
            line: [
              [-117.9, 51.09],
              [-117.6, 51.09],
            ],
          },
          now,
        ),
      ),
    ).toBe(true)
  })

  it('drops a forecast once its valid-until has passed', () => {
    const rogers = bounds(-117.55, 51.28, -117.45, 51.33)
    expect(offersAvalanche(avalancheOffer(regions, rogers, new Date('2026-12-20T22:59:00Z')))).toBe(true)
    expect(offersAvalanche(avalancheOffer(regions, rogers, new Date('2026-12-20T23:00:00Z')))).toBe(false)
  })

  it('defaults the option on where offered, keeps an explicit off, and leaves it out elsewhere', () => {
    const offer = avalancheOffer(regions, bounds(-117.55, 51.28, -117.45, 51.33), now)
    expect(withAvalancheDefault({ elevation: true }, offer)).toEqual({ elevation: true, avalanche: true })
    expect(withAvalancheDefault({ avalanche: false }, offer)).toEqual({ avalanche: false })
    expect(withAvalancheDefault({ avalanche: true }, { regions: [] })).toEqual({ avalanche: false })
    expect(withAvalancheDefault({ weather: true }, null)).toEqual({ weather: true, avalanche: false })
  })
})

describe('reading the regions', () => {
  it('reads both payloads', async () => {
    const getJson = vi.fn(async (url: string) => (url === AVALANCHE_AREAS_URL ? areas : products))
    expect((await loadAvalancheRegions(getJson))?.length).toBe(3)
    expect(getJson.mock.calls.map((c) => c[0]).sort()).toEqual([AVALANCHE_AREAS_URL, AVALANCHE_PRODUCTS_URL].sort())
  })

  it('gives null on a failure, a bad payload or a timeout', async () => {
    expect(await loadAvalancheRegions(async () => Promise.reject(Error('offline')))).toBeNull()
    expect(await loadAvalancheRegions(async () => ({ type: 'nope' }))).toBeNull()
    vi.useFakeTimers()
    try {
      const never = loadAvalancheRegions(() => new Promise(() => {}), undefined, 50)
      vi.advanceTimersByTime(60)
      expect(await never).toBeNull()
    } finally {
      vi.useRealTimers()
    }
    const controller = new AbortController()
    const aborted = loadAvalancheRegions(() => new Promise(() => {}), controller.signal)
    controller.abort()
    expect(await aborted).toBeNull()
  })
})

describe('the points a download asks about', () => {
  const inside = ([x, y]: readonly number[], [w, s, e, n]: readonly number[]) => x > w && x < e && y > s && y < n

  it('finds a point inside a region the area only grazes, where the centre and corners all miss it', () => {
    // Overlaps Glacier only in its south-west corner, -117.8..-117.75 by 51.1..51.15.
    const selector = bounds(-118.5, 50.5, -117.75, 51.15)
    const corner = [-117.8, 51.1, -117.75, 51.15]
    expect(avalancheSamplePoints([-118.5, 50.5, -117.75, 51.15]).some((p) => inside(p, corner))).toBe(false)
    const points = regionPoints(regions, selector)
    expect(points).toHaveLength(1)
    expect(points[0]).toHaveLength(2)
    expect(inside(points[0], corner)).toBe(true)
    // The offer and the download agree.
    expect(avalancheOffer(regions, selector, now).regions.map((r) => r.id)).toEqual(['glacier'])
  })

  it('gives one point per overlapped region, never a point in a hole', () => {
    const points = regionPoints(regions, bounds(-120.5, 50.5, -117, 54))
    expect(points).toHaveLength(2) // Glacier and North Columbia; the third region lies west of the area
    const hole = [-118.6, 51.9, -118.4, 52.1]
    expect(points.some((p) => inside(p, hole))).toBe(false)
    expect(regionPoints(regions, bounds(-122.85, 53.85, -122.7, 53.97))).toEqual([])
  })
})

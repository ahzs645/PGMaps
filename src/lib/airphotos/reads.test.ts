import { describe, expect, it } from 'vitest'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { CENTROIDS_LAYER, parseStacItem, reachForScale, readFrames, readPlacedThumbnails } from './reads'

const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body })

describe('reading the province’s frames', () => {
  it('reaches as far as the widest frame’s corner', () => {
    expect(reachForScale(40_000)).toBeCloseTo((Math.SQRT2 * 9 * 40_000 * 0.0254) / 2, 6)
  })

  it('asks DataBC for the frames round the place, only the listed fields, paged by AIRP_ID', async () => {
    const bodies: URLSearchParams[] = []
    const fetch = async (_url: string, init?: { body?: string }) => {
      bodies.push(new URLSearchParams(init?.body))
      return json({
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-122.75, 53.92] },
            properties: {
              AIRP_ID: 5,
              PHOTO_DATE: '1977-08-01Z',
              SCALE: '1:15000',
              MEDIA: 'Film - BW',
              FILM_ROLL: 'bcx',
            },
          },
        ],
      })
    }
    const read = await readFrames({ fetch, points: [[-122.75, 53.92]], maxScale: 20_000 })
    expect(read.frames.map((f) => f.id)).toEqual([5])
    expect(read.truncated).toBe(false)
    const body = bodies[0]
    expect(body.get('typeNames')).toBe(CENTROIDS_LAYER)
    expect(body.get('sortBy')).toBe('AIRP_ID')
    expect(body.get('propertyName')).toContain('THUMBNAIL_IMAGE_URL')
    expect(body.get('propertyName')).not.toContain('OPERATION_TAG')
    // The box reaches about 3.2 km from the point every way, in BC Albers.
    const ring = /POLYGON\(\((.*?)\)\)/
      .exec(body.get('CQL_FILTER')!)![1]
      .split(',')
      .map((p) => p.split(' ').map(Number))
    const xs = ring.map(([lon, lat]) => lngLatToAlbers(lon, lat)[0])
    const [cx] = lngLatToAlbers(-122.75, 53.92)
    expect(Math.max(...xs) - cx).toBeCloseTo(Math.ceil(reachForScale(20_000)), -1)
  })
})

describe('the stac-airphoto-bc catalogue', () => {
  // A synthetic item in the catalogue's shape (BC Albers COG, 3.26 m pixels).
  const item = {
    id: '1234567',
    properties: {
      datetime: '1971-07-17T00:00:00Z',
      'proj:epsg': 3005,
      'proj:shape': [1000, 1000],
      'proj:transform': [3, 0, 963_000, 0, -3, 1_052_000],
      'airphoto:rotation': 90,
      'airphoto:rotation_source': 'measured',
    },
    assets: { thumbnail: { href: 'https://stac-airphoto-bc.s3.us-west-2.amazonaws.com/thumbs/1971/x_thumb.tif' } },
  }

  it('reads a placed thumbnail’s corners from its projection fields', () => {
    const placed = parseStacItem(item)!
    expect(placed).toMatchObject({ frameId: 1234567, date: '1971-07-17', pixelM: 3, rotation: 90 })
    const [x0, y0] = lngLatToAlbers(...placed.corners[0])
    const [x2, y2] = lngLatToAlbers(...placed.corners[2])
    expect(x0).toBeCloseTo(963_000, 3)
    expect(y0).toBeCloseTo(1_052_000, 3)
    expect(x2).toBeCloseTo(966_000, 3)
    expect(y2).toBeCloseTo(1_049_000, 3)
  })

  it('refuses an item off the catalogue’s hosts or without its projection', () => {
    expect(parseStacItem({ ...item, assets: { thumbnail: { href: 'https://evil.example/x.tif' } } })).toBeNull()
    expect(parseStacItem({ ...item, properties: { ...item.properties, 'proj:epsg': 4326 } })).toBeNull()
  })

  it('follows the API’s next link', async () => {
    const calls: string[] = []
    const fetch = async (_url: string, init?: { body?: string }) => {
      calls.push(init!.body!)
      return calls.length === 1
        ? json({ features: [item], links: [{ rel: 'next', body: { token: 'next:1' } }] })
        : json({ features: [{ ...item, id: '7' }], links: [] })
    }
    const { items } = await readPlacedThumbnails({ fetch, lon: -126.5, lat: 54.4 })
    expect(items.map((i) => i.frameId)).toEqual([1234567, 7])
    expect(JSON.parse(calls[0]).intersects).toEqual({ type: 'Point', coordinates: [-126.5, 54.4] })
    expect(JSON.parse(calls[1])).toEqual({ token: 'next:1' })
  })
})

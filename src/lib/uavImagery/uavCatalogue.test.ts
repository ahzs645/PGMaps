import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { StacItem } from '@/lib/stac/search'
import { parseUavItem, readUavCatalogue, uavDistanceKm, uavFlights, uavInBounds } from './uavCatalogue'

/** The Chilako River flight's three files as images.a11s.one listed them on 2026-12-20. */
const items = (
  JSON.parse(readFileSync(new URL('../lidar/stacCatalogue.fixture.json', import.meta.url), 'utf8')) as {
    uav: StacItem[]
  }
).uav
const PRINCE_GEORGE: [number, number] = [-122.75, 53.92]

describe('UAV imagery catalogue', () => {
  it('reads each file with its kind, UTM zone and pixel size', () => {
    const images = items.map((item) => parseUavItem(item)!)
    expect(images.map((i) => i.kind).sort()).toEqual(['dsm', 'dtm', 'orthophoto'])
    const ortho = images.find((i) => i.kind === 'orthophoto')!
    expect(ortho).toMatchObject({ date: '2024-10-05', epsg: 32610, watershedCode: 'LCHL', region: 'fraser' })
    expect(ortho.pixelM).toBeCloseTo(0.05, 3)
    expect(ortho.href).toMatch(/^https:\/\/imagery-uav-bc\.s3\.amazonaws\.com\/.*odm_orthophoto\.tif$/)
  })

  it('refuses an item without a UTM COG', () => {
    const item = items[0]
    expect(parseUavItem({ ...item, properties: { ...item.properties, 'proj:epsg': 3005 } })).toBeNull()
    expect(parseUavItem({ ...item, assets: { image: { href: 'http://insecure/x.tif' } } })).toBeNull()
  })

  it('groups a flight’s files and finds it near Prince George', () => {
    const images = items.map((item) => parseUavItem(item)!)
    const [flight] = uavFlights(images)
    expect(uavFlights(images)).toHaveLength(1)
    expect(flight.title).toBe('Chilako River')
    expect(Object.keys(flight.images).sort()).toEqual(['dsm', 'dtm', 'orthophoto'])
    expect(uavDistanceKm(images[0], PRINCE_GEORGE)).toBeGreaterThan(14)
    expect(uavDistanceKm(images[0], PRINCE_GEORGE)).toBeLessThan(18)
    expect(uavInBounds(images, [-123, 53.8, -122.9, 53.9])).toHaveLength(3)
    expect(uavInBounds(images, [-122.8, 53.9, -122.7, 54])).toHaveLength(0)
  })

  it('reads the whole collection, newest first', async () => {
    const older = { ...items[0], id: 'older', properties: { ...items[0].properties, datetime: '2020-09-04T00:00:00Z' } }
    const fetch = async () => Response.json({ features: [older, ...items], links: [] })
    const { images, truncated } = await readUavCatalogue({ fetch })
    expect(truncated).toBe(false)
    expect(images).toHaveLength(4)
    expect(images.at(-1)?.id).toBe('older')
  })
})

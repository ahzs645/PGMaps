import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { StacItem } from '@/lib/stac/search'
import {
  CATALOGUE_MAX_SPAN_DEG,
  catalogueSearchBody,
  checkCatalogueArea,
  flightDate,
  groupCatalogue,
  LIDAR_STAC_ELEVATION,
  maptileOf,
  parseElevationItem,
  parsePointCloudItem,
  searchLidarCatalogue,
} from './stacCatalogue'

/** Real answers from images.a11s.one near Prince George, 2026-12-20, trimmed (`checked` and `source` in the file). */
const fixture = JSON.parse(readFileSync(new URL('./stacCatalogue.fixture.json', import.meta.url), 'utf8')) as {
  elevation: StacItem[]
  pointcloud: StacItem[]
}
const dem = fixture.elevation.map((item) => parseElevationItem(item)!)
const clouds = fixture.pointcloud.map((item) => parsePointCloudItem(item)!)

describe('LidarBC STAC catalogue', () => {
  it('reads a 2024 DEM tile with its DSM, size, valid share and flight date', () => {
    expect(dem[0]).toMatchObject({
      delivery: '093/093g/2024',
      maptile: '093g097_4_1_1',
      date: { year: 2024, from: '2024-07-13', to: '2024-07-13' },
      epsg: 6653,
      dem: { bytes: 4_625_028 },
      validPercent: 89.33,
    })
    expect(dem[0].dsm?.href).toMatch(/\/dsm\/bc_093g097_4_1_1_.*_dsm\.tif$/)
    expect(dem[0].footprint?.type).toBe('Polygon')
  })

  it('reads a 1:20,000 sheet by its year only, and the Albers mosaic as of unknown date', () => {
    expect(dem[2]).toMatchObject({ maptile: '093g097', date: { year: 2019 }, cellM: 1, dsm: null })
    expect(dem[2].date.from).toBeUndefined()
    expect(dem[3]).toMatchObject({ delivery: 'albers 2 m', maptile: null, date: { year: null }, cellM: 2, epsg: 3005 })
  })

  it('reads point clouds with their counts, and the COPC copy where NRCan publishes one', () => {
    expect(clouds[0]).toMatchObject({
      delivery: '093/093g/2024',
      date: { year: 2024, from: '2024-07-13' },
      epsg: 3157,
      copc: null,
      lasVersion: '1.4',
      pointFormat: 6,
    })
    expect(clouds[0].points).toBeGreaterThan(1e7)
    expect(clouds[0].laz.bytes).toBeGreaterThan(1e8)
    expect(clouds[1].date).toEqual({ year: 2019 })
    expect(clouds[1].copc?.href).toMatch(/^https:\/\/canelevation-lidar-point-clouds\.s3\..*\.copc\.laz$/)
    expect(clouds[1].copc?.bytes).toBeGreaterThan(0)
  })

  it('groups tiles by delivery, newest first, with sums that say how many files they add up', () => {
    const groups = groupCatalogue(dem, clouds)
    expect(groups.map((g) => g.delivery)).toEqual(['093/093g/2024', '093/093g/2019', 'albers 2 m'])
    const [y2024, y2019, albers] = groups
    expect(y2024).toMatchObject({ year: 2024, from: '2024-07-13', to: '2024-07-13', dsmTiles: 2, copcTiles: 0 })
    expect(y2024.demBytes).toEqual({ total: 4_625_028 + 5_850_015, known: 2, of: 2 })
    expect(y2024.partialTiles).toBe(2)
    expect(y2019).toMatchObject({ year: 2019, copcTiles: 1, dsmTiles: 0, partialTiles: 0 })
    expect(y2019.from).toBeUndefined()
    expect(albers).toMatchObject({ year: null, cellsM: [2], pointclouds: [] })
  })

  it('reads dates from file names only when they match the delivery year', () => {
    expect(flightDate('https://x/bc_082e_20190812_20190815.laz', '082/082e/2019', {})).toEqual({
      year: 2019,
      from: '2019-08-12',
      to: '2019-08-15',
    })
    expect(flightDate('https://x/bc_082e_20180812_20180815.laz', '082/082e/2019', {})).toEqual({ year: 2019 })
    expect(flightDate('https://x/a.tif', null, { datetime: '2016-01-01T00:00:00Z' })).toEqual({ year: 2016 })
    expect(maptileOf('https://x/bc_092g025_1_1_1_xyes_8_utm10_2016.laz')).toBe('092g025_1_1_1')
    expect(maptileOf('https://x/dem_121_100.tif')).toBeNull()
  })

  it('refuses an area wider than a block and its surroundings', () => {
    expect(checkCatalogueArea({ bbox: [-122.8, 53.9, -122.7, 53.95] })).toBeNull()
    expect(checkCatalogueArea({ bbox: [-123, 53.9, -122.7, 53.95] })).toMatch(String(CATALOGUE_MAX_SPAN_DEG))
    expect(checkCatalogueArea({ bbox: [-122.7, 53.9, -122.8, 53.95] })).toBe('Choose an area to search.')
  })

  it('asks for a drawn block by its shape, and leaves the big fields out', () => {
    const shape = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-122.8, 53.9],
          [-122.7, 53.9],
          [-122.7, 53.95],
          [-122.8, 53.9],
        ],
      ],
    }
    const body = catalogueSearchBody(LIDAR_STAC_ELEVATION, { bbox: [-122.8, 53.9, -122.7, 53.95], shape })
    expect(body).toMatchObject({ collections: [LIDAR_STAC_ELEVATION], intersects: shape })
    expect(body).not.toHaveProperty('bbox')
    expect(body.fields.exclude).toContain('properties.pc:schemas')
  })

  it('searches both collections and groups the answer', async () => {
    const asked: string[] = []
    const fetch = async (_url: string, init?: RequestInit) => {
      const collection = JSON.parse(String(init?.body)).collections[0] as string
      asked.push(collection)
      const features = collection === LIDAR_STAC_ELEVATION ? fixture.elevation : fixture.pointcloud
      return Response.json({ type: 'FeatureCollection', features, links: [] })
    }
    const found = await searchLidarCatalogue({ bbox: [-122.8, 53.88, -122.7, 53.95] }, { fetch })
    expect(asked.sort()).toEqual(['stac-elevation-bc', 'stac-pointcloud-bc'])
    expect(found).toMatchObject({ truncated: false, elevationItems: 4, pointCloudItems: 2 })
    expect(found.acquisitions).toHaveLength(3)
    await expect(searchLidarCatalogue({ bbox: [-124, 53, -122, 54] }, { fetch })).rejects.toThrow(/Zoom in/)
  })
})

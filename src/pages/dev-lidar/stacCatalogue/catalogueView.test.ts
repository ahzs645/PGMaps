import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { YEAR_STOPS } from '@/lib/lidar/bcLidarIndex'
import { groupCatalogue, parseElevationItem, parsePointCloudItem } from '@/lib/lidar/stacCatalogue'
import type { StacItem } from '@/lib/stac/search'
import { parseUavItem, uavFlights } from '@/lib/uavImagery/uavCatalogue'
import {
  areaParam,
  bytesText,
  datesText,
  fileListText,
  footprints,
  nearestFlights,
  parseAreaParam,
  streamLink,
  yearColour,
} from './catalogueView'

const fixture = JSON.parse(
  readFileSync(new URL('../../../lib/lidar/stacCatalogue.fixture.json', import.meta.url), 'utf8'),
) as Record<'elevation' | 'pointcloud' | 'uav', StacItem[]>
const acquisitions = groupCatalogue(
  fixture.elevation.map((i) => parseElevationItem(i)!),
  fixture.pointcloud.map((i) => parsePointCloudItem(i)!),
)

describe('LiDAR catalogue view', () => {
  it('reads and writes the area a link carries', () => {
    expect(parseAreaParam(areaParam([-122.8, 53.88, -122.7, 53.95]))).toEqual([-122.8, 53.88, -122.7, 53.95])
    expect(parseAreaParam('1,2,3')).toBeNull()
    expect(parseAreaParam('-122.7,53.88,-122.8,53.95')).toBeNull()
    expect(parseAreaParam(null)).toBeNull()
  })

  it('says when a size sum covers only some files', () => {
    expect(bytesText({ total: 4_600_000_000, known: 3, of: 3 })).toBe('4.6 GB')
    expect(bytesText({ total: 4_600_000_000, known: 2, of: 3 })).toBe('4.6 GB for 2 of 3 files')
    expect(bytesText({ total: 0, known: 0, of: 3 })).toBe('size not listed')
    expect(datesText({ year: 2019 })).toBe('2019 (year only)')
    expect(datesText({ year: 2024, from: '2024-07-13', to: '2024-07-14' })).toBe('2024-07-13 to 2024-07-14')
    expect(datesText({ year: null })).toBe('date not recorded')
  })

  it('lists every file of a delivery and links a COPC into Import & data', () => {
    const lines = fileListText(acquisitions[0]).trim().split('\n')
    expect(lines).toHaveLength(2 + 2 + 1)
    expect(lines.every((line) => line.startsWith('https://nrs.objectstore.gov.bc.ca/'))).toBe(true)
    expect(streamLink('/dev/lidar/', 'https://x.test/a b.copc.laz')).toBe(
      '/dev/lidar/data/?copc=https%3A%2F%2Fx.test%2Fa%20b.copc.laz',
    )
  })

  it('draws one footprint per tile and delivery, the chosen delivery last', () => {
    const drawn = footprints(acquisitions, '093/093g/2019')
    expect(drawn.features.at(-1)?.properties).toMatchObject({ delivery: '093/093g/2019', selected: true, copc: true })
    const y2024 = drawn.features.filter((f) => f.properties.delivery === '093/093g/2024')
    // Two DEM tiles; the 2024 point cloud's tile 3_2_2 joins its DEM's footprint.
    expect(y2024).toHaveLength(2)
    expect(y2024.find((f) => f.properties.maptile === '093g097_3_2_2')?.properties).toMatchObject({
      dem: true,
      dsm: true,
      laz: true,
    })
    expect(drawn.features.find((f) => f.properties.delivery === 'albers 2 m')?.properties.year).toBe(0)
  })

  it('colours a year on the coverage ramp and lists the nearest flights', () => {
    expect(yearColour(2024, YEAR_STOPS)).toBe('#0ea5e9')
    expect(yearColour(null, YEAR_STOPS)).toBe('#94a3b8')
    const flights = uavFlights(fixture.uav.map((i) => parseUavItem(i)!))
    const [nearest] = nearestFlights(flights, [-122.75, 53.92], 3)
    expect(nearest.flight.title).toBe('Chilako River')
    expect(nearest.km).toBeGreaterThan(14)
  })
})

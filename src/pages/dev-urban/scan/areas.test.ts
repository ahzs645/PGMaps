import { describe, expect, it } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { parseCsvRecords } from '@/lib/parseCsv'
import type { LngLat, SiteBuilding, UrbanScenario } from '../types'
import { areaName, comparisonSites, readComparisonAreas } from './areas'
import { areasCsv, areasGeoJson, compareAreas } from './areaReport'

const centre: LngLat = [-122.75, 53.91]
const west = siteRectangle(centre, 100, 100)
const east = siteRectangle([-122.73, 53.91], 100, 100)
const saved = { name: 'West', site: west }
const home: SiteBuilding = {
  id: 'home',
  name: 'House',
  geometry: siteRectangle(centre, 20, 20),
  source: 'Design',
  heightM: 9,
  floors: null,
  use: 'Residential',
}
const scenario: UrbanScenario = {
  site: east,
  baseline: [home],
  proposed: [{ ...home, geometry: siteRectangle([-122.73, 53.91], 20, 20) }],
  floorHeightM: 3,
  corridor: null,
}

describe('saved study boundaries', () => {
  it('keeps older projects compatible and validates new names, shapes and limits', () => {
    expect(readComparisonAreas(undefined)).toEqual([])
    expect(readComparisonAreas([{ ...saved, name: '  West  ', metrics: 'discarded' }])).toEqual([saved])
    for (const malformed of [null, {}, [null], [{ ...saved, site: {} }], Array(7).fill(saved)]) {
      expect(() => readComparisonAreas(malformed)).toThrow()
    }
    for (const name of ['', 'Current site', '  west ', 'Line\nbreak', 'a'.repeat(49)])
      expect(() => areaName(name, [saved])).toThrow()
    expect(areaName('WEST', [saved], saved)).toBe('WEST')
  })

  it('compares boundaries independently of start vertex, winding and extra straight-edge points', () => {
    const [a, b, c, d] = west.coordinates[0]
    const reoriented: GeoJSON.Polygon = { type: 'Polygon', coordinates: [[c, b, [centre[0], a[1]], a, d, c]] }
    expect(comparisonSites([saved], reoriented)).toEqual([{ ...saved, current: true }])
    expect(() => readComparisonAreas([saved, { name: 'Other', site: reoriented }])).toThrow(/different boundary/)
    const hole = siteRectangle(centre, 20, 20)
    const courtyard = { ...west, coordinates: [...west.coordinates, ...hole.coordinates] }
    expect(comparisonSites([saved], courtyard)).toHaveLength(2)
  })
})

describe('area reports', () => {
  it('clips full inventories once per boundary and recomputes after building and floor changes', () => {
    const narrow = { name: 'Narrow', site: siteRectangle(centre, 10, 100) }
    const sites = comparisonSites([saved, narrow], east)
    const report = compareAreas({ scenario, sites })
    const values = (label: string) => report.map((area) => area.metrics.find((metric) => metric.label === label)!)
    expect(values('Buildings').map((row) => [row.existing, row.proposed, row.change])).toEqual([
      [0, 1, 1],
      [1, 0, -1],
      [1, 0, -1],
    ])
    expect(values('Footprint')[2].existing).toBeCloseTo(200)
    expect(values('Coverage')[1].existing).toBeCloseTo(0.04)
    expect(values('Records per hectare')[2].existing).toBeCloseTo(10)
    expect(values('Floor area')[1].existing).toBeCloseTo(1200)
    const changed = compareAreas({ scenario: { ...scenario, floorHeightM: 4.5, proposed: [home] }, sites })
    const floorAreas = changed.map((area) => area.metrics.find((metric) => metric.label === 'Floor area')!)
    expect(floorAreas[0].proposed).toBe(0)
    expect(floorAreas[1].existing).toBeCloseTo(800)
    expect(floorAreas[1].change).toBe(0)
  })

  it('exports every metric, preserves absent data and protects spreadsheet cells', () => {
    const name = '=SUM(1,2)'
    const sites = comparisonSites([{ name, site: west }], east)
    const report = compareAreas({ scenario: { ...scenario, baseline: [{ ...home, heightM: null }] }, sites })
    const csv = parseCsvRecords(areasCsv(report))
    expect(csv).toHaveLength(12)
    expect(csv.find((row) => row.Current === 'no' && row.Indicator === 'Floor area')).toMatchObject({
      Area: "'" + name,
      'Existing missing floors': '1',
      Existing: '',
      Proposed: '0',
      Change: '',
    })
    const features = areasGeoJson(report).features
    expect(features).toHaveLength(2)
    expect(features[0].properties?.current).toBe(true)
    expect(features[1]).toMatchObject({
      geometry: west,
      properties: {
        name,
        current: false,
        existing_missing_floors: 1,
        existing_floor_area_m2: null,
        change_floor_area_m2: null,
        proposed_buildings: 0,
      },
    })
  })
})

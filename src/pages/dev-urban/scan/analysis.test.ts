import { describe, expect, it } from 'vitest'
import { haversineKm, polygonAreaMeters } from '@pgmaps/geo-toolkit/calculations'
import { summarizeBuildings } from '@pgmaps/geo-toolkit/planning'
import { parseCsvRecords } from '@/lib/parseCsv'
import { boundsPolygon } from '../study'
import type { BBox, ContextData, StudyBuilding } from '../types'
import { createAccessLookup, farthestDistance, homeCapacity, scanContext, withinRadius } from './analysis'
import { comparisonRows, siteCsv } from './report'

const bounds: BBox = [0, 0, 0.01, 0.01]
const site = boundsPolygon(bounds)
const areaM2 = polygonAreaMeters(site)

function collection<G extends GeoJSON.Geometry>(...geometries: G[]): GeoJSON.FeatureCollection<G> {
  return {
    type: 'FeatureCollection',
    features: geometries.map((geometry) => ({ type: 'Feature', properties: {}, geometry })),
  }
}

const data: ContextData = {
  streets: collection({
    type: 'LineString',
    coordinates: [
      [-0.02, 0.005],
      [0.02, 0.005],
    ],
  }),
  cycling: collection(),
  stops: collection({ type: 'Point', coordinates: [0.011, 0.005] }),
  trees: collection({ type: 'Point', coordinates: [0.004, 0.004] }, { type: 'Point', coordinates: [0.012, 0.012] }),
  parks: collection(boundsPolygon([-0.01, -0.01, 0.005, 0.02])),
}

function footprint(changes: Partial<StudyBuilding> = {}): StudyBuilding {
  return {
    id: 'A',
    name: 'A',
    source: 'User',
    footprintM2: 350,
    geometry: site,
    heightM: 6,
    floors: null,
    use: 'Residential',
    ...changes,
  }
}

describe('site context', () => {
  it('counts points inside the study area and clips lengths and park areas at its edge', () => {
    const metrics = scanContext(site, areaM2, data, [])
    expect(metrics).toMatchObject({ trees: 1, stops: 0, cyclingM: 0 })
    expect(metrics?.streetsM).toBeCloseTo(haversineKm(0.005, 0, 0.005, 0.01) * 1000)
    expect(metrics?.parksM2).toBeCloseTo(areaM2 / 2)
  })

  it('distinguishes failed layers from zero matches and avoids local results outside the data extent', () => {
    expect(scanContext(site, areaM2, data, ['cycling', 'parks'])).toMatchObject({
      trees: 1,
      stops: 0,
      cyclingM: null,
      parksM2: null,
    })
    expect(scanContext(boundsPolygon([1, 1, 1.01, 1.01]), areaM2, data, [])).toBeNull()
  })

  it('includes stops beyond the site edge when measuring straight-line access to each building', () => {
    const distances = createAccessLookup(data, [])([footprint()]).stops!
    expect(distances.get('A')?.metres).toBeCloseTo(haversineKm(0.005, 0.005, 0.005, 0.011) * 1000)
    expect(withinRadius(distances, 600)).toBe(0)
    expect(withinRadius(distances, 700)).toBe(1)
    expect(withinRadius(createAccessLookup({ ...data, stops: collection() }, [])([footprint()]).stops, 700)).toBeNull()
    expect(withinRadius(null, 400)).toBeNull()
  })

  it('uses WGS84 centres, full edges, holes and multipart park boundaries beyond the site', () => {
    const centre = footprint({ geometry: boundsPolygon([-122.0001, 53.9999, -121.9999, 54.0001]) })
    const park = boundsPolygon([-122.01, 53.99, -121.99, 54.01])
    park.coordinates.push(boundsPolygon([-122.002, 53.995, -121.998, 54.005]).coordinates[0])
    const other = boundsPolygon([-122.04, 53.96, -122.02, 53.98])
    const parks = collection<GeoJSON.MultiPolygon>({
      type: 'MultiPolygon',
      coordinates: [park.coordinates, other.coordinates],
    })
    parks.features[0].properties = { name: 'Municipal open space' }
    const trees = collection<GeoJSON.Point>(
      { type: 'Point', coordinates: [-121.999, 54] },
      { type: 'Point', coordinates: [-121.998, 54] },
    )
    trees.features[0].properties = { name: 'Spruce' }
    const lookup = createAccessLookup({ ...data, parks, trees }, ['stops'])
    const measured = lookup([centre])
    expect(measured.stops).toBeNull()
    expect(measured.trees?.get('A')?.metres).toBeCloseTo(65.358738, 5)
    expect(measured.trees?.get('A')?.name).toBe('Spruce')
    expect(measured.parks?.get('A')?.metres).toBeCloseTo(130.717476, 5)
    expect(measured.parks?.get('A')?.name).toBe('Municipal open space')
    expect(withinRadius(measured.trees, 65.35)).toBe(0)
    expect(withinRadius(measured.trees, 65.36)).toBe(1)
    const radius = farthestDistance(measured.parks)!.metres
    expect(withinRadius(measured.parks, radius)).toBe(1)
    expect(withinRadius(measured.parks, radius - 1e-6)).toBe(0)
    const inside = footprint({ id: 'B', geometry: boundsPolygon([-122.031, 53.969, -122.029, 53.971]) })
    expect(lookup([inside]).parks?.get('B')?.metres).toBe(0)
    expect(farthestDistance(lookup([inside, centre]).parks)?.id).toBe('A')
    expect(lookup([centre]).trees?.get('A')).toBe(measured.trees?.get('A'))
  })
})

describe('scenario comparison and export', () => {
  it('compares proximity at the selected radius and keeps missing access data blank', () => {
    const baseline = [footprint()]
    const proposed = [...baseline, footprint({ id: 'B', geometry: boundsPolygon([0.008, 0.004, 0.01, 0.006]) })]
    const lookup = createAccessLookup(data, ['stops'])
    const ground = { error: 'Ground data unavailable.' }
    const csv = siteCsv({
      study: { site, bounds, areaM2, floorHeightM: 3, baseline, proposed },
      ground: { existing: ground, proposed: ground },
      existing: summarizeBuildings(baseline, areaM2, 3),
      proposed: summarizeBuildings(proposed, areaM2, 3),
      context: scanContext(site, areaM2, data, ['stops']),
      existingAccess: lookup(baseline),
      proposedAccess: lookup(proposed),
      radiusM: 500,
      grossM2PerHome: null,
    })
    const rows = parseCsvRecords(csv)
    const read = (name: string) => rows.find((row) => row.Indicator === name)!
    expect(read('Buildings near transit')).toMatchObject({ Existing: '', Proposed: '', Change: '' })
    expect(read('Buildings near mapped trees')).toMatchObject({ Existing: '1', Proposed: '1', Change: '0' })
    expect(read('Buildings near mapped trees').Method).toContain('incomplete')
    expect(read('Buildings near parks and open space')).toMatchObject({ Existing: '1', Proposed: '2', Change: '1' })
    const park = read('Farthest from parks and open space')
    expect(park.Method).toContain('Entrances and access are unverified')
    expect(park.Existing).toBe('0')
    expect(Number(park.Change)).toBeCloseTo(haversineKm(0.005, 0.009, 0.005, 0.005) * 1000)
  })

  it('keeps the housing scenario scoped to explicitly residential gross floor area', () => {
    const combined = summarizeBuildings(
      [footprint(), footprint({ use: 'Mixed use' }), footprint({ use: null })],
      1000,
      3,
    )
    expect(homeCapacity(combined, 90)).toBe(7)
    expect(homeCapacity(combined, 140)).toBe(5)
    expect(homeCapacity(combined, 0)).toBeNull()
    expect(homeCapacity(summarizeBuildings([footprint({ use: null })], 1000, 3), 90)).toBeNull()
  })

  it('omits changes between partial floor areas while retaining footprint deltas and estimated counts', () => {
    const baseline = [footprint({ heightM: null, use: 'School, library' })]
    const proposed = [...baseline, footprint({ id: 'B' })]
    const existing = summarizeBuildings(baseline, areaM2, 3)
    const next = summarizeBuildings(proposed, areaM2, 3)
    const rows = comparisonRows(existing, next)
    expect(rows.find((r) => r.label === 'Floor area')).toMatchObject({ existing: null, proposed: 700, change: null })
    expect(rows.find((r) => r.label === 'Floor area ratio')?.change).toBeNull()
    expect(rows.find((r) => r.label === 'Footprint')?.change).toBe(350)

    const csv = siteCsv({
      study: { site, bounds, areaM2, floorHeightM: 3, baseline, proposed },
      ground: {
        existing: { coveredM2: 350, repeatedM2: 0, uncoveredM2: areaM2 - 350, netCoverage: 350 / areaM2 },
        proposed: { error: 'Ground calculation timed out.' },
      },
      existing,
      proposed: next,
      context: scanContext(site, areaM2, data, ['trees']),
      existingAccess: null,
      proposedAccess: null,
      radiusM: 400,
      grossM2PerHome: null,
    })
    const report = parseCsvRecords(csv)
    const read = (indicator: string) => report.find((row) => row.Indicator === indicator)
    expect(read('Floor area')).toMatchObject({ Existing: '', Proposed: '700', Change: '' })
    expect(read('Estimated floors')?.Proposed).toBe('1')
    expect(read('Ground under footprints')).toMatchObject({ Existing: '350', Proposed: '', Change: '' })
    expect(read('Net coverage')?.Method).toContain('Ground calculation timed out.')
    expect(Number(read('Records per hectare')?.Proposed)).toBeCloseTo(20_000 / areaM2)
    expect(Number(read('Network density')?.Existing)).toBeCloseTo((haversineKm(0.005, 0, 0.005, 0.01) * 1e6) / areaM2)
    expect(read('Mapped trees')?.Existing).toBe('')
    expect(read('Transit stops')?.Existing).toBe('0')
    expect(read('Housing capacity')).toBeUndefined()
    expect(read('Footprint · School, library')?.Existing).toBe('350')
  })
})

import { fetchStudioAsset } from './testAsset'
import { geometryBounds, polygonAreaMeters } from '@pgmaps/geo-toolkit/calculations'
import { summarizeBuildings } from '@pgmaps/geo-toolkit/planning'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadModel } from '../dev-flatten/routing'
import { CIVIC_BOUNDS, loadCivic, loadContext, loadDowntown, loadRoofs, ROOF_BOUNDS } from './data'
import { scanContext } from './scan/analysis'
import { boundsPolygon, createStudy } from './study'
import type { BBox, SiteBuilding } from './types'
import { MAX_BUILDINGS, readScenario } from './validation'

afterEach(() => vi.unstubAllGlobals())

function studyExample(buildings: SiteBuilding[], bounds: BBox) {
  const scenario = readScenario({
    site: boundsPolygon(bounds),
    baseline: buildings,
    proposed: buildings,
    corridor: null,
    floorHeightM: 3,
  })
  const { baseline, areaM2, floorHeightM } = createStudy(scenario)
  return { baseline, summary: summarizeBuildings(baseline, areaM2, floorHeightM) }
}

describe('urban study examples', () => {
  it('reads one georeferenced footprint per LiDAR candidate and retains its holes and heights', async () => {
    vi.stubGlobal('fetch', fetchStudioAsset)
    const roofs = await loadRoofs()
    expect(roofs).toHaveLength(178)
    expect(new Set(roofs.map(({ id }) => id)).size).toBe(roofs.length)
    const { baseline, summary } = studyExample(roofs, ROOF_BOUNDS)
    expect(baseline.every((b) => b.source === 'PG Maps LiDAR · roof candidate' && b.floors === null)).toBe(true)
    expect(summary).toMatchObject({ count: 64, heightCount: 64, estimatedFloors: 64, knownFloors: 0, mix: null })
    expect(summary.maxHeightM).toBeCloseTo(22.58, 2)
    expect(roofs.filter(({ geometry }) => geometry.coordinates.length > 1)).toHaveLength(8)
    for (const { geometry } of roofs) {
      if (geometry.type !== 'Polygon') throw Error('Expected a roof polygon.')
      for (const ring of geometry.coordinates) expect(ring.at(-1)).toEqual(ring[0])
    }
    const roof = roofs.find(({ id }) => id === 'roof-3')!
    expect(roof).toMatchObject({ heightM: 4, floors: null, use: null })
    expect(roof.groundM).toBeCloseTo(606.37, 2)
    expect(geometryBounds(roof.geometry)?.[3]).toBeCloseTo(53.89998572, 7)
    expect(geometryBounds(roof.geometry)?.[0]).toBeCloseTo(-122.8054853, 6)
  })

  it('keeps civic asset dates distinct from absent floor and height data', async () => {
    vi.stubGlobal('fetch', fetchStudioAsset)
    const buildings = await loadCivic()
    expect(new Set(buildings.map(({ id }) => id)).size).toBe(buildings.length)
    expect(buildings.some(({ geometry }) => geometry.type === 'MultiPolygon')).toBe(true)
    expect(buildings.some(({ year }) => year === null)).toBe(true)
    const { baseline, summary } = studyExample(buildings, CIVIC_BOUNDS)
    expect(summary).toMatchObject({ count: 11, heightCount: 0, estimatedFloors: 0, missingFloors: 11, far: null })
    expect(baseline.find(({ name }) => name === 'City Hall')).toMatchObject({
      use: 'Administration',
      year: 1966,
      heightM: null,
      floors: null,
      source: 'City of Prince George · civic facility',
    })
  })

  it('gives the downtown buildings the heights Live city and Site diagram use', async () => {
    vi.stubGlobal('fetch', fetchStudioAsset)
    const buildings = await loadDowntown()
    expect(new Set(buildings.map(({ id }) => id)).size).toBe(buildings.length)
    expect(buildings.length).toBeLessThan(MAX_BUILDINGS)
    // The sheet can carry assessment years in a private copy. They never reach a project that is exported.
    expect(buildings.every((building) => !('year' in building))).toBe(true)
    const { baseline, summary } = studyExample(buildings, CIVIC_BOUNDS)
    expect(summary.count).toBeGreaterThan(70)
    expect(summary.heightCount).toBeGreaterThanOrEqual(summary.count - 1)
    expect(summary.far).toBeGreaterThan(0)
    expect(baseline.find(({ name }) => name.startsWith('Two Rivers Art Gallery'))).toMatchObject({
      heightM: 17.25,
      floors: null,
      use: 'Cultural',
      source: 'City of Prince George · building outline',
    })
    expect(buildings.some(({ use }) => use === 'General')).toBe(false)
  })

  it('can add street geometry after a routing-only visit without reloading the PG graph', async () => {
    const fetch = vi.fn(fetchStudioAsset)
    vi.stubGlobal('fetch', fetch)
    const route = await loadModel(false, 'pg')
    fetch.mockClear()
    const [context, mapped] = await Promise.all([loadContext(), loadModel(true, 'pg')])
    expect(mapped.graph).toBe(route.graph)
    expect(route.streets.features).toHaveLength(0)
    expect(context.data.streets).toBe(mapped.streets)
    expect(mapped.streets.features.some(({ properties }) => properties?.name === 'Campus Ring Road')).toBe(true)
    expect(fetch.mock.calls.some(([url]) => url.includes('flatten-pg/'))).toBe(false)
  })

  it('retains mapped edges and restores short links collapsed by polyline quantization', async () => {
    vi.stubGlobal('fetch', fetchStudioAsset)
    const { geometry, streets } = await loadModel(true, 'pg')
    expect(streets.features).toHaveLength(geometry.nEdges)
    const collapsed = streets.features.filter(({ properties }) => {
      const line = geometry.edgeCoords(properties?.id)
      return line.every((v, i) => line[i % 2] === v)
    })
    expect(collapsed).toHaveLength(7)
    for (const link of collapsed) {
      const [from, to] = link.geometry.coordinates
      expect(to).toBeDefined()
      expect(from).not.toEqual(to)
    }
  })

  it('retains city context for both examples and omits removed stops and irrelevant attributes', async () => {
    vi.stubGlobal('fetch', fetchStudioAsset)
    const { data, unavailable } = await loadContext()
    expect(unavailable).toEqual([])
    expect(data.stops.features.length).toBeGreaterThan(400)
    expect(data.stops.features.some(({ id }) => id === 200011176)).toBe(false)
    expect(data.parks.features.some(({ properties }) => properties?.name === 'Canada Games Plaza')).toBe(true)
    expect(data.cycling.features.some(({ geometry }) => geometry.type === 'MultiLineString')).toBe(true)
    expect(data.trees.features[0].properties).toHaveProperty('TreeHeight_m')
    expect(data.trees.features[0].properties).not.toHaveProperty('Image_Hyperlink')
    const campus = boundsPolygon(ROOF_BOUNDS)
    const downtown = boundsPolygon(CIVIC_BOUNDS)
    const roofs = scanContext(campus, polygonAreaMeters(campus), data, unavailable)
    const civic = scanContext(downtown, polygonAreaMeters(downtown), data, unavailable)
    expect(roofs?.streetsM).toBeGreaterThan(0)
    expect(roofs?.stops).toBeGreaterThan(0)
    expect(roofs?.trees).toBe(0)
    expect(civic?.streetsM).toBeGreaterThan(0)
    expect(civic?.trees).toBeGreaterThan(0)
    expect(civic?.stops).toBeGreaterThan(0)
    expect(civic?.parksM2).toBeGreaterThan(0)
    expect(civic?.cyclingM).toBeGreaterThan(0)
  })

  it('reports missing and malformed layers independently of working sources', async () => {
    vi.stubGlobal('fetch', (url: string) => {
      if (url.includes('parks_trees')) return new Response('missing', { status: 404 })
      if (url.includes('cycle_network')) return Response.json({ type: 'Point', coordinates: [0, 0] })
      return fetchStudioAsset(url)
    })
    const { data, unavailable } = await loadContext()
    expect(unavailable).toEqual(['trees', 'cycling'])
    expect(data.trees.features).toEqual([])
    expect(data.cycling.features).toEqual([])
    expect(data.stops.features.length).toBeGreaterThan(0)
    expect(data.parks.features.length).toBeGreaterThan(0)
  })
})

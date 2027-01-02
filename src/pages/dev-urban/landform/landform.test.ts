import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { writeArrayBuffer } from 'geotiff'
import { sampleElevationProfile } from '@pgmaps/geo-toolkit/grids'
import { loadTestModel } from '../../dev-flatten/testModel'
import { roadProjection } from '../../dev-forestry-roads/terrain'
import { contourGeoJson, preview, profileCsv, reliefFaces, terrainCsv, terrainImageNote, terrainObj } from './render'
import { LIDAR_BOUNDS, defaultSource, exampleSurface, fileSurface, maskSite, regionalRequest } from './sources'
import { interpolatePlots, streetSurface } from './interpolation'
import { coarseFlowNote, drainageGeoJson, flowNetwork, routePreview, traceCatchment } from './drainage'
import { CIVIC_BOUNDS, ROOF_BOUNDS } from '../data'
import type { BBox } from '../types'

const bounds: BBox = [0, 0, 0.01, 0.01]
const site: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [0.01, 0],
      [0.01, 0.01],
      [0, 0.01],
      [0, 0],
    ],
    [
      [0.0025, 0.0025],
      [0.0025, 0.0075],
      [0.0075, 0.0075],
      [0.0075, 0.0025],
      [0.0025, 0.0025],
    ],
  ],
}
const settings = { encodeImage: () => 'test-image', contourInterval: 10 }
const example = exampleSurface(bounds)
afterEach(() => vi.unstubAllGlobals())

describe('Site terrain', () => {
  it('clips a site with holes consistently across the preview, water threshold, profile and exports', () => {
    const { display, insideCells } = preview(example, { site, bounds }, { ...settings, waterLevel: 2000 })
    expect(insideCells).toBe(display.totalCells * 0.75)
    expect(display.coveredCells).toBe(insideCells)
    expect(display.submergedCells).toBe(insideCells)
    expect(display.grid.values[72 * 144 + 72]).toBeNaN()
    expect(display.pixels.water?.[(72 * 144 + 72) * 4 + 3]).toBe(0)
    const profile = sampleElevationProfile(
      maskSite(example.source, site),
      [
        [0.001, 0.005],
        [0.009, 0.005],
      ],
      5,
    )
    expect(profile.coverage).toBeCloseTo(0.375, 1)
    expect(profileCsv(example, profile)).toContain('Synthetic hillside')
    const grid = terrainCsv(example, display).split('\r\n')
    expect(grid).toHaveLength(display.totalCells + 1)
    expect(grid.filter((row) => row.endsWith(',""'))).toHaveLength(display.totalCells - insideCells)
    expect(grid[1]).toContain(`"${0.01 / 288}","${0.01 - 0.01 / 288}"`)
    const contours = JSON.parse(contourGeoJson(example, display))
    expect(contours.features[0].properties).toMatchObject({
      source_name: 'Synthetic hillside',
      source_grid_m: null,
      interval_m: 10,
    })
  })

  it('keeps gaps out of the mesh and writes true vertical heights to the indexed OBJ', () => {
    const { display } = preview({ ...example, source: { elevationAt: () => 712.25 } }, { site, bounds }, settings)
    const faces = reliefFaces(display, 'elevation')
    expect(faces.length).toBeGreaterThan(0)
    expect(faces.length).toBeLessThanOrEqual(72 * 72)
    const { width, height, dx, dy } = display.grid
    expect(
      faces.every((face) =>
        face.vertices.every(
          ({ x, y, z }) =>
            z === 712.25 &&
            (x < (width * dx) / 4 || x > width * dx * 0.75 || y < (height * dy) / 4 || y > height * dy * 0.75),
        ),
      ),
    ).toBe(true)
    const lines = terrainObj(example, display, faces).split('\n')
    const vertices = lines.filter((line) => line.startsWith('v '))
    expect(vertices.length).toBeLessThan(faces.length * 4)
    expect(vertices.every((line) => line.endsWith(' 712.25'))).toBe(true)
    expect(lines.filter((line) => line.startsWith('f '))).toHaveLength(faces.length * 2)
    expect(lines.join('')).not.toMatch(/NaN|Infinity|undefined/)
  })

  it('keeps source no-data separate from the polygon mask', () => {
    const missingWest = { ...example, source: { elevationAt: (x: number) => (x < 0.005 ? NaN : 0) } }
    const { display, insideCells } = preview(missingWest, { site, bounds }, { ...settings, waterLevel: 0 })
    expect(display.coveredCells).toBe(insideCells / 2)
    expect(display.submergedCells).toBe(insideCells / 2)
    expect(() => preview({ ...example, source: { elevationAt: () => NaN } }, { site, bounds }, settings)).toThrow(
      /No terrain samples/,
    )
  })

  it('traces only supported drainage cells and keeps holes and source gaps out of upstream area', () => {
    const ground = { ...example, source: { elevationAt: (x: number, y: number) => (x < 0.001 ? NaN : 1000 * y) } }
    const { display } = preview(ground, { site, bounds }, settings)
    const flow = routePreview(display)
    expect(flow.upstreamAt([0.005, 0.005])).toBeNull()
    expect(flow.upstreamAt([0.0001, 0.005])).toBeNull()
    expect(flow.upstreamAt([-0.02, 0])).toBeNull()
    expect(() => traceCatchment(flow, [0.005, 0.005], 0)).toThrow(/no sampled terrain/)
    const { dx, dy } = display.grid
    const position = flow.toLonLat([72.5 * dx, -35.5 * dy])
    const picked = traceCatchment(flow, position, 0)
    expect(picked.result.feature.properties).toMatchObject({
      cells: 36,
      touchesGridEdge: true,
      touchesNoData: true,
      truncated: true,
    })
    expect(flow.upstreamAt(position)).toBeCloseTo(36 * dx * dy)
    const network = flowNetwork(flow, 0.1, true)
    expect(network.streams.features.length).toBeGreaterThan(0)
    expect(network.outlets.features.length).toBe(network.basins?.features.length)
    expect(network.basins?.features.reduce((n, f) => n + f.properties.cells, 0)).toBe(display.coveredCells)
    const json = JSON.parse(drainageGeoJson(ground, flow, network, picked)) as GeoJSON.FeatureCollection
    expect(new Set(json.features.map((f) => f.properties?.role))).toEqual(
      new Set(['flow-path', 'outlet', 'watershed', 'catchment', 'pour-point']),
    )
    expect(json.features.every((f) => f.properties?.surface === 'synthetic')).toBe(true)
    expect(json.features[0].properties).toMatchObject({
      source_name: ground.name,
      preview_width_m: dx,
      preview_height_m: dy,
    })
  })

  it('identifies the source and rendered settings in the shared map image caption', () => {
    const options = {
      mode: 'hillshade' as const,
      opacity: 90,
      contours: true,
      sunAzimuth: 328,
      sunElevation: 51,
      waterLevel: 720.25,
    }
    const { display } = preview(example, { site, bounds }, { ...settings, ...options })
    const caption = terrainImageNote(example, display, options)
    expect(caption).toContain('Hillshade · Synthetic hillside')
    expect(caption).toContain('Sun 328° azimuth, 51° elevation')
    expect(caption).toContain('10 m contours')
    expect(caption).toContain('Water threshold 720.25 m')
    expect(terrainImageNote(example, display, { ...options, opacity: 0 })).toBe('Terrain hidden.')
    const long = { ...example, kind: 'geotiff' as const, name: 'A '.repeat(100), datum: 'datum\n'.repeat(50) }
    const bounded = terrainImageNote(long, display, { ...options, contours: false })
    expect(bounded.length).toBeLessThan(230)
    expect(bounded).not.toMatch(/\n|contours/)
  })

  it('starts on the 1 m tile only where it covers the whole site', () => {
    expect(defaultSource(ROOF_BOUNDS)).toBe('lidar')
    const [w, s, e, n] = LIDAR_BOUNDS
    expect(defaultSource([w, s, e, n])).toBe('lidar')
    expect(defaultSource([w, s, e, n + 0.0001])).toBe('plots')
    expect(defaultSource([e - 0.001, s, e + 0.001, n])).toBe('demo')
    expect(defaultSource(CIVIC_BOUNDS)).toBe('demo')
  })
  it('warns where flow is traced on finer cells than the ground was measured on', () => {
    expect(coarseFlowNote({ kind: 'plots', spacing: 50 }, 3.9)).toContain('every 50 m')
    expect(coarseFlowNote({ kind: 'demo', spacing: null }, 3.9)).toContain('synthetic')
    expect(coarseFlowNote({ kind: 'lidar', spacing: 1 }, 3.9)).toBe('')
    expect(coarseFlowNote({ kind: 'geotiff', spacing: 5 }, 3.9)).toBe('')
  })
  it('bounds the regional request and drops zoom for large extents', () => {
    const local = regionalRequest([-122.75, 53.91, -122.74, 53.92])
    const large = regionalRequest([-122.9, 53.8, -122.6, 53.97])
    expect(local.range.tileCount).toBeLessThanOrEqual(36)
    expect(large.range.tileCount).toBeLessThanOrEqual(36)
    expect(large.range.zoom).toBeLessThan(local.range.zoom)
    expect(large.spacing).toBeGreaterThan(local.spacing)
    expect(() => regionalRequest([-170, -50, 160, 60])).toThrow(/smaller area/)
  })

  it('reads uploaded GeoTIFF cells locally with the supplied vertical reference and native sampling', async () => {
    const bytes = writeArrayBuffer([10, 20, 30, 40], {
      width: 2,
      height: 2,
      BitsPerSample: [8],
      SampleFormat: [1],
      SamplesPerPixel: [1],
      ModelPixelScale: [1, 1, 0],
      ModelTiepoint: [0, 0, 0, 512500, 5972000, 0],
      ProjectedCSTypeGeoKey: 3157,
      GTModelTypeGeoKey: 1,
      GTRasterTypeGeoKey: 1,
    })
    const file = new File([bytes], 'site.tif')
    await expect(fileSurface(file, '')).rejects.toThrow(/vertical datum/)
    const surface = await fileSurface(file, 'CGVD2013')
    expect(surface).toMatchObject({ name: 'site.tif', spacing: 1, datum: 'CGVD2013' })
    const [x, y] = roadProjection(3157).inverse([512501, 5971999])
    expect(surface.source.elevationAt(x, y)).toBeCloseTo(25, 4)
    expect(surface.source.elevationAt(0, 0)).toBeNaN()
  })

  it('interpolates the actual 50 m UNBC ground medians only within their supported neighbourhood', async () => {
    const data = JSON.parse(await readFile(new URL('../../dev-lidar/forestry.generated.json', import.meta.url), 'utf8'))
    const source = interpolatePlots(data)
    const [w, s, e, n] = ROOF_BOUNDS
    const site: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [w, s],
          [e, s],
          [e, n],
          [w, n],
          [w, s],
        ],
      ],
    }
    const { display, insideCells } = preview(source, { site, bounds: ROOF_BOUNDS }, settings)
    expect(display.coveredCells).toBe(insideCells)
    expect(display.elevationRange[0]).toBeGreaterThan(600)
    expect(display.elevationRange[1]).toBeLessThan(820)
    const contours = JSON.parse(contourGeoJson(source, display))
    expect(contours.features.length).toBeGreaterThan(0)
    expect(contours.features[0].properties).toMatchObject({
      source_name: 'UNBC plot medians · 50 m',
      source_grid_m: 50,
    })
    const flow = routePreview(display)
    const network = flowNetwork(flow, 1, true)
    expect(network.streams.features.length).toBeGreaterThan(0)
    expect(network.outlets.features.length).toBe(network.basins?.features.length)
    expect(network.basins?.features.every((f) => f.properties.truncated)).toBe(true)
    expect(flowNetwork(flow, 0.1, false).streams.features.length).toBeGreaterThan(network.streams.features.length)
    const selected = traceCatchment(flow, [(w + e) / 2, (s + n) / 2], display.resolutionM * 2)
    expect(selected.result.snappedDistanceM).toBeLessThanOrEqual(display.resolutionM * 2)
    expect(flow.upstreamAt(selected.result.snappedCoordinate)).toBeCloseTo(
      selected.result.feature.properties.areaHa * 10000,
    )
    expect(source.source.elevationAt(-122.745, 53.913)).toBeNaN()
    expect(() => interpolatePlots({ ...data, crs: 'EPSG:4326' })).toThrow(/projection/)
  })
  it('uses bundled Prince George street heights, respecting cancellation and local coverage', async () => {
    const graph = await loadTestModel('pg', true)
    expect(graph.streets.features.length).toBeGreaterThan(0)
    const signal = new AbortController().signal
    const source = await streetSurface([-122.7515, 53.9105, -122.742, 53.9155], signal)
    expect(source.kind).toBe('streets')
    const z = source.source.elevationAt(-122.747, 53.913)
    expect(z).toBeGreaterThan(500)
    expect(z).toBeLessThan(700)
    expect(source.source.elevationAt(-122.9, 53.91)).toBeNaN()
    await expect(streetSurface(bounds, signal)).rejects.toThrow(/few nearby street elevations/)
    await expect(streetSurface(bounds, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  })
})

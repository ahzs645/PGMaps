import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cityGrid } from './grid'
import { CITY_CAPTURED, CITY_SITES, cityArchiveName, loadCity } from './sites'
import { cityTerrain } from './terrain'
import { CITY_N, CITY_SPAN, type CityLocation } from './types'
import { cityVector } from './vector'

vi.mock('./vector', () => ({ cityVector: vi.fn() }))
vi.mock('./terrain', () => ({ cityTerrain: vi.fn() }))

const folder = 'public/weather-studio/cities/'
const base = import.meta.env.BASE_URL + 'weather-studio/cities/'
const centre = Math.floor((CITY_N + 1) ** 2 / 2)
const archive = (site: CityLocation, layer: 'osm' | 'terrain' | 'municipal') =>
  JSON.parse(gunzipSync(readFileSync(folder + cityArchiveName(site, layer))).toString())
const local = (url: string) => new Response(new Uint8Array(readFileSync(folder + url.slice(base.length))))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('Dated city maps', () => {
  it.each([
    {
      index: 0,
      name: 'Vancouver',
      lat: 49.2834,
      lng: -123.1187,
      elevation: 33.779,
      nw: 26.964,
      se: 22.642,
      maximum: 201,
    },
    {
      index: 1,
      name: 'Prince George',
      lat: 53.9114,
      lng: -122.749,
      elevation: 582.077,
      nw: 580,
      se: 580.641,
      maximum: 40.5,
    },
  ])('loads the $name archives without service requests', async (expected) => {
    const location = CITY_SITES[expected.index]
    expect(location).toEqual({ name: expected.name, lat: expected.lat, lng: expected.lng })
    const get = vi.fn(local)
    vi.stubGlobal('fetch', get)
    const site = await loadCity({ ...location }, new AbortController().signal)
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      base + cityArchiveName(location, 'osm'),
      base + cityArchiveName(location, 'terrain'),
      ...(location.name === 'Prince George' ? [base + cityArchiveName(location, 'municipal')] : []),
    ])
    expect(cityVector).not.toHaveBeenCalled()
    expect(cityTerrain).not.toHaveBeenCalled()

    const { elevation } = site.terrain
    expect(elevation).toBeInstanceOf(Float32Array)
    expect(elevation).toHaveLength((CITY_N + 1) ** 2)
    expect(elevation[0]).toBeCloseTo(expected.nw, 2)
    expect(elevation[centre]).toBeCloseTo(expected.elevation, 2)
    expect(elevation[elevation.length - 1]).toBeCloseTo(expected.se, 2)
    expect(site.terrain.resolution).toBeGreaterThan(22)
    expect(site.terrain.resolution).toBeLessThan(25)
    expect(site.terrain.credit).toContain('Mapzen')
    const { buildings, roads, credit } = site.features
    expect(credit).toContain('OpenStreetMap')
    if (location.name === 'Prince George') {
      expect(credit).toContain('City of Prince George')
      expect(buildings).toHaveLength(462)
      expect(buildings.find((building) => building.name === 'Civic Centre')).toMatchObject({
        height: 14.25,
        estimated: false,
      })
    } else expect(buildings).toHaveLength(803)
    expect(roads.length).toBeGreaterThan(180)
    expect(Math.max(...buildings.map((b) => b.height))).toBe(expected.maximum)
    expect(
      buildings.every(
        ({ height, baseHeight, rings }) =>
          height > (baseHeight ?? 0) &&
          rings.length > 0 &&
          rings.every(
            (ring) =>
              ring.length >= 3 && ring.every(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) <= CITY_SPAN / 2 + 1e-5),
          ),
      ),
    ).toBe(true)
    const grid = cityGrid(site)
    expect(grid.buildings.filter((height) => height > 0).length).toBeGreaterThan(1000)
    expect(grid.elevation.every(Number.isFinite)).toBe(true)
  })

  it('keeps the ODbL derivatives separate from municipal buildings and terrain and documents each file', () => {
    const notes = readFileSync(folder + 'README.txt', 'utf8')
    const pg = CITY_SITES[1]
    const municipal = archive(pg, 'municipal')
    expect(archive(pg, 'osm').data.buildings).toEqual([])
    expect(municipal.data.buildings).toHaveLength(462)
    expect(municipal.data.roads).toBeUndefined()
    expect(municipal.licence).toContain('princegeorge.ca/')
    expect(notes).toContain(municipal.attribution)
    expect(notes).toContain(cityArchiveName(pg, 'municipal'))
    for (const site of CITY_SITES) {
      const vectors = archive(site, 'osm')
      const dem = archive(site, 'terrain')
      expect(vectors.licence).toContain('/odbl/')
      expect(vectors.data.elevation).toBeUndefined()
      expect(dem.licence).toContain('tilezen/joerd')
      expect(dem.data.buildings).toBeUndefined()
      for (const layer of ['osm', 'terrain'] as const) {
        const name = cityArchiveName(site, layer)
        expect(name).toContain(CITY_CAPTURED)
        expect(notes).toContain(name)
      }
    }
  })

  it('rejects mismatched coordinates and missing terrain without substituting live data', async () => {
    const [city, other] = CITY_SITES
    const dem = archive(other, 'terrain')
    vi.stubGlobal('fetch', (url: string) => (url.includes('.terrain.') ? Response.json(dem) : local(url)))
    await expect(loadCity(city, new AbortController().signal)).rejects.toThrow(/does not match/)
    dem.location = city
    dem.data.elevation[centre] = null
    await expect(loadCity(city, new AbortController().signal)).rejects.toThrow(/incomplete/)
    expect(cityVector).not.toHaveBeenCalled()
    expect(cityTerrain).not.toHaveBeenCalled()
  })

  it('rejects a Prince George street archive that also provides buildings', async () => {
    const pg = CITY_SITES[1]
    const streets = archive(pg, 'osm')
    streets.data.buildings = [{ height: 5 }]
    vi.stubGlobal('fetch', (url: string) => (url.includes('.osm.') ? Response.json(streets) : local(url)))
    await expect(loadCity(pg, new AbortController().signal)).rejects.toThrow(/incomplete/)
  })

  it('uses both live providers outside an exact preset and cancels the sibling on failure', async () => {
    const location = { ...CITY_SITES[0], lat: 49.2835 }
    const get = vi.fn()
    vi.stubGlobal('fetch', get)
    const terrain = { credit: 'DEM', resolution: 22, elevation: new Float32Array((CITY_N + 1) ** 2) }
    const features = { credit: 'Map', roads: [], buildings: [], parks: [], water: [] }
    vi.mocked(cityVector).mockResolvedValueOnce(features)
    vi.mocked(cityTerrain).mockResolvedValueOnce(terrain)
    const request = new AbortController()
    await expect(loadCity(location, request.signal)).resolves.toEqual({ location, features, terrain })
    vi.mocked(cityVector).mockRejectedValueOnce(new Error('Offline'))
    vi.mocked(cityTerrain).mockResolvedValueOnce(terrain)
    await expect(loadCity(location, request.signal)).rejects.toThrow('Offline')
    expect(vi.mocked(cityTerrain).mock.calls[1][1].aborted).toBe(true)
    expect(get).not.toHaveBeenCalled()
  })

  it('skips requests after cancellation or for invalid coordinates', async () => {
    const get = vi.fn()
    vi.stubGlobal('fetch', get)
    const request = new AbortController()
    await expect(loadCity({ ...CITY_SITES[0], lat: NaN }, request.signal)).rejects.toThrow(/latitude/)
    request.abort()
    await expect(loadCity(CITY_SITES[0], request.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(get).not.toHaveBeenCalled()
    expect(cityVector).not.toHaveBeenCalled()
  })
})

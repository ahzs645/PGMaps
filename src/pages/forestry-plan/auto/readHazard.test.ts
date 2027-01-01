import { expect, it } from 'vitest'
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { lieOfTheLand, readHazard } from './readHazard'

const box = (west: number, south: number, east: number, north: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]], // prettier-ignore
})
const block = box(-122.5, 54, -122.49, 54.005)
/** Ground that rises this many metres for each metre east and north. */
const plane = (east: number, north: number): ElevationSource =>
  ({ elevationAt: (lng: number, lat: number) => (lng + 122.5) * 65_430 * east + (lat - 54) * 111_195 * north }) as never

it('measures how steep the ground is and which way it faces', () => {
  const south = lieOfTheLand(block, plane(0, 0.3))
  expect(south.aspect).toBe('S')
  expect(south.slope).toBeCloseTo(30, 0)
  expect(lieOfTheLand(block, plane(0.2, 0)).aspect).toBe('W')
  expect(lieOfTheLand(block, plane(0.01, 0)).aspect).toBe('level')
})

it('reads the hazard rating and how near things are, and says what it could not read', async () => {
  const at = (layer: string, geometry: GeoJSON.Geometry) => ({ layer, features: [{ geometry, properties: {} }] })
  const layers = [
    // The community map starts about 1.1 km north of the block, so the buildings are a kilometre further.
    at('PROT_WUI', box(-122.5, 54.015, -122.49, 54.02)),
    at('GBA_TRANSMISSION', { type: 'MultiLineString', coordinates: [[[-122.52, 54.009], [-122.47, 54.009]]] }), // prettier-ignore
    { layer: 'WLS_COMMUNITY', features: [] },
  ]
  const fetch: Fetch = async (url, init) => {
    const query = new URLSearchParams(String(init?.body ?? ''))
    const features = String(url).includes('arcgis')
      ? [{ geometry: block, properties: { FIREHAZARD: 'High' } }]
      : layers.find((l) => query.get('typeNames')?.includes(l.layer))!.features
    return { ok: true, status: 200, json: async () => ({ features }) }
  }
  const failed: string[] = []
  const facts = await readHazard(block, { fetch, terrain: () => Promise.reject(Error('no terrain')) }, (why) =>
    failed.push(why),
  )
  expect(facts.risk).toMatchObject([{ rating: 'High' }])
  expect(facts.community! / 2112).toBeCloseTo(1, 1)
  expect(facts.hydro! / 445).toBeCloseTo(1, 1)
  expect(facts.watershed).toBeNull()
  expect(facts.slope).toBeUndefined()
  expect(failed).toEqual(['Terrain was unavailable, so slope and aspect were not measured.'])
})

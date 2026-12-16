import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { hitPlaces } from '@/lib/mapApps/interaction'
import { GUIDE, TRANSIT_ASSIGNMENTS_PATH } from '@/maps/pgdata/transit/network'
import { transit } from '../src/maps/local'
import type { Reader } from '../src/maps/source'
import { fieldTransit, transitZoom } from '../src/maps/transitDiagram'

function feed(file: string) {
  return JSON.parse(
    readFileSync(new URL('../../../vendor/bcdatamapper/datascrapers/transit/' + file, import.meta.url), 'utf8'),
  )
}
const reader = {
  geo: async () => feed('output/prince_george_gtfs_routes.geojson').features,
  json: async (path: string) =>
    path === TRANSIT_ASSIGNMENTS_PATH ? feed('source/bc_transit_pg_stops.geojson') : { features: [] },
} as unknown as Reader

it('renders the seven web exchanges in Field, then opens the bays at street scale', async () => {
  const places = await transit(reader)
  const saved = JSON.stringify(places)
  const network = fieldTransit(places, places)!
  const city = network.draw(transitZoom(12.58)).features
  const exchanges = city.filter((f) => f.properties?.hub)
  expect(exchanges.map((f) => f.properties?.letter).sort()).toEqual(['A', 'C', 'H', 'J', 'N', 'O', 'V'])
  const downtown = exchanges.find((f) => f.properties?.letter === 'A')!
  const bays = hitPlaces(places, network.hits([downtown]))
  expect(bays).toHaveLength(3)
  expect(bays.every((b) => b.facts?.exchange === 'Downtown')).toBe(true)
  expect(bays.some((b) => b.facts?.stop === '105002')).toBe(true)
  const routes = new Set(GUIDE.map((r) => r.id))
  const count = (features: GeoJSON.Feature[]) => new Set(features.map((f) => f.properties?.route).filter(Boolean))
  expect(count(city)).toEqual(routes)
  const local = network.draw(14).features
  expect(local.length).toBeGreaterThan(city.length)
  expect(count(local)).toEqual(routes)
  const streets = network.draw(15).features
  expect(streets.some((f) => f.properties?.hub)).toBe(false)
  expect(count(streets)).toEqual(routes)
  expect(JSON.stringify(places)).toEqual(saved)
  const restored = JSON.parse(saved)
  expect(fieldTransit(restored, restored)!.draw(12.5).features).toEqual(city)
})

it('retains the schedule IDs after filtering, and handles stop-only and older downloads', async () => {
  const places = await transit(reader)
  const visible = places.filter((p) => p.facts?.route === '55-PRG')
  const network = fieldTransit(visible, places)!
  const { features } = network.draw(12)
  expect(features.length).toBeGreaterThan(0)
  expect(features.every((f) => f.properties?.route === '55')).toBe(true)
  expect(hitPlaces(visible, network.hits([features[0]]))).toEqual(visible)
  const stops = places.filter((p) => p.facts?.stop)
  expect(fieldTransit(stops, places)).toBeUndefined()
  const old = visible.map((p) => ({ ...p, facts: { route: p.facts!.route } }))
  expect(fieldTransit(old, old)!.draw(13).features[0].properties?.route).toBe('55')
})

it('only draws stops touching their serving lanes on the simplified map and keeps stop taps separate', async () => {
  const places = await transit(reader)
  const network = fieldTransit(places, places)!
  const stopIds = (z: number) =>
    network
      .draw(z)
      .features.map((f) => f.properties?.stop)
      .filter(Boolean)
  expect(stopIds(12.75)).toEqual([])
  const compact = network.draw(13.75).features
  const dot = compact.find((f) => f.properties?.stop === '105125')!
  const lane = compact.find((f) => f.properties?.route === '5')!
  const stop = places.find((p) => p.facts?.stop === '105125')!
  expect(dot.geometry).toEqual(stop.geometry)
  expect(hitPlaces(places, network.hits([lane, dot]))).toEqual([stop])
  // Route 55 runs along a different street in the compact diagram.
  expect(compact.some((f) => f.properties?.stop === '105161')).toBe(false)
  expect(stopIds(14)).toContain('105161')
  expect(compact.some((f) => f.properties?.stop && places[f.properties.row].facts?.exchange)).toBe(false)
  // From 15 the regular point layer owns all stops, including the bays.
  expect(stopIds(15)).toEqual([])
  expect(network.draw(13.75).features).toEqual(compact)
})

it('rejects an unrelated route under a stop but still supports old downloads without memberships', async () => {
  const places = await transit(reader)
  const stop = places.find((p) => p.facts?.stop === '105125')!
  const routes = places.filter((p) => p.facts?.route === '5-PRG')
  const dots = (stopRoutes?: string[]) => {
    const results = [...routes, { ...stop, facts: { stop: '105125', stopRoutes } }]
    return fieldTransit(results, places)!
      .draw(13.75)
      .features.filter((f) => f.properties?.stop)
  }
  expect(dots(['5'])).toHaveLength(1)
  expect(dots(['55'])).toHaveLength(0)
  expect(dots()).toHaveLength(1)
})

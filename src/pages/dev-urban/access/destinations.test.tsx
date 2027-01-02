import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { boundsCenter, distanceKm } from '@pgmaps/geo-toolkit/calculations'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { fetchJson } from '@/lib/fetchJson'
import { snapPoint, type Model } from '../../dev-flatten/routing'
import { loadTestModel } from '../../dev-flatten/testModel'
import { CIVIC_BOUNDS, ROOF_BOUNDS } from '../data'
import { useServices } from '../services'
import { destinations, educationRecipe, retailRecipe, type DestinationInventory } from '../services/model'
import { boundsPolygon, createStudy } from '../study'
import { fetchStudioAsset } from '../testAsset'
import type { ContextData } from '../types'
import { useAccess } from './index'
import { loadNetwork, travelAccess } from './network'

vi.mock('@/components/ui/map', () => ({ useMap: () => ({ map: null, isLoaded: false }) }))
vi.mock('@/components/ui/map-layers', () => ({ MapCircleLayer: () => null, MapLineLayer: () => null }))
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))

const campus = boundsCenter(boundsPolygon(ROOF_BOUNDS))!
const civic = boundsCenter(boundsPolygon(CIVIC_BOUNDS))!
const study = createStudy({
  site: boundsPolygon(ROOF_BOUNDS),
  baseline: [],
  proposed: [],
  floorHeightM: 3,
  corridor: null,
})
const empty = { type: 'FeatureCollection' as const, features: [] }
let model: Model
let stops: ContextData['stops']
let inventory: DestinationInventory
let view: ReactTestRenderer | undefined

beforeAll(async () => {
  model = await loadTestModel('pg')
  vi.stubGlobal('fetch', fetchStudioAsset)
  const retail = await fetchJson(retailRecipe!.sourcePath!)
  const education = await fetchJson(educationRecipe!.sourcePath!)
  inventory = {
    retail: destinations(retail, retailRecipe),
    education: destinations(education, educationRecipe),
  }
  stops = await fetchJson('/data/citypg/transit_bus_stops.geojson')
  stops.features = stops.features.filter((f) => f.properties?.LifeCycleStatus !== 'RMV')
})
afterEach(() => {
  if (view) act(() => view?.unmount())
  view = undefined
  vi.restoreAllMocks()
})
afterAll(() => vi.unstubAllGlobals())

describe('travel to mapped destinations', () => {
  it('shares one outbound tree across categories, unavailable data and retries', async () => {
    const network = await loadNetwork()
    const tree = vi.spyOn(model.graph, 'tree')
    const resolve = network.prepare(civic, 'walk', 10)
    const partial = resolve(undefined, { retail: null, education: inventory.education })
    expect(partial.metadata.destination_counts).toMatchObject({ retail: null, education: 10, stops: null })
    const complete = resolve(stops, inventory)
    expect(tree).toHaveBeenCalledTimes(1)
    expect(complete.streets).toBe(partial.streets)
    expect(complete.metadata.destination_counts).toEqual({
      retail: 64,
      education: 10,
      child_care: 7,
      school_k12: 2,
      post_secondary: 1,
      stops: 25,
    })
    expect(complete.destinations.features).toHaveLength(99)
    expect(complete.groups.retail[0].properties.name).toBe('Prince George Foundry')
    expect(complete.groups.education[0].properties.arrival_min).toBeCloseTo(1.70891, 4)
    const { metadata } = travelAccess(model, civic, 'bike', 10, stops, inventory)
    expect(metadata.destination_counts).toMatchObject({ retail: 136, education: 34, stops: 104 })
  })

  it('charges both walking legs at walking speed, including on a cycle trip', () => {
    const result = travelAccess(model, campus, 'bike', 5, stops, inventory)
    expect(result.metadata.destination_counts).toMatchObject({ retail: 1, education: 2, stops: 1 })
    const library = result.groups.retail[0].properties
    expect(library.name).toBe('Geoffrey R Weller Library')
    expect(library.final_walk_m).toBeCloseTo(50.744, 2)
    expect(library.final_walk_min).toBeCloseTo(library.final_walk_m / 80)
    const entry = result.points.features.find((f) => f.properties?.kind === 'entry')!.properties!
    const route = model.graph.route(entry.node, library.node, 'bike', {
      alpha: 0,
      beta: 0,
      gamma: 0,
      penalties: [],
      extreme: 0,
      use_class_multiplier: false,
      stress: false,
    })!
    expect(library.network_m).toBeCloseTo(route.cost)
    expect(library.arrival_min).toBeCloseTo(
      (result.metadata.origin_gap_m + library.final_walk_m) / 80 + route.cost / 250,
    )
    expect(library.arrival_min).toBeGreaterThan(3.5)
    expect(library.arrival_min).toBeLessThan(3.51)
    expect(travelAccess(model, campus, 'bike', 3.5, stops, inventory).metadata.destination_counts.retail).toBe(0)
    expect(travelAccess(model, campus, 'walk', 5, stops, inventory).metadata.destination_counts).toMatchObject({
      retail: 0,
      education: 0,
      stops: 0,
    })
    for (const { geometry, properties: p } of result.destinations.features) {
      expect(p.arrival_min).toBeLessThanOrEqual(5)
      const connector = result.finalWalks.features.find(
        (f) => f.properties?.record === p.record && f.properties.group === p.group,
      )!
      expect(connector.geometry.coordinates).toEqual([
        [model.graph.nodeLon(p.node), model.graph.nodeLat(p.node)],
        geometry.coordinates,
      ])
      expect(connector.properties?.minutes).toBeCloseTo(p.final_walk_m / 80)
    }
  })

  it('respects the distinct 50 m stop and 100 m destination limits', () => {
    const library = inventory.retail!.find((p) => p.properties.name === 'Geoffrey R Weller Library')!
    const example: ContextData['stops'] = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { StopID: 'test' },
          geometry: { type: 'Point', coordinates: [library.longitude, library.latitude] },
        },
      ],
    }
    const campusResult = travelAccess(model, campus, 'walk', 10, example, inventory)
    expect(campusResult.metadata.destination_counts).toMatchObject({ retail: 1, education: 1, stops: 0 })
    const offNetwork = inventory.education!.find((p) => p.properties.name === 'Service De Garde Franco-Amis')!
    const snap = snapPoint(model, { lon: offNetwork.longitude, lat: offNetwork.latitude, label: 'Daycare' }, 'bike')
    const distance = distanceKm([offNetwork.longitude, offNetwork.latitude], [snap.lon, snap.lat]) * 1000
    expect(distance).toBeGreaterThan(100)
    const result = travelAccess(model, civic, 'bike', 10, undefined, { retail: null, education: [offNetwork] })
    const node = result.points.features.find((f) => f.properties?.node === snap.node)!
    expect(node.properties?.arrival_min + distance / 80).toBeLessThan(10)
    expect(result.metadata.destination_counts.education).toBe(0)
  })
})

function Probe({ context }: { context: ContextData }) {
  const options = { study, context, active: true, unavailable: [], onDraw: vi.fn() }
  const access = useAccess(options)
  const services = useServices(options)
  return (
    <>
      {access.panel}
      {access.layers}
      {services.panel}
      {services.layers}
    </>
  )
}

it('shares two cached inventory loads, keeps GTFS opt-in and exports actual destination legs', async () => {
  const fetch = vi.fn(globalThis.fetch)
  vi.stubGlobal('fetch', fetch)
  const context = { streets: empty, parks: empty, trees: empty, cycling: empty, stops }
  act(() => {
    view = create(<Probe context={context} />)
  })
  expect(fetch).not.toHaveBeenCalled()
  const toggle = async (name: string) => {
    await act(async () => {
      view!.root
        .findAllByType(ToggleRow)
        .find((t) => t.props.label === name)!
        .props.onClick()
      await vi.dynamicImportSettled()
    })
  }
  const button = (name: string) => view!.root.findAllByType('button').find((b) => b.children.includes(name))
  await toggle('Show reachable streets')
  await vi.waitFor(() => expect(button('Export access GeoJSON')).toBeDefined())
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls.some(([url]) => String(url).includes('gtfs'))).toBe(false)
  act(() => button('Export access GeoJSON')!.props.onClick())
  const [text, name] = vi.mocked(downloadText).mock.calls[0]
  expect(name).toBe('urban-access-walk-10min.geojson')
  const { metadata, features } = JSON.parse(text)
  expect(metadata.destination_counts).toMatchObject({ retail: 1, education: 1, stops: 1 })
  expect(features.filter((f: GeoJSON.Feature) => f.properties?.kind === 'destination')).toHaveLength(3)
  expect(features.filter((f: GeoJSON.Feature) => f.properties?.kind === 'final_walk')).toHaveLength(3)
  await toggle('Show nearby services')
  await vi.waitFor(() => expect(button('Export services GeoJSON')).toBeDefined())
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(String(fetch.mock.calls[2][0])).toContain('gtfs_summary')
})

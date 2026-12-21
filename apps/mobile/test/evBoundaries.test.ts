import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { evScope, type EvChargingFeature } from '@/maps/pgdata/evChargingModel'
import { evAreaLink, evOverlay, evRegions } from '../src/maps/evAreas'
import { type Place } from '@/lib/mapApps/places'

function places(features: EvChargingFeature[]): Place[] {
  return features.map(({ geometry, properties: p }) => ({
    title: p.name ?? 'Charger',
    layer: 'Chargers',
    geometry,
    detail: [],
    facts: { charger: { network: p.network, level2: p.level2 ?? null, fast: p.dcFast ?? null, connectors: [] } },
  }))
}

it('excludes outside stations and only counts a shared boundary once in the overall total', () => {
  const areas = evRegions(
    [0, 1].map((x) => ({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [x, 0],
            [x, 1],
            [x + 1, 1],
            [x + 1, 0],
            [x, 0],
          ],
        ],
      },
      properties: { communityId: x, areaKm2: 1 },
    })),
    'communityPolygon',
  )
  const stations = places(
    [1, 0.5, 3].map((x, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [x, 0.5] },
      properties: i === 0 ? { dcFast: 3, network: 'Fast' } : { level2: 2 },
    })),
  )
  const result = evOverlay(areas, 'communityPolygon', stations)!
  expect(result.results).toEqual(stations.slice(0, 2))
  expect(result.stats).toMatchObject({ totalPorts: 5, stationCount: 2, topNetwork: 'Fast', dcFastPortPercent: 60 })
  expect(result.data.features.map((f) => f.properties.stationCount)).toEqual([2, 1])
  expect(result.max).toEqual(2000)
  expect(
    evOverlay(
      areas,
      'communityPolygon',
      stations.filter((p) => p.facts?.charger?.fast),
    )?.stats,
  ).toMatchObject({ totalPorts: 3, stationCount: 1 })
  expect(evOverlay(areas, 'communityPolygon', [])?.stats).toMatchObject({
    totalPorts: 0,
    stationCount: 0,
    dcFastPortPercent: 0,
  })
})

it('matches the web model over the Prince George communities and shares the boundary', () => {
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL('../../../vendor/bcdatamapper/datascrapers/' + name, import.meta.url), 'utf8'))
      .features
  const areas = evRegions(read('walkability/output/community_walkability.geojson'), 'communityPolygon')
  const stations = read('ev-charging/output/stations.geojson')
  const result = evOverlay(areas, 'communityPolygon', places(stations))!
  expect(result.stats).toEqual(evScope(stations, areas).stats)
  expect(result.areas.length).toEqual(31)
  expect(result.stats).toMatchObject({
    stationCount: 35,
    totalPorts: 95,
    level2Ports: 55,
    dcFastPorts: 40,
    topNetwork: 'ChargePoint Network',
    topNetworkCount: 21,
  })
  expect(evAreaLink('https://example.org/misc?tab=ev', 'communityPolygon')).toContain(
    'evLevel=communityPolygon&evSrc=cityCommunity',
  )
})

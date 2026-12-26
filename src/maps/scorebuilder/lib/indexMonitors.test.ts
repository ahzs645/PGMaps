import { expect, it } from 'vitest'
import { circleClusters } from '@/lib/mapApps/clusters'
import { indexMonitorStyle, monitorPoints, monitorsInNetworks } from './indexMonitors'

it('keeps the same monitor identifiers and coordinates for the chosen networks in either client', () => {
  const rows = ['ref', 'sensor', 'sensor'].map((network, i) => ({
    id: 'id-' + i,
    network,
    name: 'name-' + i,
    longitude: -122 + i,
    latitude: 54,
    parameters: ['pm25'],
  }))
  expect(monitorsInNetworks(rows, 'all')).toEqual(rows)
  expect(monitorsInNetworks(rows, undefined)).toEqual([])
  expect(monitorsInNetworks(rows, [])).toEqual([])
  const chosen = monitorsInNetworks(rows, ['sensor'])
  expect(chosen).toEqual(rows.slice(1))
  const points = monitorPoints(chosen)
  expect(points.features[0]).toEqual({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-121, 54] },
    properties: { id: 'id-1', network: 'sensor', name: 'name-1' },
  })
  expect(indexMonitorStyle).toMatchObject({
    ...circleClusters,
    clusterThresholds: [40, 180],
    clusterMaxZoom: 14,
  })
})

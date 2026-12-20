import { expect, it } from 'vitest'
import { analyzeRoad, offsetCoordinate } from './engine'
import { analyzeFullCostConnector } from './fullCostComparison'
import { importContextGeoJson, parseProject, projectGeoJson, serializeProject } from './project'
import { suggestRoutes } from './routing'
import { createDemoProject, DEFAULT_ROAD_SETTINGS, DEFAULT_TEMPLATE } from './terrain'
import type { Alignment, Coordinate } from './types'
const start: Coordinate = [-122, 54],
  end = offsetCoordinate(start, 90, 180)
const midpoint = offsetCoordinate(start, 90, 90)
const stream = {
  type: 'Feature',
  properties: {
    kind: 'stream',
    riparianPolicy: { treatment: 'additional-cost', costPerM: 0 },
    upstream_area_ha: 33.74562548,
    map_upstream: 820,
    Stream_Cla: 'S3',
  },
  geometry: {
    type: 'LineString',
    coordinates: [offsetCoordinate(midpoint, 0, 600), offsetCoordinate(midpoint, 180, 600)],
  },
}
const context = importContextGeoJson({ type: 'FeatureCollection', features: [stream] })
const road: Alignment = {
  id: 'trial',
  name: 'Trial',
  color: '#102132',
  template: { ...DEFAULT_TEMPLATE },
  points: [start, end].map((coordinate, i) => ({ id: String(i), coordinate, radiusM: 0 })),
  overrides: [],
  vertical: [],
}
const terrain = { elevationAt: () => 100 }
const watershed = { resolutionM: 5, settings: { bufferM: 120, streamThresholdHa: 2 } }
it('screens all route suggestions before ranking and again on the fitted connector without charging twice', () => {
  const routes = suggestRoutes(start, end, terrain, DEFAULT_ROAD_SETTINGS, context, { alternatives: 2 }, watershed)
  expect(routes.routes.length).toBeGreaterThan(0)
  for (const r of routes.routes) {
    expect(r.streamScreen?.mapped[0]).toMatchObject({
      candidate: null,
      importedClass: 'S3',
      alternatives: { ifFishOrWatershed: 'S4', ifNeither: 'S6' },
    })
    expect(r.streamScreen?.ground?.thresholdHa).toBe(2)
  }
  for (const run of [analyzeRoad, analyzeFullCostConnector]) {
    const baseline = run(road, terrain, DEFAULT_ROAD_SETTINGS, context)
    const checked = run(road, terrain, DEFAULT_ROAD_SETTINGS, context, { watershed })
    expect(checked.estimatedCost).toBe(baseline.estimatedCost)
    expect(checked.streamScreen?.mapped[0].chainage).toBeCloseTo(90, 1)
    expect(checked.streamScreen?.mapped[0].widthM).toBeCloseTo(0.76713, 4)
  }
})
it('takes the reach group and source widths through intersection and pricing without assuming fish presence', () => {
  const context = importContextGeoJson({
    type: 'FeatureCollection',
    features: [
      {
        ...stream,
        properties: {
          ...stream.properties,
          stream_id: '1',
          reach_id: 'R1',
          Chk_class: 1,
          reserveM: 20,
          managementM: 20,
        },
      },
    ],
  })
  expect(context[0].streamReach).toMatchObject({ streamId: '1', reachId: 'R1', verificationRequired: true })
  for (const run of [analyzeRoad, analyzeFullCostConnector]) {
    const hit = run(road, terrain, DEFAULT_ROAD_SETTINGS, context, { watershed }).streamScreen!.mapped[0]
    expect(hit.riparian).toMatchObject({
      group: 'S1–S4',
      basis: 'source',
      widthBasis: 'plan',
      widths: { reserveM: 20, managementM: 20 },
      fish: 'unresolved',
    })
    expect(hit.riparian?.flags).toContain('Verify source or trace')
  }
})

it('round trips field measurements as independent points without joining by distance or changing costs', () => {
  const site = { id: '37910', date: '1998-10-16', coordinate: midpoint, channelWidthM: 0.66 }
  const original = { ...createDemoProject(), context, alignments: [road], activeAlignmentId: road.id }
  const restored = parseProject(serializeProject({ ...original, streamObservations: [site] }))
  expect(restored.streamObservations).toEqual([site])
  const points = projectGeoJson(restored, new Map()).features.filter((f) => f.properties?.kind === 'stream-survey')
  expect(points).toHaveLength(1)
  expect(points[0]).toMatchObject({
    geometry: { type: 'Point', coordinates: midpoint },
    properties: { id: '37910', channelWidthM: 0.66, date: site.date },
  })
  const run = analyzeRoad(road, terrain, DEFAULT_ROAD_SETTINGS, restored.context, { watershed })
  const baseline = analyzeRoad(road, terrain, DEFAULT_ROAD_SETTINGS, context, { watershed })
  expect(run.estimatedCost).toEqual(baseline.estimatedCost)
  expect(run.streamScreen?.mapped).toEqual(baseline.streamScreen?.mapped)
  for (const streamObservations of [
    [site, site],
    [{ ...site, channelWidthM: -1 }],
    [{ ...site, coordinate: [0, 123] }],
    Array(501).fill(site),
  ])
    expect(() => parseProject({ ...original, streamObservations })).toThrow()
})

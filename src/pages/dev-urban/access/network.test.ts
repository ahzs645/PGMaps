import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { distanceKm } from '@pgmaps/geo-toolkit/calculations'
import type { Model } from '../../dev-flatten/routing'
import { loadTestModel } from '../../dev-flatten/testModel'
import type { ContextData, LngLat } from '../types'
import { WALK_KMH } from '@/lib/walking'
import { loadNetwork, reachableLinks, travelAccess } from './network'

describe('outbound street selection', () => {
  const graph = {
    indptr: Int32Array.of(0, 4, 6, 7, 8),
    arcEdge: Int32Array.of(0, 1, 2, 3, 0, 4, 5, 6),
    arcFlags: Uint8Array.of(3, 1, 2, 1, 7, 2, 1, 3),
    arcLen: Uint16Array.of(3, 9, 1, 6, 3, 10, 1, 1),
  }
  const dist = Float64Array.of(4, 1, 10, Infinity)

  it('keeps only complete walk links, includes equality, and picks one direction per physical edge', () => {
    const { links, nodes } = reachableLinks(graph, dist, 1, 10)
    expect(nodes).toEqual([0, 1, 2])
    expect([...links]).toEqual([
      [0, { arc: 4, cost: 4 }],
      [3, { arc: 3, cost: 10 }],
    ])
  })

  it('excludes forbidden directions and unreachable nodes', () => {
    const { links, nodes } = reachableLinks(graph, dist, 2, 9)
    expect(nodes).toEqual([0, 1])
    expect([...links.keys()]).toEqual([0, 2])
  })
})

describe('Prince George travel access', () => {
  let model: Model
  const campus: LngLat = [-122.8147, 53.8929]
  beforeAll(async () => {
    model = await loadTestModel('pg', true)
  })
  afterAll(() => vi.unstubAllGlobals())

  it('reuses the local graph and includes the walk from the origin in the travel budget', async () => {
    const { calculate } = await loadNetwork()
    const { metadata, points, connector, streets } = calculate(campus, 'walk', 10)
    expect(metadata).toMatchObject({ node_count: 71, link_count: 83, nearby_stop_count: null, speed_kmh: WALK_KMH })
    const entry = points.features.find(({ properties }) => properties?.kind === 'entry')!
    const [x, y] = entry.geometry.coordinates
    expect(connector.features[0].geometry.coordinates).toEqual([campus, [x, y]])
    const walk = (distanceKm(campus, [x, y]) * 1000) / 75
    expect(entry.properties?.arrival_min).toBeCloseTo(walk)
    expect(streets.features.every(({ properties }) => properties!.finish_min <= 10)).toBe(true)
    expect(new Set(streets.features.map(({ properties }) => properties?.edge)).size).toBe(metadata.link_count)
    expect(streets.features.reduce((sum, f) => sum + f.properties?.length_m, 0)).toBeCloseTo(metadata.link_length_m)
    const reached = points.features.find(({ properties }) => properties?.kind === 'node' && properties.arrival_min > 5)!
    const route = model.graph.route(entry.properties?.node, reached.properties?.node, 'walk', {
      alpha: 0,
      beta: 0,
      gamma: 0,
      penalties: [],
      extreme: 0,
      use_class_multiplier: false,
      stress: false,
    })
    expect(reached.properties?.arrival_min).toBeCloseTo(walk + route!.cost / 75)
  })

  it('honours bike permissions, direction and the selected time even when the site is small', () => {
    const { metadata, streets, points } = travelAccess(model, campus, 'bike', 10)
    expect(metadata).toMatchObject({ node_count: 416, link_count: 503, speed_kmh: 15 })
    const coordinates = new Map(
      points.features.map(({ properties, geometry }) => [properties?.node, geometry.coordinates]),
    )
    const { graph } = model
    for (const { geometry, properties } of streets.features) {
      const { from, to, edge } = properties!
      expect(geometry.coordinates[0]).toEqual(coordinates.get(from))
      expect(geometry.coordinates.at(-1)).toEqual(coordinates.get(to))
      let allowed = false
      for (let a = graph.indptr[from]; a < graph.indptr[from + 1]; a++)
        if (graph.head[a] === to && graph.arcEdge[a] === edge && graph.arcFlags[a] & graph.modeBit('bike'))
          allowed = true
      expect(allowed).toBe(true)
    }
    expect(travelAccess(model, campus, 'bike', 5).metadata.link_count).toBeLessThan(metadata.link_count)
  })

  it('preserves two distinct graph endpoints for a sub-metre link collapsed by the geometry encoder', () => {
    const result = travelAccess(model, [-122.790439, 53.914007], 'walk', 5)
    expect(result.connector.features).toHaveLength(0)
    const tiny = result.streets.features.find((f) => f.properties?.edge === 4996)
    expect(tiny?.geometry.coordinates).toEqual([
      [-122.790439, 53.914007],
      [-122.790437, 53.914014],
    ])
  })

  it('counts each stop id once and budgets the final walk without assuming bus service', () => {
    const start: LngLat = [model.graph.nodeLon(961), model.graph.nodeLat(961)]
    const stop = (StopID: number, [lon, lat]: LngLat) => ({
      type: 'Feature' as const,
      properties: { StopID },
      geometry: { type: 'Point' as const, coordinates: [lon, lat] },
    })
    const stops: ContextData['stops'] = {
      type: 'FeatureCollection',
      features: [
        stop(1, start),
        stop(1, start),
        stop(2, [start[0], start[1] + 0.00009]),
        stop(3, [-122.62, 54.02]),
        stop(4, [0, 0]),
      ],
    }
    expect(travelAccess(model, start, 'walk', 0.01, stops).metadata.nearby_stop_count).toBe(1)
    expect(travelAccess(model, start, 'walk', 5, stops).metadata.nearby_stop_count).toBe(2)
  })

  it('reports unsupported coordinates, off-network origins and unusable budgets', () => {
    expect(() => travelAccess(model, [0, 0], 'walk', 10)).toThrow(/Outside the Prince George/)
    expect(() => travelAccess(model, [-122.62, 54.02], 'bike', 10)).toThrow(/150 m/)
    expect(() => travelAccess(model, campus, 'walk', 0.001)).toThrow(/exceeds/)
    expect(() => travelAccess(model, campus, 'walk', NaN)).toThrow(/20 minutes/)
  })
})

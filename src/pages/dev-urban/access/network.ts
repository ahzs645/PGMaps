import { distanceKm } from '@pgmaps/geo-toolkit/calculations'
import { WALK_KMH } from '@/lib/walking'
import type { Graph, TravelMode } from '../../dev-flatten/engine.js'
import { arcCoordinates, isCityCoordinate, loadModel, snapPoint, type Model } from '../../dev-flatten/routing'
import {
  DESTINATION_SOURCES,
  destinationCounts,
  destinationInfo,
  serviceRecords,
  type DestinationInventory,
  type DestinationKind,
} from '../services/model'
import type { ContextData, LngLat } from '../types'

const SPEED_KMH = { walk: WALK_KMH, bike: 15 }
const WALK_M_PER_MIN = (SPEED_KMH.walk * 1000) / 60
const ORIGIN_LIMIT_M = 150
const STOP_LIMIT_M = 50
const DESTINATION_LIMIT_M = 100

/** Flatten supplies shortest costs in its native length units. Only show a
 * physical link if it can be travelled end to end in an allowed direction.
 * Both endpoints may be reachable independently while the link is too long. */
export function reachableLinks(
  graph: Pick<Graph, 'indptr' | 'arcEdge' | 'arcFlags' | 'arcLen'>,
  dist: Float64Array,
  modeBit: number,
  budget: number,
) {
  const links = new Map<number, { arc: number; cost: number }>()
  const nodes: number[] = []
  for (let u = 0; u < dist.length; u++) {
    if (!Number.isFinite(dist[u]) || dist[u] > budget) continue
    nodes.push(u)
    for (let a = graph.indptr[u]; a < graph.indptr[u + 1]; a++) {
      if (!(graph.arcFlags[a] & modeBit)) continue
      const cost = dist[u] + graph.arcLen[a]
      const edge = graph.arcEdge[a]
      if (cost <= budget && cost < (links.get(edge)?.cost ?? Infinity)) links.set(edge, { arc: a, cost })
    }
  }
  return { links, nodes }
}

function nearest(model: Model, [lon, lat]: LngLat, mode: TravelMode) {
  const result = snapPoint(model, { lon, lat, label: 'Access' }, mode)
  const point: LngLat = [result.lon, result.lat]
  return { point, node: result.node, gapM: distanceKm([lon, lat], point) * 1000 }
}

type Reached = ReturnType<typeof destinationInfo> & {
  kind: 'destination'
  group: DestinationKind
  node: number
  network_m: number
  network_min: number
  final_walk_m: number
  final_walk_min: number
  arrival_min: number
}
type DestinationPoint = GeoJSON.Feature<GeoJSON.Point, Reached>

/** The same outbound tree supplies every destination's travel cost. Both
 * straight connections are walking legs, including for bicycle journeys. */
function reachableDestinations(
  model: Model,
  mode: TravelMode,
  minutes: number,
  approachMin: number,
  distances: Float64Array,
  records: ReturnType<typeof serviceRecords>,
) {
  const { graph } = model
  const speedMPerMin = (SPEED_KMH[mode] * 1000) / 60
  function reach(group: DestinationKind) {
    const seen = new Map<string, DestinationPoint>()
    const limit = group === 'stops' ? STOP_LIMIT_M : DESTINATION_LIMIT_M
    for (const [index, row] of (records[group] ?? []).entries()) {
      const location: LngLat = [row.longitude, row.latitude]
      if (!isCityCoordinate(...location, 'pg')) continue
      const info = destinationInfo(group, row)
      if (group === 'stops' && !info.record) continue
      const { node, gapM } = nearest(model, location, mode)
      if (gapM > limit || !Number.isFinite(distances[node])) continue
      const networkM = distances[node] / graph.DM
      const networkMin = networkM / speedMPerMin
      const finalMin = gapM / WALK_M_PER_MIN
      const arrival = approachMin + networkMin + finalMin
      if (arrival > minutes) continue
      // Distinct facilities can share a location. Stop IDs, in contrast,
      // identify one stop, so retain only its fastest reachable record.
      const key = group === 'stops' ? info.record : String(index)
      const prior = seen.get(key)
      if (prior && prior.properties.arrival_min <= arrival) continue
      seen.set(key, {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: location },
        properties: {
          ...info,
          kind: 'destination',
          group,
          node,
          network_m: networkM,
          network_min: networkMin,
          final_walk_m: gapM,
          final_walk_min: finalMin,
          arrival_min: arrival,
        },
      })
    }
    return Array.from(seen.values()).sort((a, b) => a.properties.arrival_min - b.properties.arrival_min)
  }
  const groups = { retail: reach('retail'), education: reach('education'), stops: reach('stops') }
  const destinations: GeoJSON.FeatureCollection<GeoJSON.Point, Reached> = {
    type: 'FeatureCollection',
    features: [...groups.retail, ...groups.education, ...groups.stops],
  }
  const finalWalks: GeoJSON.FeatureCollection<GeoJSON.LineString> = { type: 'FeatureCollection', features: [] }
  for (const { properties: p, geometry } of destinations.features) {
    if (p.final_walk_m === 0) continue
    finalWalks.features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [[graph.nodeLon(p.node), graph.nodeLat(p.node)], geometry.coordinates],
      },
      properties: {
        kind: 'final_walk',
        group: p.group,
        record: p.record,
        node: p.node,
        distance_m: p.final_walk_m,
        minutes: p.final_walk_min,
      },
    })
  }
  return { destinations, finalWalks, groups, counts: destinationCounts(records, groups) }
}

function prepareTravel(model: Model, origin: LngLat, mode: TravelMode, minutes: number) {
  if (model.city.id !== 'pg' || !isCityCoordinate(...origin, 'pg'))
    throw Error('Outside the Prince George street network. Pick an origin in the city.')
  if (!(minutes > 0 && minutes <= 20)) throw Error('Choose a travel time up to 20 minutes.')
  const start = nearest(model, origin, mode)
  if (start.gapM > ORIGIN_LIMIT_M)
    throw Error(`The selected street node is over ${ORIGIN_LIMIT_M} m away. Pick a point closer to a street or path.`)

  const { graph, geometry } = model
  const speed = SPEED_KMH[mode]
  const unitsPerMinute = ((speed * 1000) / 60) * graph.DM
  const approachMin = start.gapM / WALK_M_PER_MIN
  if (approachMin > minutes) throw Error('The walk to the network exceeds the time limit. Move the origin closer.')
  const { dist } = graph.tree(start.node, mode, graph.arcLen)
  const { links, nodes } = reachableLinks(graph, dist, graph.modeBit(mode), (minutes - approachMin) * unitsPerMinute)
  const arrival = (node: number) => approachMin + dist[node] / unitsPerMinute

  const location = (node: number): LngLat => [graph.nodeLon(node), graph.nodeLat(node)]
  const streets: GeoJSON.FeatureCollection<GeoJSON.LineString> = { type: 'FeatureCollection', features: [] }
  let lengthM = 0
  for (const [edge, { arc, cost }] of links) {
    const meters = graph.arcLen[arc] / graph.DM
    lengthM += meters
    streets.features.push({
      type: 'Feature',
      properties: {
        kind: 'link',
        edge,
        from: graph.arcTail(arc),
        to: graph.head[arc],
        name: geometry.names[geometry.name[edge] - 1] ?? null,
        length_m: meters,
        finish_min: approachMin + cost / unitsPerMinute,
      },
      geometry: { type: 'LineString', coordinates: arcCoordinates(model, arc) },
    })
  }
  const points: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: nodes.map((node) => ({
      type: 'Feature',
      properties: { kind: node === start.node ? 'entry' : 'node', node, arrival_min: arrival(node) },
      geometry: { type: 'Point', coordinates: location(node) },
    })),
  }
  points.features.push({
    type: 'Feature',
    properties: { kind: 'origin' },
    geometry: { type: 'Point', coordinates: origin },
  })
  const connector: GeoJSON.FeatureCollection<GeoJSON.LineString> = {
    type: 'FeatureCollection',
    features:
      start.gapM > 0
        ? [
            {
              type: 'Feature',
              properties: { kind: 'assumed_walk', distance_m: start.gapM, minutes: approachMin },
              geometry: { type: 'LineString', coordinates: [origin, start.point] },
            },
          ]
        : [],
  }
  return (stops?: ContextData['stops'], inventory: DestinationInventory = { retail: null, education: null }) => {
    const reached = reachableDestinations(model, mode, minutes, approachMin, dist, serviceRecords(inventory, stops))
    const metadata = {
      mode,
      minutes,
      speed_kmh: speed,
      walking_kmh: SPEED_KMH.walk,
      origin_gap_m: start.gapM,
      origin_walk_min: approachMin,
      origin_limit_m: ORIGIN_LIMIT_M,
      network_snapshot: model.city.data.bundle_url.split('/').pop(),
      link_count: links.size,
      node_count: nodes.length,
      link_length_m: lengthM,
      nearby_stop_count: reached.counts.stops,
      destination_counts: reached.counts,
      destination_gap_limit_m: DESTINATION_LIMIT_M,
      retail_source: inventory.retail ? DESTINATION_SOURCES.retail : null,
      education_source: inventory.education ? DESTINATION_SOURCES.education : null,
      stop_gap_limit_m: STOP_LIMIT_M,
      stop_source: stops ? 'City of Prince George bus stops' : null,
      source: 'Prince George · © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright',
      method:
        'Approximate outbound access. Unique complete links in the fastest permitted direction. Arrival includes straight walks from the origin and from a mode-compatible node to each mapped record. Entrances, service and barriers unverified. Constant speeds without grade, delay or turn penalties.',
    }
    return {
      metadata,
      streets,
      points,
      connector,
      destinations: reached.destinations,
      finalWalks: reached.finalWalks,
      groups: reached.groups,
    }
  }
}

export function travelAccess(
  model: Model,
  origin: LngLat,
  mode: TravelMode,
  minutes: number,
  stops?: ContextData['stops'],
  inventory?: DestinationInventory,
) {
  return prepareTravel(model, origin, mode, minutes)(stops, inventory)
}

export type AccessResult = ReturnType<typeof travelAccess>

export async function loadNetwork() {
  const model = await loadModel(false, 'pg')
  return { calculate: travelAccess.bind(null, model), prepare: prepareTravel.bind(null, model) }
}

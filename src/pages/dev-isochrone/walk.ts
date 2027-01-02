import { distanceKm, type IsochroneEdge } from '@pgmaps/geo-toolkit/calculations'
import type { Model, Point } from '../dev-flatten/routing'
import { snapPoint } from '../dev-flatten/routing'
import type { CityId } from '../dev-flatten/cities'
import { WALK_KMH } from '@/lib/walking'

export const starts = {
  sf: { lon: -122.4572, lat: 37.7994, label: 'Presidio' },
  pg: { lon: -122.74537, lat: 53.91279, label: 'City Hall' },
} satisfies Record<CityId, Omit<Point, 'node'>>
export const SPEED = WALK_KMH
export const MAX_MINUTES = 60
export type Position = [number, number]

// Flatten SF ends at OSM node 8978535801 mid-span. The remainder of
// the east sidewalk is a single branch with no other connection to this graph.
// Simplified from OpenStreetMap via BBBike, ODbL (see docs/isochrone.md).
const northSidewalk: Position[] = [
  [-122.478153, 37.817434],
  [-122.479089, 37.825429],
  [-122.479036, 37.825431],
  [-122.479003, 37.8255],
  [-122.47904, 37.825577],
  [-122.479097, 37.825588],
  [-122.479464, 37.828559],
  [-122.479574, 37.829525],
  [-122.479718, 37.830742],
  [-122.479878, 37.831281],
  [-122.480151, 37.83181],
  [-122.480607, 37.832341],
]

export function walkOrigin(model: Model, lon: number, lat: number, label = '') {
  try {
    const point = snapPoint(model, { lon, lat, label }, 'walk')
    // Avoid silently moving a location across the bay or beyond the coverage area.
    return distanceKm([lon, lat], [point.lon, point.lat]) <= 0.2 ? point : null
  } catch {
    return null
  }
}

export function walkingPlaces(model: Model) {
  const places = []
  const seen = new Set<string>()
  for (const { name, kind, lon, lat } of model.index.places) {
    const point = walkOrigin(model, lon, lat, name)
    if (!point) continue
    const id = point.node + '-' + name
    if (seen.has(id)) continue
    seen.add(id)
    places.push({
      id,
      name,
      kind,
      lon,
      lat,
      node: point.node,
      accessKm: distanceKm([point.lon, point.lat], [lon, lat]),
    })
  }
  return places
}

export type WalkPlace = ReturnType<typeof walkingPlaces>[number] & { minutes: number }

// Reuse Flatten's directed, walk-only shortest path tree. Each physical edge
// can be reached from either end, with a different arrival time at each end.
export function walkingNetwork(model: Model, origin: Point, places: ReturnType<typeof walkingPlaces>) {
  const { graph, geometry } = model
  const tree = graph.tree(origin.node, 'walk', graph.arcLen)
  const unitsPerMinute = (SPEED * 1000 * graph.DM) / 60
  const edges = new Map<number, IsochroneEdge>()
  const bit = graph.modeBit('walk')
  for (let node = 0; node < graph.n; node++) {
    const arrival = tree.dist[node] / unitsPerMinute
    if (arrival >= MAX_MINUTES) continue
    for (let arc = graph.indptr[node]; arc < graph.indptr[node + 1]; arc++) {
      if (!(graph.arcFlags[arc] & bit)) continue
      const id = graph.arcEdge[arc]
      let edge = edges.get(id)
      if (!edge) {
        const coords = geometry.edgeCoords(id)
        const coordinates: Position[] = []
        for (let i = 0; i < coords.length; i += 2) coordinates.push([coords[i], coords[i + 1]])
        edge = { coordinates, duration: graph.arcLen[arc] / unitsPerMinute }
        edges.set(id, edge)
      }
      if (graph.arcFlags[arc] & 4) edge.fromEnd = arrival
      else edge.fromStart = arrival
    }
  }

  if (model.city.id === 'sf') {
    const [lon, lat] = northSidewalk[0]
    const join = walkOrigin(model, lon, lat)
    if (join && distanceKm([join.lon, join.lat], northSidewalk[0]) < 0.001) {
      const km = northSidewalk.slice(1).reduce((total, p, i) => total + distanceKm(northSidewalk[i], p), 0)
      const fromStart = tree.dist[join.node] / unitsPerMinute
      if (fromStart < MAX_MINUTES)
        edges.set(geometry.nEdges, { coordinates: northSidewalk, duration: (km * 60) / SPEED, fromStart })
    }
  }

  const results = places
    .map((place) => ({
      ...place,
      minutes: Math.ceil(tree.dist[place.node] / unitsPerMinute + (place.accessKm * 60) / SPEED),
    }))
    .filter((p) => Number.isFinite(p.minutes))
    .sort((a, b) => a.minutes - b.minutes || a.name.localeCompare(b.name))

  function routeTo(node: number): Position[] {
    const arcs = []
    while (tree.prev[node] >= 0) {
      const arc = tree.prev[node]
      arcs.push(arc)
      node = graph.arcTail(arc)
    }
    return graph.geometry(arcs.reverse(), geometry).map(([lat, lon]) => [lon, lat])
  }
  return { edges: [...edges.values()], results, routeTo }
}

export function filterPlaces(places: WalkPlace[], minutes: number | null, search: string) {
  const query = search.trim().toLowerCase()
  return places.filter(
    (p) =>
      (minutes === null || p.minutes <= minutes) && (!query || (p.name + ' ' + p.kind).toLowerCase().includes(query)),
  )
}

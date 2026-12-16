import type { Place } from '@/lib/mapApps/places'
import {
  layoutLanes,
  STREET_ZOOM,
  transitScale,
  type Pixel,
  type Point,
  type RouteInput,
} from '@/maps/pgdata/lib/transitiveBundling'
import { byId, exchangeLetters, groupExchanges, type Stop } from '@/maps/pgdata/transit/network'
import { routeLayer, transitLayout } from '@/maps/pgdata/transit/layout'

// Field keeps the scheduled shape and full GTFS route ID for departures,
// offline exports and bounds. Only the native drawing uses the display ID.
export function routeNumber(place: Place) {
  const facts = place.facts
  return facts?.routeShortName ?? facts?.route?.split('-')[0]
}

// Project in global MapLibre pixels, so a pan or rotation never moves a
// vertex or requires another read. The native line width scales between
// quarter-zoom steps. Keep each change of network on its exact threshold.
export const transitZoom = (zoom: number) => Math.floor(zoom * 4) / 4

function projection(zoom: number) {
  const size = 512 * 2 ** zoom
  const rad = Math.PI / 180
  const project = ([lon, lat]: Point) => ({
    x: (size * (lon + 180)) / 360,
    y: size * (0.5 - Math.asinh(Math.tan(lat * rad)) / (2 * Math.PI)),
  })
  const unproject = ({ x, y }: Pixel): Point => [
    (x * 360) / size - 180,
    Math.atan(Math.sinh((0.5 - y / size) * 2 * Math.PI)) / rad,
  ]
  return { size, project, unproject }
}

export function fieldTransit(results: readonly Place[], places: readonly Place[]) {
  const rows = new Map<string, number[]>()
  const shapes: RouteInput[] = []
  const stops = new Map<string, number>()
  const other: GeoJSON.Feature[] = []
  results.forEach((p, row) => {
    if (p.facts?.stop) stops.set(p.facts.stop, row)
    if (p.geometry?.type !== 'LineString') return
    const id = routeNumber(p)
    if (!id || !byId.has(id)) {
      other.push({ type: 'Feature', geometry: p.geometry, properties: { row, color: p.color } })
      return
    }
    if (
      p.geometry.coordinates.length < 2 ||
      !p.geometry.coordinates.every(
        ([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(y) < 90 && Math.abs(x) <= 180,
      )
    )
      return
    shapes.push({ id, coordinates: p.geometry.coordinates as Point[] })
    if (!rows.has(id)) rows.set(id, [])
    rows.get(id)!.push(row)
  })
  if (!shapes.length) return
  // Derive the junctions from the entire snapshot. Hiding Stops must not
  // remove the turns, and a saved area can contain only a subset of bays.
  const bays: Stop[] = []
  for (const p of places) {
    const { stop, exchange, stopRoutes } = p.facts ?? {}
    if (!stop || !exchange || !stopRoutes?.length || p.geometry?.type !== 'Point') continue
    const [longitude, latitude] = p.geometry.coordinates
    bays.push({ id: stop, name: p.title, longitude, latitude, exchange, routes: stopRoutes })
  }
  const exchanges = groupExchanges(bays)
  const hidden = new Set<string>()
  const corridors = transitLayout(shapes, exchanges)(hidden)
  const hubRows = new Map(
    exchanges.map((e) => [e.name, e.stops.flatMap((s) => (stops.has(s.id) ? [stops.get(s.id)!] : []))]),
  )
  function draw(zoom: number) {
    const { size, project, unproject } = projection(zoom)
    const { street, spacing } = transitScale(zoom, 'auto')
    const hubs = new Map<string, Pixel>()
    const lanes = layoutLanes(corridors(zoom), project, street, spacing, hidden, size, size, (name, center) =>
      hubs.set(name, center),
    )
    const features = other.slice()
    // Draw one complete service over another at crossings. Every segment
    // maps back to the original search rows, including direction variants.
    lanes.sort((a, b) => routeLayer(b.id) - routeLayer(a.id))
    for (const { id, points } of lanes) {
      const row = rows.get(id)![0]
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: points.map(unproject) },
        properties: { row, route: id, color: results[row].color ?? byId.get(id)!.color },
      })
    }
    if (zoom >= 10 && zoom < STREET_ZOOM)
      for (const [name, center] of hubs) {
        const row = hubRows.get(name)?.[0]
        if (row === undefined) continue
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: unproject(center) },
          properties: { row, hub: name, letter: exchangeLetters[name] ?? name },
        })
      }
    return { type: 'FeatureCollection' as const, features }
  }
  function hits(features: readonly { properties?: GeoJSON.GeoJsonProperties }[]) {
    // Prefer a transfer over the strokes that meet underneath it.
    const hub = features.find((f) => f.properties?.hub)?.properties?.hub
    const found = new Set<number>()
    if (hub) for (const row of hubRows.get(hub) ?? []) found.add(row)
    else
      for (const { properties: p } of features) {
        if (!p) continue
        for (const row of rows.get(p.route) ?? [p.row]) found.add(row)
      }
    return Array.from(found, (row) => ({ properties: { row } }))
  }
  return { draw, hits, rows }
}

export type FieldTransit = NonNullable<ReturnType<typeof fieldTransit>>

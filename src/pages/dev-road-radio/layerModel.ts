import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import bbox from '@turf/bbox'
import { z } from 'zod'
import { type Atlas, type Point, type Note, type RecordRow, type Filters, pointSource, normalize } from './model'

const text = z.string().max(240)
const link = z.url({ protocol: /^https$/ })
const count = z.number().int().nonnegative()
const point = z.tuple([z.number().min(-140).max(-113), z.number().min(47).max(61)])
export const supplements = z.object({
  coverage: z.array(
    z.object({
      sheet: count,
      referenced: z.boolean(),
      roads: count,
      zones: count,
      heldRoads: count,
      heldZones: count,
      note: text,
    }),
  ),
  markers: z.object({ points: z.array(z.object({ point, km: text })), source: link, licence: link, credit: text }),
  references: z.object({
    signs: z.array(
      z.object({ id: text, road: text, panel: text, location: text, date: text, basis: text, form: text }),
    ),
    checks: z.record(text, z.object({ matched: count, missing: z.array(text) })),
    sources: z.array(link).min(5),
  }),
})
export type Supplements = z.infer<typeof supplements>
export const defaults = { zone: true, road: true, km: false, sign: false, history: false, field: false, labels: true }
export type Visibility = typeof defaults
export const layerNames = {
  zone: 'Channel areas',
  road: 'Road segments',
  km: 'Kilometre markers',
  sign: 'Radio signs',
  history: 'Historical assignments',
  field: 'Field verification',
  labels: 'Printed labels',
}
export const inks = {
  zone: '#0d9488',
  road: '#1d4ed8',
  km: '#d97706',
  sign: '#be185d',
  history: '#7e22ce',
  field: '#065f46',
  labels: '#64748b',
}
export type Kind = keyof Visibility
const meta = z.object({
  id: z.string().regex(/^\d+-(zone|road)-\d+$/),
  date: text,
  sheet: count,
  kind: z.enum(['zone', 'road']),
  channel: text,
  method: text,
  status: z.enum(['Candidate', 'Proposed', 'Conflict']),
  labels: z.array(text).max(200),
})
export type Mark = z.infer<typeof meta>
export type Shape = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Polygon, Mark>
export type Pack = { type: 'FeatureCollection'; version: 1; features: Shape[] }

function path(raw: unknown, ring: boolean) {
  if (!Array.isArray(raw) || raw.length < (ring ? 4 : 2)) throw Error('Missing line or polygon coordinates.')
  for (const p of raw)
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1]) ||
      p[0] < -140 ||
      p[0] > -113 ||
      p[1] < 47 ||
      p[1] > 61
    )
      throw Error('Check the B.C. longitude and latitude.')
  if (ring && (raw[0][0] !== raw[raw.length - 1][0] || raw[0][1] !== raw[raw.length - 1][1]))
    throw Error('Open polygon ring.')
  return raw as Point[]
}
export function readPack(raw: unknown, atlas: Atlas): Pack {
  const root = z
    .object({
      type: z.literal('FeatureCollection'),
      version: z.literal(1),
      features: z
        .array(
          z.object({
            type: z.literal('Feature'),
            geometry: z.object({ type: z.enum(['Polygon', 'LineString']), coordinates: z.unknown() }),
            properties: meta,
          }),
        )
        .min(1)
        .max(25000),
    })
    .parse(raw)
  const ids = new Set<string>()
  const features = root.features.map(({ properties: p, geometry: g }): Shape => {
    const sheet = atlas.sheets.get(p.sheet)
    if (
      !sheet ||
      sheet.date !== p.date ||
      !atlas.channels.has(p.channel) ||
      !p.channel.startsWith('RR-') ||
      ids.has(p.id) ||
      !p.id.startsWith(p.sheet + '-' + p.kind + '-') ||
      (p.kind === 'zone') !== (g.type === 'Polygon') ||
      (p.sheet === 27 && p.status !== 'Proposed') ||
      p.labels.some((id) => {
        const r = atlas.records.get(id)
        return (
          r?.sheet?.id !== p.sheet ||
          r.channel !== p.channel ||
          (r.kind === 'Road') !== (p.kind === 'road') ||
          (r.alternate && p.status !== 'Conflict')
        )
      })
    )
      throw Error('Unknown or inconsistent sheet, channel or label in ' + p.id)
    ids.add(p.id)
    if (g.type === 'LineString')
      return { type: 'Feature', properties: p, geometry: { type: g.type, coordinates: path(g.coordinates, false) } }
    if (!Array.isArray(g.coordinates) || !g.coordinates.length) throw Error('Empty polygon.')
    return {
      type: 'Feature',
      properties: p,
      geometry: { type: g.type, coordinates: g.coordinates.map((ring) => path(ring, true)) },
    }
  })
  return { type: 'FeatureCollection', version: 1, features }
}

export const editions = ['April 2015', 'November 2015', '2016']
const changes = new Map([
  [15, 1],
  [24, 2],
])
export function compareEditions(records: RecordRow[], edition: number) {
  return records
    .filter((r) => r.alternate && r.sheet && changes.has(r.sheet.id))
    .map((r) => ({ ...r, channel: changes.get(r.sheet!.id)! <= edition ? r.alternate! : r.channel }))
}

const bounds = new WeakMap<Shape, number[]>()
/** Return every plausible match, including competing editions and overlapping sheets. */
export function candidatesAt(point: Point, shapes: Shape[]) {
  const [x, y] = point
  return shapes
    .flatMap((shape) => {
      const b = bounds.get(shape) ?? bbox(shape)
      bounds.set(shape, b)
      // A generous prefilter for a 250 m search anywhere in BC.
      if (x < b[0] - 0.006 || x > b[2] + 0.006 || y < b[1] - 0.003 || y > b[3] + 0.003) return []
      const g = shape.geometry
      const distance =
        g.type === 'Polygon'
          ? booleanPointInPolygon({ type: 'Point', coordinates: point }, g)
            ? 0
            : Infinity
          : nearestOnLine(point, g.coordinates as Point[]).distance
      return distance <= 250 ? [{ mark: shape.properties, distance }] : []
    })
    .sort((a, b) => a.distance - b.distance)
}
export const toPoints = (
  rows: { id: string; point?: Point; name: string; subtitle: string }[],
): GeoJSON.FeatureCollection<GeoJSON.Point> => ({
  type: 'FeatureCollection',
  features: rows.flatMap(({ id, point, name, subtitle }) =>
    point
      ? [
          {
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: point },
            properties: { id, name, subtitle },
          },
        ]
      : [],
  ),
})
export function layerData(
  atlas: Atlas,
  extra: Supplements | undefined,
  pack: Pack | undefined,
  f: Filters,
  labels: RecordRow[],
  notes: Note[],
  edition: number,
) {
  const sheetOK = (id: number) =>
    (!f.sheet || Number(f.sheet) === id) && (!f.district || atlas.sheets.get(id)?.districts.includes(f.district))
  const ids = new Set(labels.map((r) => r.id))
  const features = (pack?.features ?? []).filter(
    ({ properties: p }) =>
      sheetOK(p.sheet) &&
      (!f.channel ||
        p.channel === f.channel ||
        p.labels.some((id) => atlas.records.get(id)?.alternate === f.channel)) &&
      (!f.review || p.status === f.review) &&
      (!f.q || p.labels.some((id) => ids.has(id)) || normalize(p.channel) === normalize(f.q)),
  )
  const zone = features.filter((g) => g.properties.kind === 'zone')
  const road = features.filter((g) => g.properties.kind === 'road')
  const history = compareEditions(labels, edition)
  const km = (extra?.markers.points ?? []).map((r, i) => ({
    ...r,
    id: 'km-' + i,
    name: r.km ? 'Km ' + r.km : 'Unnumbered marker',
    subtitle: 'Kootenay Lake · OSM waypoint',
  }))
  const field = notes
    .filter((n) => n.point && (!f.district || n.district === f.district) && (!f.channel || n.channel === f.channel))
    .map((n) => ({ ...n, subtitle: n.channel + ' · ' + (n.finding ?? 'Unverified') }))
  const sign = field.filter((n) => n.sign)
  return {
    zone,
    road,
    km,
    field,
    history,
    sign,
    labels,
    points: { km: toPoints(km), field: toPoints(field), sign: toPoints(sign), history: pointSource(history) },
  }
}
export type Layers = ReturnType<typeof layerData>

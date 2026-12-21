import buffer from '@turf/buffer'
import clipping, { type MultiPolygon } from 'polygon-clipping'
import { reachClass, type ReachEvidence } from './reachClass'

export interface ReachFeature extends ReachEvidence {
  id: string
  name: string
  kind: string
  geometry: GeoJSON.LineString | GeoJSON.Polygon
}

export const RIPARIAN_KEY = {
  'S1–S4': { label: 'S1–S4', color: '#e11d30', shape: 'line' },
  'S5–S6': { label: 'S5–S6', color: '#0059dc', shape: 'line' },
  drainage: { label: 'Non-classified drainage', color: '#0874ea', shape: 'dashed-line' },
  unknown: { label: 'Unclassified stream', color: '#526677', shape: 'dashed-line' },
  break: { label: 'Reach break', color: '#0059dc', shape: 'line', symbol: '∿' },
  reserve: { label: 'Reserve (RRZ)', color: '#ef3749', shape: 'area' },
  management: { label: 'Management (RMZ)', color: '#00a6d6', shape: 'area' },
  sensitive: { label: 'Fish sensitive zone', color: '#f59e0b', shape: 'line', symbol: '•―•' },
} as const
export type RiparianSymbol = keyof typeof RIPARIAN_KEY

function band(line: GeoJSON.LineString, metres: number): MultiPolygon {
  const buffered = buffer({ type: 'Feature', properties: {}, geometry: line }, metres, { units: 'meters', steps: 10 })
  if (!buffered) throw Error('Unable to buffer line')
  const g = buffered.geometry
  return (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as MultiPolygon
}
function joined(a: number[], b: number[]) {
  const east = (a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180)
  return Math.hypot(east, a[1] - b[1]) * 111320 <= 1
}

/** Horizontal centreline approximations. Dissolve zones and give reserve priority across tributaries. */
export function riparianPlan(features: readonly ReachFeature[]): GeoJSON.FeatureCollection {
  const output: GeoJSON.Feature[] = []
  const inner: MultiPolygon[] = [],
    outer: MultiPolygon[] = []
  const ends = new Map<string, { xy: number[]; reach: string }[]>()
  const breaks: number[][] = []
  const add = (geometry: GeoJSON.Geometry, symbol: RiparianSymbol, properties: GeoJSON.GeoJsonProperties = {}) => {
    output.push({ type: 'Feature', geometry, properties: { ...properties, symbol } })
  }
  for (const f of features) {
    if (f.kind !== 'stream' || f.geometry.type !== 'LineString' || f.geometry.coordinates.length < 2) continue
    const r = f.streamReach,
      line = f.geometry
    const { code, group, basis, widths, widthBasis, flags, ...evidence } = reachClass(f)
    const tag = [r?.streamId, r?.reachId].filter(Boolean).join('-')
    const label = [tag, code ? code + (basis === 'provisional' ? '?' : '') : '?'].filter(Boolean).join(' · ')
    if (widths) {
      try {
        const reserve = widths.reserveM > 0 ? band(line, widths.reserveM) : null
        if (widths.managementM > 0) outer.push(band(line, widths.reserveM + widths.managementM))
        if (reserve) inner.push(reserve)
      } catch {
        flags.push('Zone geometry unavailable')
      }
    }
    add(line, group, {
      role: 'reach',
      featureId: f.id,
      name: f.name,
      ...r,
      ...evidence,
      code,
      basis,
      group,
      label,
      sourceClass: f.streamAssessment?.importedClass,
      rrzM: widths?.reserveM ?? null,
      rmzM: widths?.managementM ?? null,
      widthBasis,
      check: flags.join(' · '),
    })
    if (r?.fishSensitive) add(line, 'sensitive', { role: 'sensitive', featureId: f.id })
    for (const xy of [line.coordinates[0], line.coordinates[line.coordinates.length - 1]]) {
      if (r?.fishSensitive) add({ type: 'Point', coordinates: xy }, 'sensitive', { role: 'end', featureId: f.id })
      if (!r?.streamId || !r.reachId) continue
      const prior = ends.get(r.streamId) ?? []
      if (prior.some((p) => p.reach !== r.reachId && joined(p.xy, xy)) && !breaks.some((p) => joined(p, xy))) {
        add({ type: 'Point', coordinates: xy }, 'break', { role: 'break', streamId: r.streamId })
        breaks.push(xy)
      }
      prior.push({ xy, reach: r.reachId })
      ends.set(r.streamId, prior)
    }
  }
  const zone = (coordinates: MultiPolygon, symbol: 'reserve' | 'management') => {
    if (coordinates.length)
      add({ type: 'MultiPolygon', coordinates }, symbol, {
        role: symbol,
        method: 'Horizontal centreline approximation',
      })
  }
  try {
    const reserve = inner.length ? clipping.union(inner[0], ...inner.slice(1)) : []
    const management = outer.length ? clipping.union(outer[0], ...outer.slice(1)) : []
    if (management.length) zone(reserve.length ? clipping.difference(management, reserve) : management, 'management')
    zone(reserve, 'reserve')
  } catch {
    for (const f of output)
      if (f.properties?.role === 'reach')
        f.properties.check = [f.properties.check, 'Zone merge unavailable'].filter(Boolean).join(' · ')
  }
  return { type: 'FeatureCollection', features: output }
}

/** Keep the host map's ordinary stream symbols until a reach has evidence or a plan identifier. */
export function riparianOverlay(features: readonly ReachFeature[]): GeoJSON.FeatureCollection {
  return features.some((f) => f.kind === 'stream' && (f.streamReach || f.streamAssessment || f.reachHydrology))
    ? riparianPlan(features)
    : { type: 'FeatureCollection', features: [] }
}

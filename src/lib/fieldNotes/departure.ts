/** Check the actual in-memory project. Remote overlays and personal library items are never inferred. */
import { inventory, itemCount, mapLabel, terrainSummary, type FieldProject } from './project'
import type { LngLat } from '../geo/mapSketch'
import { checkProjectMap, mapBounds, streetIndex, type ProjectMap } from './projectMaps'
import { planTiles, readPmtilesHeader, validDetail } from './streetTiles'

export type Destination = { label: string; points: readonly LngLat[]; closed?: boolean }
// Clip a straight MapLibre segment in Web Mercator against a convex sheet. A rotated
// sheet's bounding box includes uncovered ground. Merge intervals across adjoining maps.
const project = ([x, y]: LngLat): LngLat => [x, (Math.asinh(Math.tan((y * Math.PI) / 180)) * 180) / Math.PI]
function interval(corners: LngLat[], a: LngLat, b: LngLat) {
  let start = 0,
    end = 1
  for (let i = 0; i < 4; i++) {
    const [x, y] = corners[i]
    const [u, v] = corners[(i + 1) % 4]
    const side = ([px, py]: LngLat) => (u - x) * (py - y) - (v - y) * (px - x)
    const sign = Math.sign(side(corners[(i + 2) % 4]))
    const left = sign * side(a),
      right = sign * side(b)
    if (left < 0 && right < 0) return
    if (left < 0) start = Math.max(start, left / (left - right))
    if (right < 0) end = Math.min(end, left / (left - right))
    if (start > end) return
  }
  return { start, end }
}
/** Keep only the projected corners once a device download has been verified. */
export function verifiedFootprint(m: ProjectMap) {
  checkProjectMap(m)
  if (m.kind !== 'streets') return m.registration.corners.map(project)
  const bounds = mapBounds(m)
  const { maxZoom } = readPmtilesHeader(m.tiles)
  const tiles = streetIndex(m)
  if (!validDetail(maxZoom)) throw Error('Unknown zoom range.')
  const plan = planTiles(bounds, maxZoom)
  if (!plan.tiles.length || plan.tiles.some((t) => !tiles.has(t.id)))
    throw Error('Full rectangular tile coverage could not be verified. Check for missing tiles or a clipped area.')
  const [w, s, e, n] = bounds
  return [project([w, n]), project([e, n]), project([e, s]), project([w, s])]
}
function covered(maps: LngLat[][], { points, closed }: Destination) {
  if (!points.length || !maps.length) return false
  const path = points.map(project)
  if (closed || path.length === 1) path.push(path[0])
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    if (![...a, ...b].every(Number.isFinite) || Math.abs(a[0] - b[0]) > 180) return false
    const spans = maps.flatMap((c) => interval(c, a, b) ?? []).sort((u, v) => u.start - v.start)
    let end = 0
    for (const span of spans) {
      if (span.start > end + 1e-12) return false
      end = Math.max(end, span.end)
      if (end >= 1) break
    }
    if (end < 1) return false
  }
  return true
}
export function checkDeparture(
  p: FieldProject,
  required: ReturnType<typeof inventory> = [],
  extra: Destination[] = [],
  onDisk?: (map: ProjectMap) => boolean,
  downloaded: LngLat[][] = [],
) {
  const problems: string[] = []
  const present = new Map<string, number>()
  for (const { key } of inventory(p)) present.set(key, (present.get(key) ?? 0) + 1)
  for (const { key, label } of required) {
    const left = present.get(key) ?? 0
    if (!left) problems.push('Missing from the opened project · ' + label)
    else present.set(key, left - 1)
  }
  const maps = p.maps ?? []
  const areas = [...downloaded]
  if (!maps.length && !areas.length) problems.push('Attach an offline map.')
  else if (maps.length && !maps[p.activeMap ?? -1]) problems.push('Select an attached map for offline use.')
  for (const m of maps) {
    try {
      if (onDisk && !onDisk(m)) throw Error('Local map files are missing or incomplete. Reopen the project.')
      areas.push(verifiedFootprint(m))
    } catch (e) {
      problems.push(mapLabel(m) + ' · ' + (e as Error).message)
    }
  }
  const ids = new Set(p.notes.map((n) => n.id))
  const destinations = [...extra]
  for (const n of p.notes) {
    const label = n.title || n.kind + ' ' + n.id
    destinations.push({ label, points: n.points, closed: n.kind === 'polygon' })
    for (const q of n.submission?.form.fields ?? []) {
      const value = n.submission?.answers[q.id]
      if (q.type === 'related' && typeof value === 'string' && (!ids.has(value) || value === n.id))
        problems.push(label + ' · missing related record for ' + q.label)
    }
  }
  if (areas.length)
    for (const d of destinations) if (!covered(areas, d)) problems.push('Outside verified map coverage · ' + d.label)
  return {
    problems,
    summary: [
      itemCount(maps.length, 'attached map'),
      ...(downloaded.length ? [itemCount(downloaded.length, 'device map')] : []),
      destinations.length === 1 ? '1 location or path' : destinations.length + ' locations or paths',
      itemCount(p.forms.length, 'template'),
      itemCount(p.sheets.length, 'photo view'),
      terrainSummary(p),
    ].join(' · '),
  }
}
export const departureScope =
  'Checks map extents, points, paths and polygon edges. Check for gaps inside rasters visually. Switch maps where they overlap. Live overlays and separate library items are excluded. Save and reopen the file offline before leaving.'

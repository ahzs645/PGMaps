/**
 * An issued field pack, read on the phone from the KML the road designer writes
 * (`fieldPackKml` in `src/pages/dev-forestry-roads/fieldReview.ts`).
 *
 * The pack's placemarks are read by the designer's own KML reader (`parseKml`). The issue is then
 * rebuilt as a `FieldIssue` so the designer's own rules (`namedCheck`, `stationCandidates`) run on
 * the phone exactly as they will on import.
 *
 * What the KML does not carry is said, never invented:
 * - The issued centreline's chainages are not written in the pack. They are measured along the line
 *   on the phone and pinned to the station ticks, which the pack places every `FIELD_PACK_TICK_M`
 *   from 0, so a reading between ticks is approximate (`chainagesApproximate`). The designer reads
 *   every returned point against its own copy of the issue, never the phone's.
 * - Terrain is not written in the pack; it stays blank.
 * - A check's chainage, station and id come from its own ExtendedData, exactly as issued.
 *
 * Pure: no DOM, React Native or network access.
 */
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import {
  FIELD_CHECK_KINDS,
  FIELD_PACK_TICK_M,
  parseKml,
  type FieldCheck,
  type FieldCheckKind,
  type FieldIssue,
} from '../shared/roadDesigner'

export interface FieldPack {
  issue: FieldIssue
  /** The pack's document name, as the designer wrote it. */
  title: string
  /** Chainages along the issued line are measured on the phone between ticks (see the file note). */
  chainagesApproximate: true
}

const RAD = Math.PI / 180
const METRES_PER_DEGREE = 111_194.93

function metres(a: Coordinate, b: Coordinate) {
  const cos = Math.cos(((a[1] + b[1]) / 2) * RAD)
  return Math.hypot((a[0] - b[0]) * METRES_PER_DEGREE * cos, (a[1] - b[1]) * METRES_PER_DEGREE)
}

/** Distance along a line to the foot of a point, searching forward from `from`. */
function measureOf(line: readonly Coordinate[], along: readonly number[], point: Coordinate, from: number) {
  let best = { measure: along[0], distance: Infinity }
  const cos = Math.cos(point[1] * RAD)
  const local = (c: Coordinate) => [(c[0] - point[0]) * METRES_PER_DEGREE * cos, (c[1] - point[1]) * METRES_PER_DEGREE]
  for (let i = 1; i < line.length; i++) {
    if (along[i] < from) continue
    const [ax, ay] = local(line[i - 1])
    const [bx, by] = local(line[i])
    const dx = bx - ax,
      dy = by - ay
    const span = dx * dx + dy * dy
    const t = span > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / span)) : 0
    const d = Math.hypot(ax + dx * t, ay + dy * t)
    if (d < best.distance) best = { measure: along[i - 1] + (along[i] - along[i - 1]) * t, distance: d }
  }
  return best
}

/**
 * Chainage at each vertex: distance along the line, stretched piecewise so that tick k sits at
 * k × `FIELD_PACK_TICK_M`, as `issueRoad` placed it.
 */
export function calibratedChainages(line: readonly Coordinate[], ticks: readonly Coordinate[]): number[] {
  const along = [0]
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + metres(line[i - 1], line[i]))
  // Pairs of (measured, issued chainage), increasing.
  const pins: [number, number][] = []
  let from = 0
  ticks.forEach((tick, k) => {
    const { measure, distance } = measureOf(line, along, tick, from)
    if (distance > 5) return // a tick off the line is not a pin
    if (pins.length && measure <= pins[pins.length - 1][0]) return
    pins.push([measure, k * FIELD_PACK_TICK_M])
    from = measure
  })
  if (pins.length < 2) return along.map((m) => Math.round(m * 1000) / 1000)
  const at = (m: number) => {
    let i = 1
    while (i < pins.length - 1 && m > pins[i][0]) i++
    const [m0, c0] = pins[i - 1],
      [m1, c1] = pins[i]
    return c0 + ((m - m0) * (c1 - c0)) / (m1 - m0 || 1)
  }
  return along.map((m) => Math.round(Math.max(0, at(m)) * 1000) / 1000)
}

const KIND_BY_LABEL = new Map(
  (Object.entries(FIELD_CHECK_KINDS) as [FieldCheckKind, { label: string }][]).map(([kind, v]) => [v.label, kind]),
)

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** The question a check placemark asks: its description without the station and the closing instruction. */
function questionOf(description: string, station: string) {
  let q = description
  if (station && q.startsWith(`${station}. `)) q = q.slice(station.length + 2)
  return q.replace(/\s*Record observations on your own layer with "[^"]*" in the name\.?\s*$/, '').trim()
}

/** A field pack from its KML text. Throws, naming what is missing, when the file is not one. */
export function readFieldPack(kml: string): FieldPack {
  const collection = parseKml(kml)
  const title = /<Document>\s*<name>([^<]*)<\/name>/.exec(kml)?.[1]?.trim() ?? ''
  const features = collection.features
  const props = (f: GeoJSON.Feature) => (f.properties ?? {}) as Record<string, unknown>
  const road = features.find(
    (f) => f.geometry?.type === 'LineString' && str(props(f).issue_id) && !str(props(f).check_id),
  )
  if (!road)
    throw Error(
      'This file is not a PGMaps field pack: it has no issued centreline. Open the KML from Review → Field review → Issue field pack.',
    )
  const rp = props(road)
  const issueId = str(rp.issue_id)
  const label = str(rp.issue_label)
  if (!label) throw Error('The field pack does not name its issue (issue_label).')
  const centreline = (road.geometry as GeoJSON.LineString).coordinates.map((c) => [c[0], c[1]] as Coordinate)

  const tickFeatures = features.filter(
    (f) => f.geometry?.type === 'Point' && !str(props(f).issue_id) && !str(props(f).check_id),
  )
  const tickPoints = tickFeatures.map((f) => (f.geometry as GeoJSON.Point).coordinates as Coordinate)
  const chainages = calibratedChainages(centreline, tickPoints)
  const ticks = tickFeatures.map((f, k) => ({ chainage: k * FIELD_PACK_TICK_M, label: str(props(f).name) }))

  const checks: FieldCheck[] = []
  for (const f of features) {
    const p = props(f)
    if (!str(p.check_id) || (str(p.issue_id) && str(p.issue_id) !== issueId)) continue
    const kind = KIND_BY_LABEL.get(str(p.kind)) ?? 'other'
    const chainage = Number(p.chainage_m)
    const end = p.end_chainage_m === undefined ? undefined : Number(p.end_chainage_m)
    const station = str(p.station)
    const coordinate: Coordinate =
      f.geometry?.type === 'Point'
        ? ((f.geometry as GeoJSON.Point).coordinates.slice(0, 2) as Coordinate)
        : ((f.geometry as GeoJSON.LineString).coordinates[0].slice(0, 2) as Coordinate)
    checks.push({
      id: str(p.check_id),
      label: str(p.check),
      kind,
      chainage: Number.isFinite(chainage) ? chainage : 0,
      ...(end !== undefined && Number.isFinite(end) ? { endChainage: end } : {}),
      station,
      coordinate,
      question: questionOf(str(p.description), station) || FIELD_CHECK_KINDS[kind].question,
    })
  }

  const issue: FieldIssue = {
    id: issueId,
    label,
    roadId: '',
    roadName: str(rp.road),
    revision: str(rp.revision),
    issuedOn: str(rp.issued_on),
    centreline,
    chainages,
    lengthM: chainages[chainages.length - 1] ?? 0,
    ticks,
    terrain: { name: '', verticalReference: '' },
    checks,
  }
  return { issue, title, chainagesApproximate: true }
}

/** A check's geometry on the map: a point, or the stretch of the issued line a range covers. */
export function checkStretch(issue: FieldIssue, check: FieldCheck): Coordinate[] | null {
  if (check.endChainage === undefined) return null
  const out: Coordinate[] = []
  const { centreline, chainages } = issue
  for (let i = 0; i < centreline.length; i++)
    if (chainages[i] >= check.chainage && chainages[i] <= check.endChainage) out.push(centreline[i])
  return out.length >= 2 ? out : null
}

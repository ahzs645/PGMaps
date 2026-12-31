/**
 * The public transport of anywhere, from OpenStreetMap: every track or street that a line runs on, once, in the
 * colours of its lines (docs/openstreetmap-live.md). Pure and DOM-free.
 */
import { haversineKm } from '../geo'
import { asRecord } from '../library/model'
import { elementsOf, squareBox, type SquareAt } from './squares'

export type TransitKind = 'rail' | 'bus'
type Point = [lng: number, lat: number]

const MODES = { rail: 'subway|light_rail|monorail|tram|funicular|train', bus: 'bus|trolleybus' }

export interface TransitCell {
  ways: TransitWay[]
  stations: { id: number; name: string; at: Point }[]
}
export interface TransitWay {
  id: number
  at: Point[]
  /** One a colour; `null` where no line has one. */
  strokes: (string | null)[]
  /** The lines that run on it. */
  title: string
}

/** Overpass QL for one square: its lines without their shapes, then each track once. */
export function transitQuery(at: SquareAt & { kind: TransitKind }): string {
  const box = squareBox(at)
  return [
    '[out:json][timeout:50];',
    `relation[type=route][route~"^(${MODES[at.kind]})$"](${box})->.r;.r out body qt;`,
    `way(r.r)(${box})[!public_transport][railway!=platform][highway!=platform];out skel geom qt;`,
    at.kind === 'rail' ? `node[railway~"^(station|halt|tram_stop)$"](${box});out body qt;` : '',
  ].join('')
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const COLOUR = /^(#[\da-f]{3}|#[\da-f]{6}|[a-z]{3,20})$/i

/** "JR Yamanote Line (Outer)" and "Toki: Niigata => Tokyo" without which way they go. */
const lineName = (name: string) => name.split(/\s*(?:[:：([（]|-*[=-]>|→|⇒)/)[0].trim()

interface Line {
  ref: string
  name: string
  colour: string | null
}
function readLine(tags: Record<string, unknown>): Line {
  const ref = text(tags.ref)
  const colour = text(tags.colour)
  const own = lineName(text(tags['name:en']) || text(tags.name))
  const bus = tags.route === 'bus' || tags.route === 'trolleybus'
  // The letters on a line's signs help to find it: "JR Yamanote Line (JY)".
  const name = bus ? (ref ? `Bus ${ref}` : own) : /^[A-Z]{1,3}$/.test(ref) && own ? `${own} (${ref})` : own || ref
  return { ref, name, colour: COLOUR.test(colour) ? colour.toLowerCase() : null }
}

/** The lines on one track as a person would list them: once each, whatever services it has. */
function titleOf(lines: Line[]): string {
  const byRef = new Map<string, string>()
  for (const { ref, name } of lines) {
    const known = byRef.get(ref || name)
    if (name && (!known || name.length < known.length)) byRef.set(ref || name, name)
  }
  const names = [...new Set(byRef.values())].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  return names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ')
}

const readPoint = (value: unknown): Point | null => {
  const { lon, lat } = asRecord(value) ?? {}
  return typeof lon === 'number' && typeof lat === 'number' ? [+lon.toFixed(5), +lat.toFixed(5)] : null
}

/** What Overpass answered. */
export function readTransit(answer: unknown): TransitCell {
  const linesOn = new Map<unknown, Line[]>()
  const ways: TransitWay[] = []
  const stations: TransitCell['stations'] = []
  for (const element of elementsOf(answer)) {
    const { type, id, tags, members, geometry } = element
    if (type === 'relation' && Array.isArray(members)) {
      const line = readLine(asRecord(tags) ?? {})
      for (const member of members as unknown[]) {
        const { type: of, ref, role } = asRecord(member) ?? {}
        if (of !== 'way' || text(role).startsWith('platform')) continue
        const known = linesOn.get(ref)
        if (known) known.push(line)
        else linesOn.set(ref, [line])
      }
    } else if (type === 'way' && typeof id === 'number' && Array.isArray(geometry)) {
      const at = geometry.map(readPoint).filter((point) => point !== null)
      if (at.length > 1) ways.push({ id, at: eastward(at), strokes: [], title: '' })
    } else if (type === 'node' && typeof id === 'number') {
      const point = readPoint(element)
      const named = asRecord(tags) ?? {}
      const name = text(named['name:en']) || text(named.name)
      // One station has a point for each company that stops there.
      if (point && name && !stations.some((other) => other.name === name && near(other.at, point)))
        stations.push({ id, name, at: point })
    }
  }
  return {
    ways: ways.flatMap((way) => {
      const on = linesOn.get(way.id)
      if (!on) return []
      const coloured = on.filter(({ colour }) => colour)
      // A named service without a colour runs on the track of a line that has one.
      const lines = coloured.length ? coloured : on
      const strokes = [...new Set(lines.map(({ colour }) => colour))].sort().slice(0, 4)
      return [{ ...way, strokes, title: titleOf(lines) }]
    }),
    stations,
  }
}

const near = (a: Point, b: Point) => haversineKm(a[1], a[0], b[1], b[0]) < 0.6

/** Neighbouring tracks drawn the same way round, so that lines side by side stay on their own side. */
const eastward = (at: Point[]): Point[] => {
  const [from, to] = [at[0], at[at.length - 1]]
  return to[0] < from[0] || (to[0] === from[0] && to[1] < from[1]) ? [...at].reverse() : at
}

/** All that was read of one kind, each track once however many squares it crosses. */
export function transitFeatures(cells: Iterable<TransitCell>): {
  lines: GeoJSON.FeatureCollection
  stations: GeoJSON.FeatureCollection
} {
  const lines: GeoJSON.Feature[] = []
  const stations: GeoJSON.Feature[] = []
  const seen = new Set<number>()
  for (const cell of cells) {
    for (const { id, at, strokes, title } of cell.ways) {
      if (seen.has(id)) continue
      seen.add(id)
      strokes.forEach((colour, n) =>
        lines.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: at },
          properties: { id: `${id}/${n}`, colour, title, side: n - (strokes.length - 1) / 2 },
        }),
      )
    }
    for (const { id, name, at } of cell.stations) {
      // Tracks and stations are numbered apart in OpenStreetMap.
      if (seen.has(-id)) continue
      seen.add(-id)
      stations.push({ type: 'Feature', geometry: { type: 'Point', coordinates: at }, properties: { id, name } })
    }
  }
  return {
    lines: { type: 'FeatureCollection', features: lines },
    stations: { type: 'FeatureCollection', features: stations },
  }
}

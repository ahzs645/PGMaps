import ground from './campus-history-ground.json'
import { standingPieces } from './outdoorPieces'

type LngLat = [number, number]
interface GroundProperties {
  id?: string
  kind: string
  /** In metres, for a line. */
  width?: number
  from?: number
  until?: number
}

/**
 * Roads, lots, paths and trails with the years each was there (`from`, and `until` once gone), and the `area` they
 * cover. Lines have a `width` in metres. Traced from air photos to about a metre. A `walk` is the shape that today's map
 * has (`campus-roads.json`).
 */
export const historyGround = ground as unknown as GeoJSON.FeatureCollection<
  GeoJSON.LineString | GeoJSON.Polygon,
  GroundProperties
>

/** Metres in a degree at the campus. */
const EAST = 65600
const NORTH = 111250
/** A light or a flight of stairs belongs to what is within this of it, in metres. */
const BESIDE = 9
/** Or within this, where nothing is beside it. */
const AROUND = 40
const walked = ['road', 'path', 'walk', 'trail', 'lot', 'paved']

/** Metres from a point to a shape's edge, or 0 inside a polygon. */
function away([x, y]: LngLat, { geometry, properties: { width = 0 } }: (typeof historyGround.features)[number]) {
  const area = geometry.type === 'Polygon'
  const line = (area ? geometry.coordinates[0] : geometry.coordinates) as LngLat[]
  let least = Infinity
  let inside = false
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = [(line[i - 1][0] - x) * EAST, (line[i - 1][1] - y) * NORTH]
    const [bx, by] = [(line[i][0] - x) * EAST, (line[i][1] - y) * NORTH]
    const [dx, dy] = [bx - ax, by - ay]
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)))
    least = Math.min(least, Math.hypot(ax + dx * t, ay + dy * t))
    if (ay > 0 !== by > 0 && ax - (dx * ay) / dy > 0) inside = !inside
  }
  return area && inside ? 0 : Math.max(0, least - (area ? 0 : width / 2))
}

const today = historyGround.features.filter(
  ({ properties: { kind, until } }) => walked.includes(kind) && until === undefined,
)
/**
 * The first year of what stands at a place, for the many things whose dates nobody kept: that of the oldest road, path
 * or lot of today beside it, or around it, or of the nearest one.
 */
export function groundSince(at: LngLat) {
  const near = today.map((feature) => ({ metres: away(at, feature), from: feature.properties.from ?? 0 }))
  const nearest = Math.min(...near.map(({ metres }) => metres))
  const reach = nearest <= BESIDE ? BESIDE : Math.max(AROUND, nearest)
  return Math.min(...near.flatMap(({ metres, from }) => (metres <= reach ? from : [])))
}

/**
 * The first year of the road, path or lot that a place is on or closest to. For what must not stand there before its own
 * lot or path did, however old the road beside that is.
 */
export function ownGroundSince(at: LngLat) {
  const near = today.map((feature) => ({ metres: away(at, feature), from: feature.properties.from ?? 0 }))
  const nearest = Math.min(...near.map(({ metres }) => metres))
  return Math.max(...near.flatMap(({ metres, from }) => (metres <= nearest ? from : [])))
}

/** The first year of each light, flight of stairs, ramp and bench, by its id. A piece can have a later year of its own. */
const standingSince = () =>
  new Map(standingPieces.map(({ id, at, since = 0 }) => [id, Math.max(since, groundSince(at))]))
let since: ReturnType<typeof standingSince> | undefined
/** The lights, stairs, ramps and benches that were not there yet in a year. */
export function notStanding(year: number): ReadonlySet<string> {
  since ??= standingSince()
  return new Set([...since].flatMap(([id, from]) => (from > year ? id : [])))
}

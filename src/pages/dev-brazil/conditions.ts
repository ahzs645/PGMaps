/**
 * What went on round the grid on the snapshot's day: plants out of service, what each made, reservoirs, and fires by
 * the lines. `scripts/brazil-infrastructure/conditions.mjs` writes it. DOM-free.
 */
import { unpackTable, type Line, type PackedTable, type Plant, type Position } from './data'
import { revealZooms } from './detail'

/** A plant on `plantDate`, the last day ONS had measured. */
export interface PlantDay {
  id: string
  /** ONS's MW for the plant and the part of it neither offered nor running at 23:00; null where it lists none. */
  installed: number | null
  out: number | null
  /** How full the plant's own reservoir was, %. */
  reservoir: number | null
  /** Measured MW, 24 hours. */
  output: number[] | null
}
/** Satellite detections close together, drawn as one mark. Times are minutes of the day in Brasília. */
export interface Fire {
  at: Position
  count: number
  first: number
  last: number
  town: string
  state: string
  /** The nearest line within 2 km, by its place in lines.json, and how far. */
  line: number | null
  km: number | null
}
export interface ConditionsFile {
  date: string
  plantDate: string
  plants: PackedTable
  fires: {
    detections: number
    places: number
    lines: Array<[line: number, count: number, marks: Array<[at: number, count: number]>]>
  }
}
/** A line's detections, and where along it (0 to 1, from its path's start) they were. */
export interface LineFire {
  count: number
  marks: ReadonlyArray<{ at: number; count: number }>
}
export interface Conditions {
  date: string
  plantDate: string
  plants: ReadonlyMap<string, PlantDay>
  fires: Omit<ConditionsFile['fires'], 'lines'>
  /** Lines with fire within 2 km, by their place in lines.json, most detections first. */
  lines: ReadonlyMap<number, LineFire>
}

export function readConditions(file: ConditionsFile): Conditions {
  const { detections, places, lines } = file.fires
  return {
    date: file.date,
    plantDate: file.plantDate,
    plants: new Map(unpackTable<PlantDay>(file.plants).map((plant) => [plant.id, plant])),
    fires: { detections, places },
    lines: new Map(
      lines.map(([line, count, marks]) => [
        line,
        { count, marks: marks.map(([at, seen]) => ({ at: at / 10_000, count: seen })) },
      ]),
    ),
  }
}

/** From this share of its size, a plant is marked on the map. Less is common: a dam rests a turbine or two. */
export const OUT_SHARE = 0.25
export const outShare = (plant: PlantDay | undefined) => (plant?.installed ? (plant.out ?? 0) / plant.installed : 0)

/** Fires by a line go first where there is not room for all. */
const FIRE_GAP = 15
export function fireZooms(fires: readonly Fire[]): number[] {
  const order = fires
    .map((_, i) => i)
    .sort((a, b) => Number(fires[a].line === null) - Number(fires[b].line === null) || fires[b].count - fires[a].count)
  return revealZooms(fires, order, FIRE_GAP)
}

/** The country's MW out, of all that ONS lists. */
export function outTotal({ plants }: Conditions) {
  let [out, installed] = [0, 0]
  for (const plant of plants.values()) {
    out += plant.out ?? 0
    installed += plant.installed ?? 0
  }
  return { out, installed }
}

const KM_LAT = 110.57
const KM_LNG = 111.32
const kmBetween = ([x, y]: Position, [a, b]: Position) =>
  Math.hypot((a - x) * KM_LNG * Math.cos((y * Math.PI) / 180), (b - y) * KM_LAT)
/** How near a fire has to be to count as by a line. */
export const NEAR_KM = 2

/** A piece of a line with fire within 2 km of it. Kilometres run from the line's west end, or its north end. */
export interface Stretch {
  /** Ends as shares of the line, from the end the kilometres run from. */
  from: number
  to: number
  fromKm: number
  toKm: number
  count: number
  at: Position
  path: Position[][]
}
export interface LineStretches {
  km: number
  /** Which end the kilometres start at. */
  start: 'west' | 'north'
  stretches: Stretch[]
}

/** Between two distances along a path in km, the points of it. */
function cut(path: Line['path'], from: number, to: number): Position[][] {
  let along = 0
  const pieces: Position[][] = []
  for (const part of path) {
    const piece: Position[] = []
    for (let i = 1; i < part.length; i++) {
      const [a, b] = [part[i - 1], part[i]]
      const length = kmBetween(a, b)
      const [low, high] = [Math.max(from, along), Math.min(to, along + length)]
      if (length && low < high) {
        const point = (km: number): Position => {
          const share = (km - along) / length
          return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]
        }
        if (!piece.length) piece.push(point(low))
        piece.push(point(high))
      }
      along += length
    }
    if (piece.length) pieces.push(piece)
  }
  return pieces
}

/** Where along a line the fires were: 2 km either side of each, those that touch joined. */
export function stretchesOf({ path }: Line, { marks }: LineFire): LineStretches {
  const km = path.reduce(
    (sum, part) => sum + part.reduce((length, point, i) => (i ? length + kmBetween(part[i - 1], point) : 0), 0),
    0,
  )
  const runs: Array<{ from: number; to: number; count: number }> = []
  for (const { at, count } of marks) {
    const [from, to] = [Math.max(0, at * km - NEAR_KM), Math.min(km, at * km + NEAR_KM)]
    const last = runs.at(-1)
    if (last && from <= last.to) {
      last.to = to
      last.count += count
    } else runs.push({ from, to, count })
  }
  const [first, last] = [path[0][0], path.at(-1)!.at(-1)!]
  const start = Math.abs(last[0] - first[0]) >= Math.abs(last[1] - first[1]) ? 'west' : 'north'
  const backwards = start === 'west' ? first[0] > last[0] : first[1] < last[1]
  const stretches = runs.map(({ from, to, count }): Stretch => {
    const [near, far] = backwards ? [km - to, km - from] : [from, to]
    const middle = cut(path, Math.max(0, (from + to) / 2 - 0.05), Math.min(km, (from + to) / 2 + 0.05))
    return {
      from: near / km,
      to: far / km,
      fromKm: near,
      toKm: far,
      count,
      at: middle[0]?.[0] ?? first,
      path: cut(path, from, to),
    }
  })
  return { km, start, stretches: backwards ? stretches.reverse() : stretches }
}

export interface PlantOut {
  type: 'plant'
  id: number
  item: Plant
  out: number
  installed: number
  share: number
}
export interface LineNearFire {
  type: 'line'
  id: number
  item: Line
  /** The route's name, without its circuit. */
  name: string
  count: number
  along: LineStretches
}

/** Plants with much of them out, the most MW first. */
export function plantsOut({ plants: days }: Conditions, plants: readonly Plant[]): PlantOut[] {
  return plants
    .flatMap((item, id) => {
      const day = days.get(item.id)
      const share = outShare(day)
      return share >= OUT_SHARE
        ? [{ type: 'plant' as const, id, item, out: day!.out!, installed: day!.installed!, share }]
        : []
    })
    .sort((a, b) => b.out - a.out)
}

/** Lines with fire by them, the most detections first. Circuits side by side pass the same fires, so a route is listed once. */
export function linesNearFire({ lines: near }: Conditions, lines: readonly Line[]): LineNearFire[] {
  const routes = new Map<string, LineNearFire>()
  for (const [id, fire] of near) {
    const item = lines[id]
    const name = item.name.replace(/, C\d+$/, '')
    // Its other circuit may be named from the other end.
    const key =
      name
        .replace(/^LT \S+ kV /, '')
        .split(' - ')
        .sort()
        .join(' - ') + item.kv
    if (!routes.has(key))
      routes.set(key, { type: 'line', id, item, name, count: fire.count, along: stretchesOf(item, fire) })
  }
  return [...routes.values()]
}

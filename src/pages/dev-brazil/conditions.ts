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
  fires: { detections: number; places: number; lines: Array<[line: number, count: number, at: [number, number]]> }
}
export interface Conditions {
  date: string
  plantDate: string
  plants: ReadonlyMap<string, PlantDay>
  fires: Omit<ConditionsFile['fires'], 'lines'>
  /** Lines with fire within 2 km, by their place in lines.json: the detections, and where most of them were. */
  lines: ReadonlyMap<number, { count: number; at: Position }>
}

export function readConditions(file: ConditionsFile): Conditions {
  const { detections, places, lines } = file.fires
  return {
    date: file.date,
    plantDate: file.plantDate,
    plants: new Map(unpackTable<PlantDay>(file.plants).map((plant) => [plant.id, plant])),
    fires: { detections, places },
    lines: new Map(lines.map(([line, count, [x, y]]) => [line, { count, at: [x / 10_000, y / 10_000] }])),
  }
}

/** From this share of its size, a plant is marked on the map. Less is common: a dam rests a turbine or two. */
export const OUT_SHARE = 0.25
export const outShare = (plant: PlantDay | undefined) => (plant?.installed ? (plant.out ?? 0) / plant.installed : 0)

/** Fires keep more room between them than plants, and those by a line go first. */
const FIRE_GAP = 38
export function fireZooms(fires: readonly Fire[]): number[] {
  const order = fires
    .map((_, i) => i)
    .sort((a, b) => Number(fires[a].line === null) - Number(fires[b].line === null) || fires[b].count - fires[a].count)
  return revealZooms(fires, order, FIRE_GAP)
}

export type Highlight =
  | { type: 'plant'; id: number; item: Plant; out: number; share: number }
  | { type: 'line'; id: number; item: Line; at: Position; name: string; count: number }

/** The most worth looking at: the plants with the most MW out, and the lines with the most fire by them. */
export function highlights(
  { plants: days, lines: near }: Conditions,
  plants: readonly Plant[],
  lines: readonly Line[],
  each = 3,
): Highlight[] {
  const out = plants
    .flatMap((item, id) => {
      const day = days.get(item.id)
      const share = outShare(day)
      return share >= OUT_SHARE ? [{ type: 'plant' as const, id, item, out: day!.out!, share }] : []
    })
    .sort((a, b) => b.out - a.out)
  // Circuits side by side pass the same fires, so a route is listed once.
  const routes = new Map<string, Highlight>()
  for (const [id, { count, at }] of near) {
    const name = lines[id].name.replace(/, C\d+$/, '')
    if (!routes.has(name)) routes.set(name, { type: 'line', id, item: lines[id], at, name, count })
  }
  return [...out.slice(0, each), ...[...routes.values()].slice(0, each)]
}

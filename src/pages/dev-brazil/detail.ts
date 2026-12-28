/**
 * What the map adds at each zoom. Plants and assets are thinned by room, not by size alone: from afar the largest in
 * each area show, and closer in the next largest join between them until all are drawn. DOM-free.
 */
import type { Asset, Plant, Position } from './data'

/** From here in, every plant and asset is drawn. */
export const ALL_ZOOM = 11
const FIRST_ZOOM = 2
/** Pixels kept clear round each mark. */
const PLANT_GAP = 12
const ASSET_GAP = 58
/** The large power plants among the assets repeat the plants' own circles, so their diamonds wait until here. */
const ENERGY_ZOOM = 7

/** Layers that come on by themselves with the zoom, until someone sets them by hand. */
export const AUTO_LAYERS = {
  fires: 5,
  substations: 6,
  motorways: 8,
  dataCentres: 9,
  distribution: 10,
  railways: 11,
} as const

const project = ([lng, lat]: Position, world: number): Position => [
  ((lng + 180) / 360) * world,
  (0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * world,
]

/**
 * The whole zoom each record first shows at. `order` lists them most important first; one shows once nothing already
 * shown is within `gap` pixels, and never before `floor`.
 */
export function revealZooms(
  records: ReadonlyArray<{ at: Position }>,
  order: readonly number[],
  gap: number,
  floor: (index: number) => number = () => FIRST_ZOOM,
): number[] {
  const from = records.map(() => ALL_ZOOM)
  let waiting = [...order]
  const shown: number[] = []
  for (let zoom = FIRST_ZOOM; zoom < ALL_ZOOM; zoom++) {
    const world = 512 * 2 ** zoom
    const cells = new Map<string, Position[]>()
    const cell = (value: number) => Math.floor(value / gap)
    const put = (at: Position) => {
      const key = `${cell(at[0])},${cell(at[1])}`
      cells.set(key, [...(cells.get(key) ?? []), at])
    }
    const crowded = ([x, y]: Position) => {
      for (let i = cell(x) - 1; i <= cell(x) + 1; i++)
        for (let j = cell(y) - 1; j <= cell(y) + 1; j++)
          if (cells.get(`${i},${j}`)?.some(([a, b]) => Math.hypot(a - x, b - y) < gap)) return true
      return false
    }
    for (const index of shown) put(project(records[index].at, world))
    waiting = waiting.filter((index) => {
      const at = project(records[index].at, world)
      if (zoom < floor(index) || crowded(at)) return true
      put(at)
      shown.push(index)
      from[index] = zoom
      return false
    })
  }
  return from
}

export function plantZooms(plants: readonly Plant[]): number[] {
  // Works and licences come after what runs, so turning them on hides no operating plant.
  const order = plants.map((_, i) => i).sort((a, b) => plants[a].phase - plants[b].phase || plants[b].mw - plants[a].mw)
  return revealZooms(plants, order, PLANT_GAP, (i) => (plants[i].mw >= 30 ? FIRST_ZOOM : plants[i].mw >= 5 ? 5 : 7))
}

/** Sectors measure in different units, so each sector's largest goes first, then each one's second, and so on. */
export function assetZooms(assets: readonly Asset[]): number[] {
  const seen: Record<string, number> = {}
  const rank = new Map<number, number>()
  const bySize = assets.map((_, i) => i).sort((a, b) => (assets[b].value ?? 0) - (assets[a].value ?? 0))
  for (const i of bySize) rank.set(i, (seen[assets[i].sector] = (seen[assets[i].sector] ?? 0) + 1))
  const order = [...bySize].sort((a, b) => rank.get(a)! - rank.get(b)!)
  return revealZooms(assets, order, ASSET_GAP, (i) => (assets[i].sector === 'energy' ? ENERGY_ZOOM : FIRST_ZOOM))
}

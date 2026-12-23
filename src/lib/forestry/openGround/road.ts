/** How far a piece of open ground is from the nearest mapped road, in a straight line. DOM- and network-free. */
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { isGrownIn, type AtlasRoad } from '../roadAtlas'
import type { Grid, Piece } from './grid'

/** Roads are looked for this far out. */
export const ROAD_REACH_M = 5000
/** Edge cells compared at most. A long edge is thinned evenly, which can add a few cells to the distance. */
const MOST_EDGE = 1500

/** A road has to be followed this many cells inside before it is said to run through. */
const THROUGH = 4

export interface NearRoad {
  /** 0 where a road touches the ground. */
  metres: number
  /** It runs through the ground, and not only along its edge. */
  through: boolean
  name?: string
  /** Where it runs, to draw. */
  line: AtlasRoad['line']
}
export interface NearRoads {
  road?: NearRoad
  /** A grown-in road is closer than that one, or is the only one in reach. */
  grownIn: boolean
}

export function nearestRoad(grid: Grid, { has }: Pick<Piece, 'has'>, roads: readonly AtlasRoad[]): NearRoads {
  const { x, y, cell, cols, rows } = grid
  const edge: [number, number][] = []
  for (let r = 0, i = 0; r < rows; r++)
    for (let c = 0; c < cols; c++, i++) {
      if (!has(i)) continue
      if (r && c && r < rows - 1 && c < cols - 1 && has(i - 1) && has(i + 1) && has(i - cols) && has(i + cols)) continue
      edge.push([x + (c + 0.5) * cell, y + (rows - r - 0.5) * cell])
    }
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [px, py] of edge) {
    west = Math.min(west, px)
    east = Math.max(east, px)
    south = Math.min(south, py)
    north = Math.max(north, py)
  }
  const step = Math.max(1, Math.ceil(edge.length / MOST_EDGE))
  const points = edge.filter((_, i) => i % step === 0)
  const inside = (ax: number, ay: number) => {
    const col = Math.floor((ax - x) / cell)
    const row = rows - 1 - Math.floor((ay - y) / cell)
    return col >= 0 && col < cols && row >= 0 && row < rows && has(row * cols + col)
  }

  function nearest(among: readonly AtlasRoad[]): NearRoad | undefined {
    let best: NearRoad | undefined
    let most = 0
    for (const { name, line: degrees } of among) {
      const line = degrees.map(([lng, lat]) => lngLatToAlbers(lng, lat))
      let within = 0
      for (let k = 1; k < line.length; k++) {
        const [[ax, ay], [bx, by]] = [line[k - 1], line[k]]
        // How far the two boxes are apart. Most roads are out of the running by that alone.
        const apart = Math.hypot(
          Math.max(0, west - Math.max(ax, bx), Math.min(ax, bx) - east),
          Math.max(0, south - Math.max(ay, by), Math.min(ay, by) - north),
        )
        if (apart > (best?.metres ?? ROAD_REACH_M) + cell) continue
        const [dx, dy] = [bx - ax, by - ay]
        const long = Math.hypot(dx, dy)
        // A road wholly inside is nowhere near the edge, so it is followed a cell at a time.
        for (let s = 0, n = Math.max(1, Math.ceil(long / cell)); s < n; s++)
          if (inside(ax + (dx * (s + 0.5)) / n, ay + (dy * (s + 0.5)) / n)) within += long / n / cell
        if (within || best?.metres === 0) continue
        for (const [px, py] of points) {
          const t = long ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (long * long))) : 0
          const metres = Math.hypot(ax + t * dx - px, ay + t * dy - py)
          if (!best || metres < best.metres) best = { metres, through: false, name, line: degrees }
        }
      }
      if (within > most) {
        most = within
        best = { metres: 0, through: within >= THROUGH, name, line: degrees }
      }
    }
    return best && best.metres <= ROAD_REACH_M ? best : undefined
  }

  const drivable = roads.filter((r) => r.kind !== 'ferry')
  const road = nearest(drivable.filter((r) => !isGrownIn(r)))
  const old = nearest(drivable.filter(isGrownIn))
  return { road, grownIn: !!old && (!road || old.metres < road.metres) }
}

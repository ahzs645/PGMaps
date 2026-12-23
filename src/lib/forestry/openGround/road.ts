/** How far a piece of open ground is from the nearest mapped road, in a straight line. DOM- and network-free. */
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { isGrownIn, type AtlasRoad } from '../roadAtlas'
import type { Grid, Piece } from './grid'

/** Roads are looked for this far out. */
export const ROAD_REACH_M = 5000
/** Edge cells compared at most. A long edge is thinned evenly, which can add a few cells to the distance. */
const MOST_EDGE = 1500

export interface NearRoad {
  /** 0 where a road is inside or against the ground. */
  metres: number
  name?: string
}
export function nearestRoad(grid: Grid, piece: Piece, roads: readonly AtlasRoad[]): NearRoad | undefined {
  const { x, y, cell, cols, rows } = grid
  const { has } = piece
  const edge: [number, number][] = []
  for (let r = 0, i = 0; r < rows; r++)
    for (let c = 0; c < cols; c++, i++) {
      if (!has(i)) continue
      if (r && c && r < rows - 1 && c < cols - 1 && has(i - 1) && has(i + 1) && has(i - cols) && has(i + cols)) continue
      edge.push([x + (c + 0.5) * cell, y + (rows - r - 0.5) * cell])
    }
  const step = Math.max(1, Math.ceil(edge.length / MOST_EDGE))
  const points = edge.filter((_, i) => i % step === 0)
  let best: NearRoad | undefined
  for (const road of roads) {
    if (isGrownIn(road) || road.kind === 'ferry') continue
    const line = road.line.map(([lng, lat]) => lngLatToAlbers(lng, lat))
    for (let k = 1; k < line.length; k++) {
      const [ax, ay] = line[k - 1]
      const [dx, dy] = [line[k][0] - ax, line[k][1] - ay]
      const long = Math.hypot(dx, dy)
      // A road wholly inside is nowhere near the edge, so it is followed a cell at a time.
      for (let s = 0, n = Math.ceil(long / cell); s <= n; s++) {
        const col = Math.floor((ax + (dx * s) / (n || 1) - x) / cell)
        const row = rows - 1 - Math.floor((ay + (dy * s) / (n || 1) - y) / cell)
        if (col >= 0 && col < cols && row >= 0 && row < rows && has(row * cols + col))
          return { metres: 0, name: road.name }
      }
      for (const [px, py] of points) {
        const t = long ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (long * long))) : 0
        const metres = Math.hypot(ax + t * dx - px, ay + t * dy - py)
        if (!best || metres < best.metres) best = { metres, name: road.name }
      }
    }
  }
  return best && best.metres <= ROAD_REACH_M ? best : undefined
}

/** Which squares of the campus a floor covers, so that the ground outdoors is not drawn through its rooms. No DOM. */
import type { Solid } from './solid'

const CELL = 0.25
export interface Footprint {
  /** The west and north side, metres, and the metres to a square. */
  corner: readonly [number, number]
  cell: number
  across: number
  down: number
  /** 255 where there is a floor or a ceiling, row by row from the north. */
  cells: Uint8Array
}

export function footprint(parts: readonly Pick<Solid, 'positions' | 'indices'>[]): Footprint {
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { positions: p } of parts)
    for (let i = 0; i < p.length; i += 3) {
      west = Math.min(west, p[i])
      east = Math.max(east, p[i])
      north = Math.min(north, p[i + 2])
      south = Math.max(south, p[i + 2])
    }
  if (!(east > west)) return { corner: [0, 0], cell: CELL, across: 1, down: 1, cells: new Uint8Array(1) }
  const across = Math.ceil((east - west) / CELL) + 1
  const down = Math.ceil((south - north) / CELL) + 1
  const cells = new Uint8Array(across * down)
  for (const { positions: p, indices } of parts)
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const at = 3 * indices[i + k]
        return [(p[at] - west) / CELL, (p[at + 2] - north) / CELL]
      })
      const rows = corners.map(([, z]) => z)
      // Along each row, from side to side of the triangle.
      for (let row = Math.floor(Math.min(...rows)); row <= Math.max(...rows); row++) {
        const z = row + 0.5
        let [from, to] = [Infinity, -Infinity]
        corners.forEach(([ax, az], k) => {
          const [bx, bz] = corners[(k + 1) % 3]
          if (az > z === bz > z) return
          const x = ax + ((z - az) / (bz - az)) * (bx - ax)
          from = Math.min(from, x)
          to = Math.max(to, x)
        })
        if (to > from) cells.fill(255, row * across + Math.floor(from), row * across + Math.floor(to) + 1)
      }
    }
  return { corner: [west, north], cell: CELL, across, down, cells }
}

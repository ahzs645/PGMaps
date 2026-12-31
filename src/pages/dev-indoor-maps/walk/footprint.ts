/** Which squares of the campus a floor covers, so that the ground outdoors is not drawn through its rooms. No DOM. */
import type { Solid } from './solid'

const CELL = 0.25
export interface Footprint {
  /** The west and north side, metres, and the metres to a square. */
  corner: readonly [number, number]
  cell: number
  across: number
  down: number
  /** 255 where it covers the ground, row by row from the north. */
  cells: Uint8Array
}

/** Whether it covers a place. */
export function covers({ corner: [west, north], cell, across, down, cells }: Footprint, x: number, z: number) {
  const [column, row] = [Math.floor((x - west) / cell), Math.floor((z - north) / cell)]
  return column >= 0 && row >= 0 && column < across && row < down && cells[row * across + column] === 255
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
        // Only squares whose middle it covers, or the ground would end short of the wall, with a gap before a glass door.
        const [first, end] = [Math.ceil(from - 0.5), Math.ceil(to - 0.5)]
        if (end > first) cells.fill(255, row * across + first, row * across + end)
      }
    }
  return { corner: [west, north], cell: CELL, across, down, cells }
}

/** Gaps in a floor up to twice this wide, such as those under walls, still belong to its rooms. */
const NEAR = 1
/** Gives `value` to the squares that have it within `NEAR`, along the rows and then along the columns. */
function spread(cells: Uint8Array, across: number, value: number) {
  const reach = Math.round(NEAR / CELL)
  const down = cells.length / across
  const pass = (from: Uint8Array, lines: number, length: number, at: (line: number, k: number) => number) => {
    const to = from.slice()
    for (let line = 0; line < lines; line++) {
      let last = -Infinity
      for (let k = 0; k < length + reach; k++) {
        if (k < length && from[at(line, k)] === value) last = k
        const here = k - reach
        if (here >= 0 && last >= here - reach) to[at(line, here)] = value
      }
    }
    return to
  }
  const rows = pass(cells, down, across, (line, k) => line * across + k)
  return pass(rows, across, down, (line, k) => k * across + line)
}

/** Holes in the rooms smaller than this, square metres, are under walls. A courtyard is larger. */
const HOLE = 1
/** Fills the small holes that have rooms all round. */
function withoutHoles(cells: Uint8Array, across: number) {
  const seen = cells.slice()
  for (let start = 0; start < cells.length; start++) {
    if (seen[start]) continue
    const hole = [start]
    let open = false
    seen[start] = 1
    for (const cell of hole) {
      const column = cell % across
      if (!column || column === across - 1 || cell < across || cell >= cells.length - across) open = true
      else
        for (const next of [cell - 1, cell + 1, cell - across, cell + across])
          if (!seen[next]) seen[hole[hole.push(next) - 1]] = 1
    }
    if (!open && hole.length * CELL ** 2 < HOLE) for (const cell of hole) cells[cell] = 255
  }
  return cells
}

/** Where the rooms of a floor are: under its ceilings, but not under the roof of a porch, which has no floor. */
export function roomsOf(parts: readonly Pick<Solid, 'id' | 'positions' | 'indices'>[]): Footprint {
  const of = (...ids: string[]) => parts.filter(({ id }) => ids.includes(id))
  const all = footprint(of('floor', 'ceiling'))
  const floor = footprint(of('floor'))
  if (!floor.cells.some(Boolean)) return all
  const [right, below] = [0, 1].map((k) => Math.round((floor.corner[k] - all.corner[k]) / CELL))
  const cells = new Uint8Array(all.cells.length)
  for (let row = 0; row < floor.down; row++)
    for (let k = 0; k < floor.across; k++)
      if (floor.cells[row * floor.across + k] && row + below < all.down && k + right < all.across)
        cells[(row + below) * all.across + k + right] = 255
  const near = spread(spread(cells, all.across, 255), all.across, 0)
  return {
    ...all,
    cells: withoutHoles(
      all.cells.map((cell, i) => cell && (near[i] || cells[i])),
      all.across,
    ),
  }
}

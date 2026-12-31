/**
 * Where a person can stand and what stops them, straight from the triangles that are drawn: a floor, a deck, a step
 * and the ground hold them up, and whatever stands between their knees and their head keeps them out. No DOM.
 */
import type { Solid } from './solid'

/** Metres: how high a step may be, how tall and how wide a person is, and how far they drop without a floor. */
export const STEP = 0.45
const HEAD = 1.75
export const GIRTH = 0.28
const DROP = 4

const CELL = 2
/** A face this level can be stood on: its normal's upright part. */
const LEVEL = 0.6

export type Place = [x: number, y: number, z: number]

type Drawn = Pick<Solid, 'positions' | 'indices' | 'passed'>
/** Which triangles are near each square of the campus, as lists that a worker can hand over. */
export interface Footholds {
  box: [west: number, north: number, east: number, south: number]
  across: number
  down: number
  starts: Uint32Array
  /** Where each triangle starts in the `indices` of its part, and which part that is. */
  corners: Uint32Array
  owners: Uint8Array
}
const squares = ({ box: [west, north], across, down }: Pick<Footholds, 'box' | 'across' | 'down'>) => ({
  column: (x: number) => Math.min(across - 1, Math.max(0, Math.floor((x - west) / CELL))),
  row: (z: number) => Math.min(down - 1, Math.max(0, Math.floor((z - north) / CELL))),
})

export function footholds(parts: readonly Drawn[]): Footholds {
  const box: Footholds['box'] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { positions } of parts)
    for (let i = 0; i < positions.length; i += 3) {
      box[0] = Math.min(box[0], positions[i])
      box[1] = Math.min(box[1], positions[i + 2])
      box[2] = Math.max(box[2], positions[i])
      box[3] = Math.max(box[3], positions[i + 2])
    }
  const across = Math.max(1, Math.floor((box[2] - box[0]) / CELL) + 1)
  const down = Math.max(1, Math.floor((box[3] - box[1]) / CELL) + 1)
  const { column, row } = squares({ box, across, down })
  // Counted first and filled after, so that a large campus takes a few lists and not a million.
  const starts = new Uint32Array(across * down + 1)
  const each = (visit: (cell: number, part: number, corner: number) => void) =>
    parts.forEach(({ positions: p, indices, passed }, part) => {
      if (passed) return
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
        const right = column(Math.max(p[a], p[b], p[c]) + GIRTH)
        const low = row(Math.max(p[a + 2], p[b + 2], p[c + 2]) + GIRTH)
        for (let k = column(Math.min(p[a], p[b], p[c]) - GIRTH); k <= right; k++)
          for (let r = row(Math.min(p[a + 2], p[b + 2], p[c + 2]) - GIRTH); r <= low; r++)
            visit(r * across + k, part, i)
      }
    })
  each((cell) => starts[cell + 1]++)
  for (let i = 0; i < across * down; i++) starts[i + 1] += starts[i]
  const next = starts.slice()
  const corners = new Uint32Array(starts[across * down])
  const owners = new Uint8Array(corners.length)
  each((cell, part, corner) => {
    owners[next[cell]] = part
    corners[next[cell]++] = corner
  })
  return { box, across, down, starts, corners, owners }
}

/** `parts` are the ones that `held` was made of, in the same order. */
export function footing(parts: readonly Drawn[], held: Footholds = footholds(parts)) {
  const [west, north, east, south] = held.box
  const { across, starts, corners, owners } = held
  const { column, row } = squares(held)
  const p = new Float32Array(9)
  const near = (x: number, z: number, visit: () => void) => {
    if (x < west || x > east || z < north || z > south) return
    const cell = row(z) * across + column(x)
    for (let k = starts[cell]; k < starts[cell + 1]; k++) {
      const { positions, indices } = parts[owners[k]]
      for (let c = 0; c < 9; c++) p[c] = positions[3 * indices[corners[k] + Math.floor(c / 3)] + (c % 3)]
      visit()
    }
  }
  const upright = () => {
    const [ax, ay, az] = [p[3] - p[0], p[4] - p[1], p[5] - p[2]]
    const [bx, by, bz] = [p[6] - p[0], p[7] - p[1], p[8] - p[2]]
    const [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
    return Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1)
  }

  /** The highest thing to stand on at a place that is no more than `up` over `from`. */
  const under = (x: number, z: number, from: number, up = STEP, drop = DROP) => {
    let best: number | undefined
    near(x, z, () => {
      const [ax, az, bx, bz, cx, cz] = [p[0], p[2], p[3], p[5], p[6], p[8]]
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
      if (Math.abs(area) < 1e-9) return
      const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area
      const w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area
      if (v < -1e-4 || w < -1e-4 || v + w > 1.0001) return
      const y = p[1] + v * (p[4] - p[1]) + w * (p[7] - p[1])
      if (y > from + up || y < from - drop || (best !== undefined && y <= best) || upright() < LEVEL) return
      best = y
    })
    return best
  }

  /** The way out of whatever is within `GIRTH` of someone who stands at `foot`, as a move, or none. */
  const push = (x: number, z: number, foot: number): [number, number] | undefined => {
    const [least, most] = [foot + STEP + 0.02, foot + HEAD]
    const hits: [deep: number, dx: number, dz: number, high: number][] = []
    near(x, z, () => {
      let deepest = 0
      const [low, high] = [Math.min(p[1], p[4], p[7]), Math.max(p[1], p[4], p[7])]
      if (high < least || low > most) return
      // The part of the triangle between knee and head, flat on the ground.
      let shape: number[][] = [0, 3, 6].map((k) => [p[k], p[k + 1], p[k + 2]])
      for (const [height, way] of [
        [least, 1],
        [most, -1],
      ]) {
        const kept: number[][] = []
        shape.forEach((a, k) => {
          const b = shape[(k + 1) % shape.length]
          const [da, db] = [way * (a[1] - height), way * (b[1] - height)]
          if (da >= 0) kept.push(a)
          if (da * db < 0) kept.push(a.map((v, c) => v + ((b[c] - v) * da) / (da - db)))
        })
        shape = kept
      }
      shape.forEach((a, k) => {
        const b = shape[(k + 1) % shape.length]
        const [dx, dz] = [b[0] - a[0], b[2] - a[2]]
        const run = dx * dx + dz * dz
        const t = run ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[2]) * dz) / run)) : 0
        const [ox, oz] = [x - a[0] - t * dx, z - a[2] - t * dz]
        const far = Math.hypot(ox, oz)
        const deep = GIRTH - far
        if (deep <= deepest || far < 1e-6) return
        if (deepest) hits.pop()
        deepest = deep
        hits.push([deep, ox / far, oz / far, high])
      })
    })
    hits.sort((a, b) => b[0] - a[0])
    // On a steep stair the second step ahead is over the knee and within reach. From the step before it, it is not.
    const climbs = ([deep, dx, dz, high]: (typeof hits)[number]) => {
      if (high > foot + 2 * STEP) return false
      const reach = GIRTH - deep - 0.02
      const step = under(x - dx * reach, z - dz * reach, foot)
      return step !== undefined && step > foot + 0.05 && high <= step + STEP
    }
    const hit = hits.find((each) => !climbs(each))
    return hit && [hit[1] * hit[0], hit[2] * hit[0]]
  }

  /**
   * One step from a place, by `dx` and `dz`: along a wall where one is in the way, up a stair, down a slope, and
   * never off a roof or into the void. Long steps are taken a little at a time, so no wall is jumped.
   */
  const walk = ([x, y, z]: Place, dx: number, dz: number): Place => {
    const parts = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.15))
    for (let k = 0; k < parts; k++) {
      let [nx, nz] = [x + dx / parts, z + dz / parts]
      let free = false
      for (let round = 0; round < 4 && !free; round++) {
        const move = push(nx, nz, y)
        if (!move) free = true
        else {
          nx += move[0] * 1.02
          nz += move[1] * 1.02
        }
      }
      const floor = free ? under(nx, nz, y) : undefined
      if (floor === undefined) continue
      ;[x, y, z] = [nx, floor, nz]
    }
    return [x, y, z]
  }
  return { under, push, walk }
}
export type Footing = ReturnType<typeof footing>

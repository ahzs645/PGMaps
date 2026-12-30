/**
 * Loose rings as polygons with their holes, for a map, which fills polygons. The one copy for the site: the coast and
 * the floors of the campus use it. No DOM or network access.
 */
import { pointInRing } from './pointInRing'

type Ring = readonly (readonly [number, number])[]

function inside([x, y]: readonly [number, number], ring: Ring) {
  return pointInRing(x, y, ring)
}

const signedArea = (ring: Ring) => {
  let total = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    total += x1 * y2 - x2 * y1
  }
  return total / 2
}

/** Rings with more vertices than this are point-tested through a banded edge index. */
const BANDED_RING_VERTICES = 256

/**
 * A point-in-ring test over edges grouped into horizontal bands, so a test reads only the edges
 * that span its latitude. It answers exactly as `inside`: the same edges, the same crossing rule.
 */
function bandedRing(ring: Ring, box: readonly number[]) {
  const bands = Math.max(1, Math.min(4096, Math.ceil(ring.length / 8)))
  const [, y0, , y1] = box
  const height = y1 - y0 || 1
  const bandOf = (y: number) => Math.min(bands - 1, Math.max(0, Math.floor(((y - y0) / height) * bands)))
  const members: number[][] = Array.from({ length: bands }, () => [])
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [low, high] = ring[i][1] < ring[j][1] ? [ring[i][1], ring[j][1]] : [ring[j][1], ring[i][1]]
    for (let band = bandOf(low); band <= bandOf(high); band++) members[band].push(i)
  }
  return ([x, y]: readonly [number, number]) => {
    if (y < y0 || y > y1) return false
    let hit = false
    for (const i of members[bandOf(y)]) {
      const j = i === 0 ? ring.length - 1 : i - 1
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
}

/**
 * Rings as polygons with holes, for MapLibre, which fills polygons rather than even-odd paths.
 * The build writes outer rings and holes with opposite windings (6,015 and 1,153 for BC), so the
 * winding of the largest ring marks the outer ones; each hole joins the smallest outer ring round
 * it, found by a vote of a few of its vertices, since shared edges put some on a neighbour.
 * Candidates are tried smallest first and the first that wins the vote is the parent (ties keep
 * their ring order), and large rings are tested through a banded index: testing every hole against
 * the mainland's whole ring took 1.6 s for BC.
 */
export function nestRings(all: readonly Ring[]): number[][][][] {
  const areas = all.map(signedArea)
  const largest = areas.reduce((best, area, i) => (Math.abs(area) > Math.abs(areas[best]) ? i : best), 0)
  const outerSign = Math.sign(areas[largest]) || 1
  const boxes = all.map((ring) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [x, y] of ring) {
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
    return [x0, y0, x1, y1]
  })
  const outers = all.flatMap((_, i) => (Math.sign(areas[i]) === outerSign ? [i] : []))
  const bySize = [...outers].sort((a, b) => Math.abs(areas[a]) - Math.abs(areas[b]) || a - b)
  // Candidates by grid cell, smallest first in each: a hole's box lies inside a candidate's box,
  // so the cell holding the hole's first corner lists every candidate (holes × outer rings was 7
  // million box checks for BC).
  let [gx0, gy0, gx1, gy1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const j of outers) {
    gx0 = Math.min(gx0, boxes[j][0])
    gy0 = Math.min(gy0, boxes[j][1])
    gx1 = Math.max(gx1, boxes[j][2])
    gy1 = Math.max(gy1, boxes[j][3])
  }
  const cellsAcross = 64
  const cellX = (x: number) =>
    Math.min(cellsAcross - 1, Math.max(0, Math.floor(((x - gx0) / (gx1 - gx0 || 1)) * cellsAcross)))
  const cellY = (y: number) =>
    Math.min(cellsAcross - 1, Math.max(0, Math.floor(((y - gy0) / (gy1 - gy0 || 1)) * cellsAcross)))
  const cells: number[][] = Array.from({ length: cellsAcross * cellsAcross }, () => [])
  for (const j of bySize)
    for (let cy = cellY(boxes[j][1]); cy <= cellY(boxes[j][3]); cy++)
      for (let cx = cellX(boxes[j][0]); cx <= cellX(boxes[j][2]); cx++) cells[cy * cellsAcross + cx].push(j)
  const tests = new Map<number, (point: readonly [number, number]) => boolean>()
  const testOf = (j: number) => {
    let test = tests.get(j)
    if (!test) {
      const ring = all[j]
      test = ring.length > BANDED_RING_VERTICES ? bandedRing(ring, boxes[j]) : (point) => inside(point, ring)
      tests.set(j, test)
    }
    return test
  }
  const polygons = new Map<number, number[][][]>(outers.map((i) => [i, [all[i].map((p) => [...p])]]))
  all.forEach((ring, i) => {
    if (Math.sign(areas[i]) === outerSign) return
    const [c0, d0, c1, d1] = boxes[i]
    const step = Math.max(1, Math.floor(ring.length / 7))
    let parent = -1
    for (const j of cells[cellY(d0) * cellsAcross + cellX(c0)]) {
      const [a0, b0, a1, b1] = boxes[j]
      if (c0 < a0 || d0 < b0 || c1 > a1 || d1 > b1) continue
      const test = testOf(j)
      let votes = 0
      let cast = 0
      for (let k = 0; k < ring.length && cast < 7; k += step, cast++) if (test(ring[k])) votes++
      if (votes * 2 > cast) {
        parent = j
        break
      }
    }
    polygons.get(parent)?.push(ring.map((p) => [...p]))
  })
  return [...polygons.values()]
}

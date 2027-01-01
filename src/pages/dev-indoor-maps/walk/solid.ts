/**
 * The parts of the first-person view made ready for a graphics card: each corner once, with its normal. No DOM.
 */
import type { Part } from './part'

export interface Solid extends Pick<Part, 'id' | 'ground' | 'clear' | 'passed' | 'months' | 'ones' | 'gates'> {
  positions: Float32Array
  normals: Float32Array
  /** Red, green and blue as on a screen, 0 to 255. */
  colours: Uint8Array
  indices: Uint32Array
  surface?: Part['surface']
}

/** A table from a few whole numbers to the place of a corner, without an object or a string for each. */
function places(count: number, wide: number) {
  let size = 1024
  while (size < count * 1.6) size *= 2
  const slots = new Int32Array(size).fill(-1)
  const keys = new Int32Array(count * wide)
  let used = 0
  return {
    of(key: Int32Array) {
      let hash = 0
      for (let i = 0; i < wide; i++) hash = Math.imul(hash ^ key[i], 0x9e3779b1) ^ (hash >>> 15)
      for (let at = hash & (size - 1); ; at = (at + 1) & (size - 1)) {
        const known = slots[at]
        if (known < 0) {
          keys.set(key, used * wide)
          slots[at] = used
          return used++
        }
        let same = true
        for (let i = 0; i < wide && same; i++) same = keys[known * wide + i] === key[i]
        if (same) return known
      }
    },
    count: () => used,
  }
}

/** The normal of the face that starts at `i`, as long as twice its area. It points up, or out of the campus's middle. */
function faceNormal(p: Float32Array, i: number, out: number[]) {
  const [ax, ay, az] = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]]
  const [bx, by, bz] = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]]
  out[0] = ay * bz - az * by
  out[1] = az * bx - ax * bz
  out[2] = ax * by - ay * bx
}

/** The triangles stay in their order, which `ones` counts by. The ground is smooth from one kind to the next, everything else has the edges it is drawn with. */
export function solids(parts: readonly Part[]): Solid[] {
  const grounds = parts.filter(({ ground }) => ground)
  const corners = grounds.reduce((sum, { positions }) => sum + positions.length / 3, 0)
  const joined = places(corners, 3)
  const smooth = new Float32Array(3 * corners)
  const key3 = new Int32Array(3)
  const n = [0, 0, 0]
  const spot = (p: Float32Array, i: number) => {
    for (let c = 0; c < 3; c++) key3[c] = Math.round(p[i + c] * 500)
    return joined.of(key3)
  }
  for (const { positions: p } of grounds)
    for (let i = 0; i < p.length; i += 9) {
      faceNormal(p, i, n)
      const up = n[1] < 0 ? -1 : 1
      for (let k = 0; k < 9; k += 3) {
        const at = 3 * spot(p, i + k)
        for (let c = 0; c < 3; c++) smooth[at + c] += up * n[c]
      }
    }

  return parts.map(({ positions: p, colours, surface, ...rest }) => {
    const count = p.length / 3
    const table = places(count, 9)
    const key = new Int32Array(9)
    const first = new Uint32Array(count)
    const indices = new Uint32Array(count)
    const normals = new Float32Array(p.length)
    for (let i = 0; i < p.length; i += 3) {
      if (i % 9 === 0) faceNormal(p, i, n)
      if (rest.ground) {
        const at = 3 * spot(p, i)
        for (let c = 0; c < 3; c++) normals[i + c] = smooth[at + c]
      } else for (let c = 0; c < 3; c++) normals[i + c] = n[c]
      const size = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
      for (let c = 0; c < 3; c++) {
        normals[i + c] /= size
        key[c] = Math.round(p[i + c] * 1000)
        key[3 + c] = Math.round(normals[i + c] * 100)
      }
      key[6] =
        (Math.round(colours[i] * 255) << 16) |
        (Math.round(colours[i + 1] * 255) << 8) |
        Math.round(colours[i + 2] * 255)
      if (surface) {
        key[7] = Math.round(surface.values[i] * 200)
        key[8] = Math.round(surface.values[i + 1] * 200) * 128 + surface.values[i + 2]
      }
      const at = table.of(key)
      indices[i / 3] = at
      if (at === table.count() - 1) first[at] = i
    }
    const used = table.count()
    const solid: Solid = {
      ...rest,
      positions: new Float32Array(3 * used),
      normals: new Float32Array(3 * used),
      colours: new Uint8Array(3 * used),
      indices,
      // A table of its own: a worker hands its lists over and still has the next floor to make from the same looks.
      ...(surface && { surface: { values: new Float32Array(3 * used), table: surface.table.slice() } }),
    }
    for (let k = 0; k < used; k++)
      for (let c = 0; c < 3; c++) {
        solid.positions[3 * k + c] = p[first[k] + c]
        solid.normals[3 * k + c] = normals[first[k] + c]
        solid.colours[3 * k + c] = Math.round(255 * Math.min(1, colours[first[k] + c]))
        if (solid.surface) solid.surface.values[3 * k + c] = surface!.values[first[k] + c]
      }
    return solid
  })
}

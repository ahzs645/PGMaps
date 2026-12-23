import type { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'

type Drawing = ReturnType<typeof decodeOpenIndoorDrawing>

/** Written by scripts/indoor-maps/wall_posts.py beside the floors' plain walls. */
export interface ShellWalls {
  /** Triangles to leave out, each as the difference from the one before. */
  omit: number[]
  /** x, z, x, z, foot, top (millimetres) and colour. */
  walls: number[][]
}

/** The exterior with its walls run straight past the piers that the floors draw as plain walls. */
export function plainShell(shell: Drawing, { omit, walls }: ShellWalls): Drawing {
  const retired = new Set<number>()
  let triangle = 0
  for (const step of omit) retired.add((triangle += step))
  const count = shell.positions.length / 3
  const positions = new Float32Array(shell.positions.length + 12 * walls.length)
  const colors = new Uint8Array(positions.length)
  positions.set(shell.positions)
  colors.set(shell.colors)
  // The shared section comes first. It holds the walls that the ground may cut.
  const shared: number[] = []
  const rest: number[] = []
  for (let i = 0; i < shell.indices.length; i += 3) {
    if (retired.has(i / 3)) continue
    const target = i < shell.common ? shared : rest
    target.push(shell.indices[i], shell.indices[i + 1], shell.indices[i + 2])
  }
  walls.forEach(([ax, az, bx, bz, foot, top, colour], n) => {
    const first = count + 4 * n
    const corners = [
      [ax, foot, az],
      [bx, foot, bz],
      [ax, top, az],
      [bx, top, bz],
    ]
    corners.forEach((corner, i) => {
      const at = 3 * (first + i)
      positions.set(
        corner.map((mm) => mm / 1000),
        at,
      )
      colors.set([colour >> 16, (colour >> 8) & 255, colour & 255], at)
    })
    const target = foot === 0 || top === 0 ? shared : rest
    target.push(first, first + 2, first + 1, first + 1, first + 2, first + 3)
  })
  const indices = new Uint32Array([...shared, ...rest])
  return { ...shell, positions, colors, indices, common: shared.length, solidEnd: indices.length }
}

/** Triangles of the outside walls that the ground covers up to the top, by the LiDAR survey
 * beside them. The map's own terrain is smoother and can sag below a deck's edge, which left the
 * wall of the storey below hanging in view. `ground` takes the drawing's metres and
 * gives the height above Floor 1. */
export function buriedWalls(shell: Drawing, ground: (x: number, z: number) => number | null) {
  const { positions: p, indices } = shell
  const buried: number[] = []
  for (let i = 0; i < shell.common; i += 6) {
    const corners = [...new Set(indices.subarray(i, i + 6))].map((k) => p.subarray(3 * k, 3 * k + 3))
    const top = Math.max(...corners.map(([, y]) => y))
    const [a, b, ...more] = corners.filter(([, y]) => y === 0)
    if (!b || more.length || top <= 0) continue
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]]
    const length = Math.hypot(dx, dz)
    if (!length) continue
    // Every two metres along the wall, on both sides: two metres off, or four where the survey
    // has a hole at the building's edge.
    const count = Math.max(2, Math.ceil(length / 2))
    const beside = (k: number, side: number) => {
      const t = (k + 0.5) / count
      const at = (metres: number) =>
        ground(a[0] + dx * t + (dz / length) * metres * side, a[2] + dz * t - (dx / length) * metres * side)
      return at(2) ?? at(4)
    }
    const heights = Array.from({ length: count }, (_, k) => [beside(k, 1), beside(k, -1)])
    if (heights.filter(([outside]) => outside !== null).length < 0.6 * count) continue
    if (heights.flat().some((h) => h !== null && h < top - 0.25)) continue
    buried.push(i / 3, i / 3 + 1)
  }
  return buried
}

/** The drawing with those triangles first, for the map to draw without colour: they stand for the
 * bank in front of the building, and hide what is under a deck behind them. */
export function hideWalls<T extends Drawing>(shell: T, triangles: number[]) {
  const set = new Set(triangles)
  const first = shell.indices.filter((_, i) => set.has(Math.floor(i / 3)))
  const rest = shell.indices.filter((_, i) => !set.has(Math.floor(i / 3)))
  return { ...shell, indices: new Uint32Array([...first, ...rest]), hidden: first.length }
}

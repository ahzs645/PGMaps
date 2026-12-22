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

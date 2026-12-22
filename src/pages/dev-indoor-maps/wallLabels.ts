import type { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import type { Floor } from './campus'
import type { FloorDetails } from './roomAreas'

/** What wall_posts.py does with a shape in a wall. */
export const wallActions = {
  wall: 'Plain wall',
  remove: 'Remove',
  solid: 'Solid block',
  keep: 'As drawn',
  gap: 'Missing column',
} as const
export type WallAction = keyof typeof wallActions

/** One line of wall-labels.json: a place in the drawing's millimetres and what to do there. */
export interface WallLabel {
  floor: Floor
  at: [number, number]
  action: WallAction
  /** A missing column's width in millimetres. It is round, or a square turned by `turn` degrees. */
  size?: number
  turn?: number
}
/** One shape in wall-posts.json, as the last run of wall_posts.py left it. */
export interface WallShape extends WallLabel {
  ring: number[]
}

export function readLabels(value: unknown): WallLabel[] {
  if (!Array.isArray(value)) throw Error('Wall labels are a list.')
  return value.map((label: WallLabel) => {
    if (
      !['B', '1', '2', '3', '4'].includes(label?.floor) ||
      !(label.action in wallActions) ||
      label.at?.length !== 2 ||
      !label.at.every(Number.isFinite) ||
      (label.action === 'gap' && !(label.size! > 0)) ||
      (label.turn !== undefined && !Number.isFinite(label.turn))
    )
      throw Error('A wall label is incomplete.')
    const { floor, at, action, size, turn } = label
    return {
      floor,
      at: [Math.round(at[0]), Math.round(at[1])],
      action,
      ...(action === 'gap' && { size, ...(turn !== undefined && { turn }) }),
    }
  })
}

export function holds({ ring }: WallShape, [x, z]: [number, number]) {
  let inside = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    if (ring[i + 1] > z !== ring[j + 1] > z)
      if (x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) inside = !inside
  return inside
}

/** The labels with one place answered again. No action takes its label away. */
export function relabel(
  labels: WallLabel[],
  floor: Floor,
  at: [number, number],
  shape?: WallShape,
  action?: WallAction,
) {
  const same = (l: WallLabel) =>
    l.floor === floor && (shape ? holds(shape, l.at) : Math.hypot(l.at[0] - at[0], l.at[1] - at[1]) < 150)
  const rest = labels.filter((l) => !same(l))
  if (!action) return rest
  const label: WallLabel = { floor, at: [Math.round(at[0]), Math.round(at[1])], action }
  // Most of the round columns are this wide. Change it in the file where one is not.
  if (action === 'gap') label.size = 600
  return [...rest, label]
}

/** Where the visitor's own drawing of each floor starts, in metres. The cutaway is already absolute. */
export const tileBase: Record<Floor, number> = { B: -2.2, '1': -1, '2': 4.4, '3': 7.4, '4': 10.4 }

export interface FlatFaces {
  /** x, z of three corners per triangle, in millimetres, lowest first. */
  corners: Float32Array
  colours: Uint32Array
}

type Drawing = Pick<ReturnType<typeof decodeOpenIndoorDrawing>, 'positions' | 'indices' | 'colors' | 'solidEnd'>

/** The level faces of a floor, as seen from above. */
export function flatFaces(drawing: Drawing, details: FloorDetails, base: number): FlatFaces {
  const found: [number, number, number, number, number, number, number, number][] = []
  const take = (
    { positions: p, indices, colors }: Drawing,
    from: number,
    to: number,
    lift: number,
    skip?: Set<number>,
  ) => {
    for (let i = from; i < to; i += 3) {
      if (skip?.has(i)) continue
      const [a, b, c] = [3 * indices[i], 3 * indices[i + 1], 3 * indices[i + 2]]
      if (p[a + 1] !== p[b + 1] || p[a + 1] !== p[c + 1]) continue
      const colour = (colors[a] << 16) | (colors[a + 1] << 8) | colors[a + 2]
      found.push([p[a + 1] + lift, colour, p[a], p[a + 2], p[b], p[b + 2], p[c], p[c + 2]])
    }
  }
  take(drawing, 0, drawing.solidEnd, base, new Set([...details.overhead, ...(details.roomDoors ?? [])]))
  if (details.mesh) take(details.mesh, details.depth ?? 0, details.mesh.solidEnd, 0)
  found.sort((a, b) => a[0] - b[0])
  const corners = new Float32Array(6 * found.length)
  const colours = new Uint32Array(found.length)
  found.forEach((face, i) => {
    colours[i] = face[1]
    for (let k = 0; k < 6; k++) corners[6 * i + k] = face[k + 2] * 1000
  })
  return { corners, colours }
}

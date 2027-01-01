/**
 * What stands on a line of the plan with its back to a wall, such as a row of lockers or a storage rack: blocks along
 * the line, out from it and up. No DOM and no map. The plan's two axes can run either way round.
 */
export type StandPoint = [x: number, y: number, up: number]
type XY = readonly number[]
export interface Stand {
  /** Where it starts and ends on the plan, in metres: its back, or its middle with `on`. */
  line: readonly XY[]
  on?: 'back' | 'middle'
  /** Any place in front of it. */
  toward: XY
  /** The height that it stands at. */
  foot: number
}
export interface StandFace<Part extends string> {
  part: Part
  /** Four corners in order. */
  corners: StandPoint[]
  /** Out of the block that it belongs to. */
  normal: StandPoint
}
export type Side = 'front' | 'back' | 'top' | 'bottom' | 'start' | 'end'

export function standOn<Part extends string>({ line, on, toward, foot }: Stand, depth: number) {
  const [[ax, ay], [bx, by]] = line
  const length = Math.hypot(bx - ax, by - ay)
  const [dx, dy] = [(bx - ax) / length, (by - ay) / length]
  const front = (toward[0] - ax) * -dy + (toward[1] - ay) * dx < 0 ? -1 : 1
  const [ox, oy] = [-dy * front, dx * front]
  const behind = on === 'middle' ? depth / 2 : 0
  const faces: StandFace<Part>[] = []
  /** A place along, out and up. */
  const at = (s: number, d: number, h: number): StandPoint => [
    ax + s * dx + (d - behind) * ox,
    ay + s * dy + (d - behind) * oy,
    foot + h,
  ]
  /** A block from and to along, out and up, with these of its sides. */
  const block = (part: Part, [s0, s1]: XY, [d0, d1]: XY, [h0, h1]: XY, sides: readonly Side[]) => {
    const all: Record<Side, () => [StandPoint, StandPoint[]]> = {
      front: () => [
        [ox, oy, 0],
        [at(s0, d1, h0), at(s1, d1, h0), at(s1, d1, h1), at(s0, d1, h1)],
      ],
      back: () => [
        [-ox, -oy, 0],
        [at(s0, d0, h0), at(s1, d0, h0), at(s1, d0, h1), at(s0, d0, h1)],
      ],
      top: () => [
        [0, 0, 1],
        [at(s0, d0, h1), at(s1, d0, h1), at(s1, d1, h1), at(s0, d1, h1)],
      ],
      bottom: () => [
        [0, 0, -1],
        [at(s0, d0, h0), at(s1, d0, h0), at(s1, d1, h0), at(s0, d1, h0)],
      ],
      start: () => [
        [-dx, -dy, 0],
        [at(s0, d0, h0), at(s0, d1, h0), at(s0, d1, h1), at(s0, d0, h1)],
      ],
      end: () => [
        [dx, dy, 0],
        [at(s1, d0, h0), at(s1, d1, h0), at(s1, d1, h1), at(s1, d0, h1)],
      ],
    }
    for (const side of sides) {
      const [normal, corners] = all[side]()
      faces.push({ part, corners, normal })
    }
  }
  return { length, at, block, faces, along: [dx, dy] as const, out: [ox, oy] as const }
}

/**
 * What the ways in look like on the outside of the closed buildings: leaves in a frame, with the glass beside and
 * over them that is really there (`door-looks.json`). Each is a group of `outside.ts`, so it takes the drawing's
 * colours or real materials, is cut with its building and fades with it. No DOM and no map.
 */
import looks from './door-looks.json'
import { doorSill, type WallDoor } from './exteriorDoors'
import ground from './campus-ground.json'
import { storeyElevation } from './mapFloors'
import type { Look, OutsideCut, OutsideGroup, OutsidePart } from './outside'

/** Left and right are as seen from outside, and sizes are in metres. */
export interface DoorLook {
  /** How much of it a photograph shows. */
  seen: 'yes' | 'partly' | 'no'
  leaves: number
  /** The width of one leaf. */
  wide: number
  /** How far the middle of the leaves is to the right of the way in: some lead through one pair of several. */
  shift?: number
  /** Glass beside the leaves, left and right, and over them. */
  sides?: number[]
  over?: number
  /** The height over the drawing's floor where the glass above the door starts. The door stands on the real ground, and
   * glass over it fills what is between. */
  meets?: number
  /** How far in front of the drawing's wall it is, where `outside/` puts another wall there. It lies flat on that one. */
  out?: number
  /** How far over the drawing's floor it stands, where `outside/` has steps up to it that the drawing has not got. */
  up?: number
  /** The material of leaves that are not glass. They have a window in the upper half. */
  solid?: string
  frame?: string
  glass?: string
  /** Where a single leaf has its handle. */
  handle?: 'left' | 'right'
}
const known = looks.doors as Record<string, DoorLook>

/** A new way in gets plain glass doors of the width that `wallDoors` found. */
export function lookOf({ id, width, lift }: Pick<WallDoor, 'id' | 'width' | 'lift'>): DoorLook {
  const leaves = width > 1.6 ? 2 : 1
  const look = known[id] ?? { seen: 'no', leaves, wide: Math.min(1, (width - 2 * JAMB) / leaves) }
  if (!look.meets) return look
  const over = look.meets - lift - HEAD - JAMB
  return { ...look, over: over > 0.25 ? over : 0 }
}

/** The head of the leaves, and the bars of the frame: round them, between two and across. */
const HEAD = 2.2
const JAMB = 0.07
const BETWEEN = 0.06
const STILE = 0.13
const FOOT = 0.2
const MIDDLE = [0.92, 1.02]
/** How deep the leaves stand in the wall, in real materials. */
const DEEP = 0.16
/** The drawing's own doors are this high. */
const DRAWN = 2.4

type Pane = [from: number, to: number, low: number, high: number]
/** Panes on the door's own line. */
const line = [
  [0, 0],
  [1, 0],
]

/** Where the entrance's opening is along its wall and up from the sill. */
export function opening(look: DoorLook) {
  const { leaves, wide, shift = 0, sides = [0, 0], over = 0 } = look
  const half = (leaves * wide) / 2
  return {
    leaves: [shift - half, shift + half],
    from: shift - half - sides[0] - JAMB,
    to: shift + half + sides[1] + JAMB,
    top: HEAD + JAMB + over,
  }
}

export function doorGroup(door: WallDoor): OutsideGroup {
  const { id, venue, at, out, sill, inside } = door
  const look = lookOf(door)
  const { leaves, wide, over = 0, solid, frame = 'pale-frame', glass = 'green-glass', handle = 'right' } = look
  const { from, to, top, leaves: span } = opening(look)
  const base = venue === 'main' ? ground.floor1 : storeyElevation(`${venue}-1`)
  // A corner at exactly 0 would go down into the ground.
  const foot = doorSill(door) - base + ((!inside && look.up) || 0) + 0.01
  // Under the drawing's zero, a wall is only its base drawn down into the ground. No opening can be cut in that.
  const flat = look.out ?? (foot + top < 0 ? 0 : undefined)
  const front = flat ?? 0
  /** Where the leaves stand in real materials, and the sides of the opening start and end. */
  const deep = flat === undefined ? -DEEP : front + 0.02
  const [edge, back] = flat === undefined ? [0, DEEP] : [-front - 0.06, 0.04]
  const edges = Array.from({ length: leaves + 1 }, (_, i) => span[0] + i * wide)

  const panes = (what: string, plain: OutsidePart['look'], material: string, off: number, at: Pane[], only?: Look) => ({
    ...{ what, look: plain, material, only, source: '', sure: 'medium' as const, shape: 'panes' as const, line },
    panes: at.map(([a, b, low, high]) => [a, b, foot + low, foot + high]),
    out: off,
  })
  const upright = (t: number, width: number, high = top): Pane => [t - width / 2, t + width / 2, 0, high]
  const beside: Pane[] = [
    [from, span[0], 0, HEAD],
    [span[1], to, 0, HEAD],
    [from, to, HEAD, top],
  ].filter(([a, b, low, high]) => b - a > 2 * JAMB && high - low > 2 * JAMB) as Pane[]
  /** Round the opening, and between the leaves and what is beside or over them. */
  const round = (width: number): Pane[] => [
    [from, from + JAMB, 0, top],
    [to - JAMB, to, 0, top],
    [from, to, top - JAMB, top],
    ...(over ? [[from, to, HEAD - JAMB / 2, HEAD + JAMB / 2] as Pane] : []),
    ...edges
      .filter((t) => t > from + 2 * JAMB && t < to - 2 * JAMB)
      .map((t) => upright(t, t === span[0] || t === span[1] ? JAMB : width, HEAD)),
  ]
  const grip = (i: number) => {
    const right = leaves === 1 ? handle === 'right' : i % 2 === 0
    return right ? edges[i + 1] - 0.12 : edges[i] + 0.12
  }
  const handles = edges.slice(1).map((_, i): Pane => [grip(i) - 0.025, grip(i) + 0.025, 0.85, 1.25])
  const windows = edges.slice(1).map((_, i): Pane => [edges[i] + 0.22 * wide, edges[i + 1] - 0.22 * wide, 1.2, 1.85])

  const parts: OutsidePart[] = [
    // Flat on the wall, in the drawing's colours.
    panes('Leaves', 'door', glass, front + 0.02, [[span[0], span[1], 0, HEAD]], 'simple'),
    panes('Glass beside and over them', 'glass', glass, front + 0.02, beside, 'simple'),
    panes('Frame', 'door-frame', frame, front + 0.05, round(BETWEEN), 'simple'),
    panes('Handles', 'door-handle', 'silver-metal', front + 0.06, handles, 'simple'),
    // Set into the wall, in real materials.
    panes('Leaves', 'door', solid ?? glass, deep, [[span[0], span[1], 0, HEAD]], 'real'),
    panes('Glass beside and over them', 'glass', glass, deep, beside, 'real'),
    panes('Frame', 'door-frame', frame, deep + 0.04, round(solid ? 0.02 : STILE), 'real'),
    ...(solid
      ? [panes('Windows', 'glass', glass, deep + 0.02, windows, 'real')]
      : [
          panes(
            'Rails',
            'door-frame',
            frame,
            deep + 0.03,
            [
              [from, to, 0, FOOT],
              [from, to, MIDDLE[0], MIDDLE[1]],
            ],
            'real',
          ),
        ]),
    panes('Handles', 'door-handle', 'silver-metal', deep + 0.09, handles, 'real'),
    {
      ...{ what: 'Sides and head of the opening', look: 'door-frame', material: frame, only: 'real', shape: 'face' },
      ...{ source: '', sure: 'medium' },
      faces: [
        [from, foot, from, foot + top],
        [to, foot, to, foot + top],
        [from, foot + top, to, foot + top],
      ].map(([a, low, b, high]) => [
        [a, edge, low],
        [b, edge, high],
        [b, back, high],
        [a, back, low],
      ]),
    },
    {
      ...{ what: 'Sill', look: 'deck', material: 'concrete', only: 'real', shape: 'box', source: '', sure: 'medium' },
      boxes: [[from, to, edge - 0.04, back, foot - 0.08, foot + 0.02]],
    },
  ]
  const area = (near: number, far: number) => [
    [from, near],
    [to, near],
    [to, far],
    [from, far],
  ]
  const cuts: OutsideCut[] = [
    {
      what: "The drawing's own door",
      area: area(-0.3, 0.04),
      from: Math.min(foot, sill) - 0.1,
      to: Math.max(foot + top, sill + DRAWN),
      of: ['frame', 'glass', 'edge'],
    },
    ...(flat === undefined
      ? [{ what: 'The wall there', area: area(-0.02, DEEP + 0.01), from: foot, to: foot + top, only: 'real' as const }]
      : []),
  ]
  const building = venue === 'main' ? id.slice(0, 2) : venue
  // Along the wall to the right, so that the group's left is into the building.
  return {
    id: `door-${id}`,
    name: `Door ${id}`,
    building,
    on: venue,
    origin: at,
    along: [out[1], -out[0]],
    cuts,
    parts,
  }
}

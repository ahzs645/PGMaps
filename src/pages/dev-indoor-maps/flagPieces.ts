/**
 * The flagpoles as solids, each built from its own mark, so moving one in the editor moves what stands there. Unlike the
 * signs they always show, as the street lights do. The height is from the 2024 lidar survey and the rest is judged from
 * street photos (docs/indoor-maps.md, "Street lights, stairs, ramps and shelters").
 */
import type { CampusMark, Flag } from './campusMarks'
import { BURIED } from './courtyard'
import { CONCRETE, keptColour, slab, turned, type Piece, type RGB, type Ring, type Vector } from './solids'
import type { StandingThing } from './standing'

/** All five are the same, to the top of the ball, in metres. */
export const POLE_HEIGHT = 10.7
const METAL = keptColour([206, 210, 212])
const BALL_WHITE = keptColour([240, 238, 224])
const RED = keptColour([200, 32, 44])
const WHITE = keptColour([240, 242, 238])

/** The cloth from the pole out: each colour, and the share of the way along where it ends. */
const cloths: Record<Flag, readonly (readonly [RGB, number])[]> = {
  canada: [
    [RED, 1 / 4],
    [WHITE, 3 / 4],
    [RED, 1],
  ],
  blue: [[keptColour([44, 82, 140]), 1]],
  red: [[keptColour([122, 34, 48]), 1]],
  green: [[keptColour([40, 84, 62]), 1]],
}
const LONG = 1.8
const DEEP = 0.9
/** Strips of cloth. The colours change at a quarter of the way, so four has to divide it. */
const STRIPS = 8
const BALL = 0.11
/** Just clear of the pole, whose top is thin. */
const POLE_TOP = 0.04

const ball: Ring[] = Array.from({ length: 6 }, (_, i) => {
  const turn = (Math.PI * i) / 5 - Math.PI / 2
  return [i % 5 ? BALL * Math.cos(turn) : 0, POLE_HEIGHT - BALL + BALL * Math.sin(turn)]
})

/** A light wind from the west: the cloth waves a little and sinks towards its end. */
function cloth(add: Piece, flag: Flag) {
  const top = POLE_HEIGHT - 2 * BALL - 0.1
  const at = (i: number, down: number): Vector => {
    const along = i / STRIPS
    return [POLE_TOP + along * LONG, 0.12 * along * Math.sin(along * 3 * Math.PI), top - down - 0.25 * along ** 2]
  }
  for (let i = 0; i < STRIPS; i++) {
    const [colour] = cloths[flag].find(([, end]) => (i + 0.5) / STRIPS < end)!
    slab(add, [at(i, DEEP), at(i + 1, DEEP), at(i + 1, 0), at(i, 0)], colour)
  }
}

export const isPole = (mark: CampusMark) => mark.kind === 'flagpole' && mark.floor === 'outdoors'

export const poleThing = ({ at, flag }: CampusMark): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const add = start(at, ground)
    const base: Ring[] = [
      [0.3, buried ? -BURIED : 0],
      [0.3, 0.1],
      [0, 0.1],
    ]
    const pole: Ring[] = [
      [0.075, 0.1],
      [POLE_TOP, POLE_HEIGHT - 2 * BALL],
    ]
    turned(add, base, CONCRETE, 8)
    turned(add, pole, METAL, 8)
    turned(add, ball, BALL_WHITE, 8)
    if (flag) cloth(add, flag)
  },
})

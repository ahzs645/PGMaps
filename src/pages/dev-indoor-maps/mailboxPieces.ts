/** The street mailboxes as solids, each built from its own mark: a red box on a grey foot, higher in front than behind. */
import type { CampusMark } from './campusMarks'
import { BURIED } from './courtyard'
import { GREY, keptColour, placed, slab, type RGB } from './solids'
import type { StandingThing } from './standing'

const RED = keptColour([190, 32, 40])
const GROOVE = keptColour([104, 18, 26])
const PLATE = keptColour([206, 208, 210])
const LABEL = keptColour([70, 116, 170])
/** Metres, from a drawing of the standard street letter box; its front, slope and foot agree with the photographs. */
const HALF_WIDE = 0.3
const HALF_DEEP = 0.271
const FOOT = 0.484
const BACK = 1.261
export const MAILBOX_HEIGHT = 1.46
/** What shows on the front: half its width, its lower and upper edge. */
const FRONT: [number, number, number, RGB][] = [
  [0.245, 1.39, 1.42, PLATE],
  [0.19, 1.31, 1.362, PLATE],
  [0.245, 1.148, 1.267, LABEL],
  [0.245, 0.866, 0.909, GROOVE],
  [0.245, 0.762, 0.808, GROOVE],
]

export const isMailbox = (mark: CampusMark) => mark.kind === 'mailbox' && mark.floor === 'outdoors'

export const mailboxThing = ({ at, faces = 0 }: CampusMark): StandingThing => ({
  places: [at],
  draw(start, [ground], buried) {
    const add = start(at, ground)
    const to = placed(faces)
    /** The four upright faces between two heights, the upper one its own in front and behind. */
    const sides = (low: number, front: number, back: number, colour: RGB) => {
      const [a, b] = [HALF_DEEP, HALF_WIDE]
      const corners = [
        [a, -b, front],
        [a, b, front],
        [-a, b, back],
        [-a, -b, back],
      ] as const
      corners.forEach(([ahead, right, high], i) => {
        const [nextAhead, nextRight, nextHigh] = corners[(i + 1) % 4]
        slab(
          add,
          [
            to(nextAhead, nextRight, low),
            to(ahead, right, low),
            to(ahead, right, high),
            to(nextAhead, nextRight, nextHigh),
          ],
          colour,
        )
      })
    }
    sides(buried ? -BURIED : 0, FOOT, FOOT, GREY)
    sides(FOOT, MAILBOX_HEIGHT, BACK, RED)
    slab(
      add,
      [
        to(HALF_DEEP, -HALF_WIDE, MAILBOX_HEIGHT),
        to(HALF_DEEP, HALF_WIDE, MAILBOX_HEIGHT),
        to(-HALF_DEEP, HALF_WIDE, BACK),
        to(-HALF_DEEP, -HALF_WIDE, BACK),
      ],
      RED,
    )
    const out = HALF_DEEP + 0.01
    for (const [half, low, high, colour] of FRONT)
      slab(add, [to(out, half, low), to(out, -half, low), to(out, -half, high), to(out, half, high)], colour)
  },
})

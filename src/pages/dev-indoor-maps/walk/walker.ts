/** Someone who walks: where they stand, which way they look, and one moment of their steps. No DOM. */
import type { Footing, Place } from './footing'

/** Metres from the foot to the eye. */
export const EYE = 1.62
const SPEED = 1.9
const RUN = 5.5

export interface Looking {
  eye: Place
  /** Degrees clockwise from north, and up from level. */
  bearing: number
  pitch: number
}
/** What the keys or the stick ask for: ahead and to the right, -1 to 1, and whether at a run. */
export interface Going {
  ahead: number
  right: number
  run?: boolean
}
export interface Walker {
  foot: Place
  /** The eye follows the foot a little later, so that a stair is not a ladder of jolts. */
  eye: number
  bearing: number
  pitch: number
}

export const standing = (foot: Place, bearing = 0): Walker => ({ foot, eye: foot[1] + EYE, bearing, pitch: 0 })
export const looking = ({ foot, eye, bearing, pitch }: Walker): Looking => ({
  eye: [foot[0], eye, foot[2]],
  bearing,
  pitch,
})
export const turned = (walker: Walker, right: number, up: number): Walker => ({
  ...walker,
  bearing: (((walker.bearing + right) % 360) + 360) % 360,
  pitch: Math.max(-80, Math.min(80, walker.pitch + up)),
})

/** `seconds` later. The same walker when nothing moves. */
export function stepped(walker: Walker, going: Going, seconds: number, footing: Footing): Walker {
  const size = Math.hypot(going.ahead, going.right)
  let { foot, eye } = walker
  if (size > 0.05) {
    const far = (seconds * (going.run ? RUN : SPEED) * Math.min(1, size)) / size
    const turn = (walker.bearing * Math.PI) / 180
    foot = footing.walk(
      foot,
      (going.ahead * Math.sin(turn) + going.right * Math.cos(turn)) * far,
      (going.right * Math.sin(turn) - going.ahead * Math.cos(turn)) * far,
    )
  }
  const want = foot[1] + EYE
  eye += (want - eye) * (1 - Math.exp(-9 * seconds))
  if (Math.abs(want - eye) < 0.002) eye = want
  return foot === walker.foot && eye === walker.eye ? walker : { ...walker, foot, eye }
}

/** The street lights of the first-person view: where each shines from, when they burn, and which are beside the viewer. */
import { lampGlasses } from '../outdoorPieces'
import { metres, type WalkGround } from './outdoors'
import type { Looking } from './walker'

/** A lamp: x, y and z of its glass, and its height over the ground. */
export const LAMP_FIELDS = 4
/** The warm white of a street light, linear. */
export const LAMP_COLOUR = [1, 0.84, 0.62] as const
/** Metres that one lights. */
export const LAMP_REACH = 38
/** Metres before the viewer where the lamps that matter most are, and over which one fades as others come nearer. */
const AHEAD = 12
const FADE = 10
/** The most an engine takes in a frame, and half the width of what each lights, in degrees. */
const ENGINE_LAMPS = 4
const CONE = 72

export function streetLamps(ground: Pick<WalkGround, 'at'>): Float32Array {
  const lamps = lampGlasses.flatMap(({ post, at, up }) => {
    const foot = ground.at(post)
    const [x, z] = metres.at(at)
    return Number.isNaN(foot) ? [] : [x, foot + up, z, up]
  })
  return new Float32Array(lamps)
}

/** From 0 by day to 1 once the sun is down. They come on just before it sets. */
export const lampsBurn = (sunDegrees: number) => Math.min(1, Math.max(0, (1 - sunDegrees) / 4))

/** The `most` lamps nearest to what the viewer sees: where each is in the list, and how much of its light it gives. The
 * share falls to nothing before another takes its turn, so none goes on or off at once. */
export function lampsBeside(lamps: Float32Array, eye: Looking['eye'], bearing: number, most: number) {
  const turn = (bearing * Math.PI) / 180
  const [x, z] = [eye[0] + AHEAD * Math.sin(turn), eye[2] - AHEAD * Math.cos(turn)]
  const near = Array.from({ length: lamps.length / LAMP_FIELDS }, (_, i) => {
    const at = i * LAMP_FIELDS
    return { at, far: Math.hypot(lamps[at] - x, lamps[at + 2] - z) }
  }).sort((a, b) => a.far - b.far)
  const edge = near[most]?.far ?? Infinity
  return near.slice(0, most).map(({ at, far }) => ({ at, share: Math.min(1, (edge - far) / FADE) }))
}

/** The same as an engine takes them (`FRAME_LAMPS`): each shines down. */
export function frameLamps(
  lamps: Float32Array,
  { eye, bearing }: Looking,
  burning: number,
  place: (at: [number, number, number]) => ArrayLike<number>,
): Float32Array {
  const out = lampsBeside(lamps, eye, bearing, ENGINE_LAMPS).flatMap(({ at, share }) => {
    const [x, y, z, up] = lamps.subarray(at, at + LAMP_FIELDS)
    const [px, py, pz] = Array.from(place([x, y, z]))
    // Strength 1 is for what is about 10 m off.
    return [px, py, pz, 0, -1, 0, ...LAMP_COLOUR, burning * share * Math.max(0.35, up / 10), LAMP_REACH, CONE]
  })
  return new Float32Array(out)
}

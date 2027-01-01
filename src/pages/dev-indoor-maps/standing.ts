/** What stands outdoors and can change while the page is open: signs, fences and flagpoles, from what the editor holds. */
import type { Frame } from './mapFloors'
import { piecePen, type Start, type XY } from './solids'

/** The street photos that show the signs and the fence are from then. Nobody wrote down when each was put up. */
export const STANDING_SINCE = 2024

export interface StandingThing {
  /** Where the ground under it is read. */
  places: readonly XY[]
  /** `grounds` has the height at each place. `buried` is how far it goes on below the ground, 0 for a floor's drawing. */
  draw(start: Start, grounds: readonly number[], buried: number): void
}

const nothing = new Float32Array()
function joined(parts: readonly Float32Array[]) {
  const out = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/**
 * Draws the things whose ground is known, and keeps each one's drawing until the ground under it changes. `grounds` has
 * a height, or nothing yet, for every place of every one in turn. One that moved by less than `near` metres stays as
 * it is. The same array comes back for as long as none of them is drawn again.
 */
export function thingDrawer(
  frame: Pick<Frame, 'locate' | 'metre'>,
  dark: boolean,
  things: readonly StandingThing[],
  buried: number,
) {
  const pen = piecePen(frame, dark)
  const drawn: { grounds: readonly (number | undefined)[]; vertices: Float32Array }[] = []
  let all: Float32Array | undefined
  return (grounds: readonly (number | undefined)[], near = 0) => {
    let next = 0
    let changed = !all
    for (const [i, { places, draw }] of things.entries()) {
      const own = grounds.slice(next, (next += places.length))
      const last = drawn[i]?.grounds
      if (last && own.every((h, k) => h === last[k] || Math.abs((h ?? NaN) - (last[k] ?? NaN)) < near)) continue
      const known = own.every((h) => h !== undefined)
      drawn[i] = {
        grounds: own,
        vertices: known ? pen((start) => draw(start, own as number[], buried)) : nothing,
      }
      changed = true
    }
    if (changed || !all) all = joined(drawn.map(({ vertices }) => vertices))
    return all
  }
}

/** Those whose ground is known, drawn once. */
export const thingVertices = (
  frame: Pick<Frame, 'locate' | 'metre'>,
  dark: boolean,
  things: readonly StandingThing[],
  grounds: readonly (number | undefined)[],
  buried: number,
) => thingDrawer(frame, dark, things, buried)(grounds)

/**
 * What stands outdoors, by the layer that draws it, for an open floor to draw too. It is only put together once a floor
 * reads `current`: with the buildings closed nobody does.
 */
export function standingPieces() {
  const layers = new Map<string, () => Float32Array>()
  let all: Float32Array | undefined
  return {
    keep(layer: string, vertices?: () => Float32Array) {
      if (vertices) layers.set(layer, vertices)
      else layers.delete(layer)
      all = undefined
    },
    get current() {
      if (layers.size) all ??= joined([...layers.values()].map((vertices) => vertices()))
      return all
    },
  }
}

/**
 * How far, in metres, what stands on the ground may be off it before it is drawn again. The map reads its ground from
 * other tiles at each zoom, so all of it shifts a little with every one. A quarter of a pixel does not show.
 */
export const groundSlack = (zoom: number, lat: number) =>
  Math.max(0.02, (0.25 * 40_075_017 * Math.cos((lat * Math.PI) / 180)) / 512 / 2 ** zoom)

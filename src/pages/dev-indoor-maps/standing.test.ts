import { describe, expect, it, vi } from 'vitest'
import type { Frame } from './mapFloors'
import { bar, STEEL, type XY } from './solids'
import { groundSlack, standingPieces, thingDrawer, thingVertices, type StandingThing } from './standing'

const frame: Pick<Frame, 'locate' | 'metre'> = { locate: ([lng, lat], height) => [lng, lat, height], metre: 1 }
const post = (...places: XY[]) => {
  const thing = {
    places,
    draw: vi.fn<StandingThing['draw']>((start, grounds, buried) =>
      places.forEach((at, i) => bar(start(at, grounds[i]), [0, 0, 2], [1, 0, 2], 0.1, 2 + buried, STEEL)),
    ),
  }
  return thing satisfies StandingThing
}
const lowest = (vertices: Float32Array) => Math.min(...vertices.filter((_, i) => i % 6 === 2))

describe('what stands outdoors', () => {
  it('draws again only what the ground moved under', () => {
    const [still, moved] = [post([1, 1], [2, 1]), post([3, 1])]
    const draw = thingDrawer(frame, false, [still, moved], 0)
    draw([10, 11, 12], 0.02)
    const vertices = draw([10, 11, 13], 0.02)
    expect(still.draw).toHaveBeenCalledTimes(1)
    expect(moved.draw).toHaveBeenCalledTimes(2)
    expect(vertices).toEqual(thingVertices(frame, false, [still, moved], [10, 11, 13], 0))
  })

  it('gives the same array back while nothing moved by more than the slack, however often it is asked', () => {
    const draw = thingDrawer(frame, false, [post([1, 1])], 0)
    const first = draw([10], 0.1)
    expect(draw([10.06], 0.1)).toBe(first)
    // Measured from where it was drawn, so that small steps do not add up unseen.
    expect(lowest(draw([10.12], 0.1))).toBeCloseTo(10.12)
  })

  it('leaves a thing out until all of its ground is known, and then draws it', () => {
    const thing = post([1, 1], [2, 1])
    const draw = thingDrawer(frame, false, [thing], 0)
    expect(draw([10, undefined], 0.02)).toHaveLength(0)
    expect(draw([10, 11], 0.02).length).toBeGreaterThan(0)
  })

  it('puts the pieces together for a floor only once one asks, and again only after a change', () => {
    const pieces = standingPieces()
    expect(pieces.current).toBeUndefined()
    const lamps = vi.fn(() => Float32Array.of(1, 2))
    pieces.keep('lamps', lamps)
    pieces.keep('signs', () => Float32Array.of(3))
    expect(lamps).not.toHaveBeenCalled()
    const joined = pieces.current
    expect([...joined!]).toEqual([1, 2, 3])
    expect(pieces.current).toBe(joined)
    expect(lamps).toHaveBeenCalledTimes(1)
    pieces.keep('lamps')
    expect([...pieces.current!]).toEqual([3])
    pieces.keep('signs')
    expect(pieces.current).toBeUndefined()
  })

  it('allows a quarter of a pixel of ground, and never less than two centimetres', () => {
    expect(groundSlack(16, 53.9)).toBeCloseTo(0.176, 2)
    expect(groundSlack(17, 53.9)).toBeCloseTo(groundSlack(16, 53.9) / 2)
    expect(groundSlack(21, 53.9)).toBe(0.02)
  })
})

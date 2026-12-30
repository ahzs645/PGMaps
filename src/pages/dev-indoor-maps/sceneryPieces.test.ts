import { expect, it } from 'vitest'
import { BURIED } from './courtyard'
import { gardenThings } from './gardenThings'
import {
  armBearing,
  bollardThing,
  boxThing,
  hedgeThing,
  railThing,
  redPostThing,
  rowPoleThing,
  scenery,
  sceneryThings,
} from './sceneryPieces'
import type { Piece } from './solids'
import type { StandingThing } from './standing'

const drawn = (thing: StandingThing, buried = 0) => {
  const points: [number, number, number][] = []
  const add: Piece = (x, y, up) => void points.push([x, y, up])
  thing.draw(() => add, [0], buried)
  return points
}
const most = (points: [number, number, number][], i: number) => Math.max(...points.map((p) => Math.abs(p[i])))
const far = ([a, b]: readonly number[], [c, d]: readonly number[]) => Math.hypot((a - c) * 65600, (b - d) * 111250)

it('stands a pole as tall as it was measured, with its arm square to the row', () => {
  const pole = scenery.poles[0]
  const points = drawn(rowPoleThing(pole, 90, 'simple'))
  expect(Math.max(...points.map((p) => p[2]))).toBeCloseTo(pole[2])
  expect(Math.min(...points.map((p) => p[2]))).toBe(0)
  expect(most(points, 0)).toBeCloseTo(1.2)
  expect(most(points, 1)).toBeLessThan(0.2)
  expect(Math.min(...drawn(rowPoleThing(pole, 90, 'simple'), BURIED).map((p) => p[2]))).toBe(-BURIED)
  // The first ones run south.
  expect(Math.abs(Math.sin((armBearing(scenery.poles, 1) * Math.PI) / 180))).toBeCloseTo(1, 2)
})

it('keeps the poles in order, a street’s width or more apart', () => {
  scenery.poles.slice(1).forEach((pole, i) => {
    expect(far(pole, scenery.poles[i])).toBeGreaterThan(25)
    expect(far(pole, scenery.poles[i])).toBeLessThan(110)
  })
})

it('stands each box on a slab, clear of the ground around it', () => {
  for (const box of scenery.boxes) {
    const points = drawn(boxThing(box, 'real'), BURIED)
    expect(Math.max(...points.map((p) => p[2]))).toBeCloseTo(box.size[2])
    expect(Math.min(...points.map((p) => p[2]))).toBeCloseTo(-BURIED)
  }
})

it('runs a rail post by post over the ground, and stands hedges and low lights on it', () => {
  for (const rail of scenery.rails) {
    const { places } = railThing(rail, 'real')
    places.slice(1).forEach((at, i) => expect(far(at, places[i])).toBeLessThan(2))
    const points: number[] = []
    // On a slope that falls half a metre from post to post.
    railThing(rail, 'real').draw(
      (_, ground) => (_x, _y, up) => void points.push(ground + up),
      places.map((_, i) => -i / 2),
      0,
    )
    expect(Math.max(...points)).toBeCloseTo(rail.height)
    expect(Math.min(...points)).toBeCloseTo(-(places.length - 1) / 2)
  }
  for (const hedge of scenery.hedges) {
    const ups: number[] = []
    const grounds = hedge.outline.map(() => 700)
    hedgeThing(hedge, 'simple').draw((_, ground) => (_x, _y, up) => void ups.push(ground + up), grounds, BURIED)
    expect([Math.min(...ups), Math.max(...ups)]).toEqual([700 - BURIED, 700 + hedge.height])
  }
  for (const bollard of scenery.bollards)
    expect(Math.max(...drawn(bollardThing(bollard)).map((p) => p[2]))).toBeCloseTo(bollard[2])
  for (const post of scenery.redPosts)
    expect(Math.max(...drawn(redPostThing(post)).map((p) => p[2]))).toBeCloseTo(post[2])
})

it('says nothing about what they are', () => {
  for (const box of scenery.boxes) expect(Object.keys(box)).toEqual(['at', 'size', 'turn', 'colour', 'since'])
  expect(Object.keys(scenery)).toEqual([
    ...['format', 'polesSince', 'poles', 'boxes'],
    ...['restSince', 'rails', 'stones', 'bollards', 'hedges', 'bushes', 'redSince', 'redPosts'],
  ])
})

it('leaves out in a past year what was not there yet', () => {
  const all = sceneryThings('simple')
  const { poles, boxes, rails, stones, bollards, hedges, bushes, redPosts } = scenery
  expect(all).toHaveLength(
    [poles, boxes, rails, stones, bollards, hedges, bushes, redPosts, gardenThings('simple')].flat().length,
  )
  // Only the log frame and the red posts came later.
  expect(sceneryThings('simple', 2024)).toHaveLength(all.length - 1 - redPosts.length)
  expect(sceneryThings('simple', 2005)).toHaveLength(2)
  expect(sceneryThings('simple', 1994)).toHaveLength(0)
})

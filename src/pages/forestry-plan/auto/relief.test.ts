import { describe, expect, it } from 'vitest'
import { albersToLngLat, lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { acrossStream, measureRelief, type Heights } from './relief'

const [x0, y0] = lngLatToAlbers(-122, 54)
const at = (x: number, y: number) => albersToLngLat(x0 + x, y0 + y)
const block: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [[at(-300, -300), at(300, -300), at(300, 300), at(-300, 300), at(-300, -300)]],
}
const stream = [at(0, -400), at(0, 400)]
/** Ground given by how far east of the stream it is. */
const ground = (height: (east: number, north: number) => number, lidar = true): Heights => ({
  lidar,
  cellM: lidar ? 1 : 20,
  at: (x, y) => height(x - x0, y - y0),
})
/** A V with sides of `percent` reaching `half` metres each way, flat past them. */
const gully = (half: number, percent: number, off = 0) =>
  ground((east) => 700 + (Math.min(half, Math.abs(east - off)) * percent) / 100)

describe('gullies', () => {
  it('finds both top edges, though the mapped stream is off to one side', () => {
    const found = acrossStream([x0, y0], [0, 1], gully(30, 40, 12))!
    expect(found.depth).toBeGreaterThan(10)
    expect(found.width).toBeGreaterThan(52)
    expect(found.width).toBeLessThan(72)
  })
  it('does not call a flat, a gentle hollow or one valley side a gully', () => {
    expect(
      acrossStream(
        [x0, y0],
        [0, 1],
        ground(() => 700),
      ),
    ).toBeUndefined()
    expect(acrossStream([x0, y0], [0, 1], gully(60, 15))).toBeUndefined()
    expect(
      acrossStream(
        [x0, y0],
        [0, 1],
        ground((east) => 700 + Math.max(0, east) * 0.5),
      ),
    ).toBeUndefined()
    // Sides that never ease within reach are a valley, not a gully.
    expect(acrossStream([x0, y0], [0, 1], gully(500, 40))).toBeUndefined()
    expect(
      acrossStream(
        [x0, y0],
        [0, 1],
        ground(() => NaN),
      ),
    ).toBeUndefined()
  })
  it('measures the ground a small stream takes with it, and keeps it apart from steep ground', () => {
    const facts = measureRelief(block, [stream], gully(30, 60))
    // About 600 m of stream, a little over 60 m across.
    expect(facts.gullyHa).toBeGreaterThan(3.4)
    expect(facts.gullyHa).toBeLessThan(4.6)
    expect(facts.gullyM).toBeCloseTo(600, -1)
    expect(facts.gullies).toBeDefined()
    expect(facts.steepHa).toBeLessThan(0.4)
  })
  it('measures steep ground away from streams, and refuses where no heights are known', () => {
    const slope = measureRelief(
      block,
      [],
      ground((_, north) => 700 + Math.max(0, north) * 0.6, false),
    )
    expect(slope.steepHa).toBeGreaterThan(16)
    expect(slope.steepHa).toBeLessThan(18.5)
    expect(slope).toMatchObject({ lidar: false, gullyHa: 0, gullyM: 0, deepestM: 0 })
    expect(() =>
      measureRelief(
        block,
        [],
        ground(() => NaN),
      ),
    ).toThrow(/No ground heights/)
  })
})

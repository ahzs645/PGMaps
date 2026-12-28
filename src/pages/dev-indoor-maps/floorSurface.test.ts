import { describe, expect, it } from 'vitest'
import { surface } from './floorOverlay'
import { storeyElevation, type DisplayFloor, type Frame } from './mapFloors'

const frame = { metre: 1, put: (x: number, z: number, height: number) => [x, z, height] } as unknown as Frame
const base = storeyElevation('1')
/** Two triangles over a square, each corner as high as `at` says. */
const plate = (x: number, z: number, size: number, up: number) =>
  [
    [x, z],
    [x + size, z],
    [x + size, z + size],
    [x, z],
    [x + size, z + size],
    [x, z + size],
  ].flatMap(([a, b]) => [a, b, base + up])
const floor = (positions: number[]) =>
  ({
    storey: '1',
    frame,
    positions: new Float32Array(positions),
    indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
    plain: positions.length / 3,
  }) as unknown as DisplayFloor

describe('the height of a floor under a mark', () => {
  // One slab over everything, a grid of rooms on it, a wall and a ceiling that are neither.
  const rooms = Array.from({ length: 100 }, (_, i) => plate((i % 10) * 10 + 1, Math.floor(i / 10) * 10 + 1, 8, i / 100))
  const wall = [
    [0, 5, 0],
    [100, 5, 0],
    [100, 5, 1.5],
  ].flatMap(([x, z, up]) => [x, z, base + up])
  const scene = floor([...plate(0, 0, 100, 0), ...rooms.flat(), ...wall, ...plate(0, 0, 100, 3)])

  it('is the highest face over the place, wherever on the floor that is', () => {
    for (let i = 0; i < 100; i++)
      expect(surface(scene, (i % 10) * 10 + 4, Math.floor(i / 10) * 10 + 6)).toBeCloseTo(base + i / 100, 4)
    expect(surface(scene, 9.5, 9.5)).toBeCloseTo(base, 4)
    expect(surface(scene, 100, 100)).toBeCloseTo(base, 4)
  })

  it('stays a little over the floor where the drawing has nothing', () => {
    expect(surface(scene, 500, -40)).toBeCloseTo(base + 0.1)
    expect(surface(floor([]), 1, 1)).toBeCloseTo(base + 0.1)
  })
})

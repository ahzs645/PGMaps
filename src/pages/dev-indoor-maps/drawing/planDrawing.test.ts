import { expect, it, vi } from 'vitest'
import { lineHeight, planStrokes, readPlanDrawing } from './planDrawing'

const file = {
  version: 1,
  floor: '1',
  unit: 'cm',
  layers: { walls: [[1000, -2000, 250, 0, 0, 25]], doors: [[0, 0, 90, 0]], fixtures: [[5, 5, 5, 5]] },
  rooms: [
    [1000, -2000, '1-1'],
    [9000, 0, '1-2'],
  ],
  differences: { drawing: [[0, 0, 100, 0]], model: [] },
  toleranceCm: 15,
}

it('reads steps in centimetres as places in metres', () => {
  const { layers, rooms, toleranceCm } = readPlanDrawing(file)
  expect([...layers.walls[0]]).toEqual([10, -20, 12.5, -20, 12.5, -19.75])
  expect(layers.windows).toEqual([])
  expect(rooms).toEqual([
    [10, -20],
    [90, 0],
  ])
  expect(toleranceCm).toBe(15)
})

it('says so when a file is of another kind or a line is broken', () => {
  expect(() => readPlanDrawing(undefined)).toThrow('floor plan drawing')
  expect(() => readPlanDrawing({ ...file, version: 2 })).toThrow('cannot read')
  expect(() => readPlanDrawing({ ...file, layers: { walls: [[1, 2, 3]] } })).toThrow('does not read')
  expect(() => readPlanDrawing({ ...file, layers: { walls: [[1, 2, 3, null]] } })).toThrow('does not read')
})

it('shows small things only from close by, and the differences alone when asked', () => {
  const drawing = readPlanDrawing(file)
  const count = (scale: number) => planStrokes(drawing, 'over', scale).flatMap(({ lines }) => lines).length
  expect(count(4)).toBe(2)
  expect(count(20)).toBe(3)
  const apart = planStrokes(drawing, 'differences', 20)
  expect(apart.map(({ of, lines }) => [of, lines.length])).toEqual([
    ['model', 0],
    ['drawing', 1],
  ])
  expect(planStrokes(drawing, 'off', 20)).toEqual([])
})

it('lays a line at the height of the room beside it, and works that out once', () => {
  const { layers, rooms } = readPlanDrawing(file)
  const surface = vi.fn((x: number) => (x < 50 ? 1 : 5))
  const floor = {}
  expect(lineHeight(floor, rooms, layers.walls[0], surface)).toBeCloseTo(1.02)
  expect(lineHeight(floor, rooms, layers.walls[0], surface)).toBeCloseTo(1.02)
  expect(surface).toHaveBeenCalledTimes(1)
})

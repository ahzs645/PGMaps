import { expect, it } from 'vitest'
import { footprint } from './footprint'

it('covers what a floor covers', () => {
  const positions = new Float32Array([10, 760, 20, 20, 760, 20, 20, 760, 28, 10, 760, 28])
  const { corner, cell, across, cells } = footprint([{ positions, indices: new Uint32Array([0, 1, 2]) }])
  const at = (x: number, z: number) =>
    cells[Math.floor((z - corner[1]) / cell) * across + Math.floor((x - corner[0]) / cell)]
  expect(corner).toEqual([10, 20])
  expect(at(18, 22)).toBe(255)
  expect(at(12, 26)).toBe(0)
  expect(footprint([]).cells).toHaveLength(1)
})

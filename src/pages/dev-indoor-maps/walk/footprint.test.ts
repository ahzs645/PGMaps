import { expect, it } from 'vitest'
import { footprint, roomsOf } from './footprint'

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

it('leaves out what has a roof and no floor, but not a gap under a wall', () => {
  const plate = (id: string, west: number, east: number, y: number) => ({
    id,
    positions: new Float32Array([west, y, 0, east, y, 0, east, y, 8, west, y, 0, east, y, 8, west, y, 8]),
    indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
  })
  const { corner, cell, across, cells } = roomsOf([
    plate('floor', 0, 4, 0),
    plate('floor', 4.6, 8, 0),
    plate('ceiling', -5, 8, 3),
  ])
  const at = (x: number, z: number) =>
    cells[Math.floor((z - corner[1]) / cell) * across + Math.floor((x - corner[0]) / cell)]
  expect([at(2, 4), at(4.3, 4), at(6, 4)]).toEqual([255, 255, 255])
  expect([at(-4, 4), at(-0.6, 4)]).toEqual([0, 0])
})

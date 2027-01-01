import { expect, it } from 'vitest'
import heights from './door-heights.json'
import { FRAME, type DoorHeights } from './exteriorDoors'
import { rootedWalls } from './exteriorShell'
import { leavesOnGround } from './groundDoors'
import type { Shell } from './shellFaces'

it('brings a door of the model down to the ground and leaves its head and the wall', () => {
  const { at, floor, lift } = heights.leaves[0]
  const [x, z] = [(at[0] + at[1]) / 2, (at[2] + at[3]) / 2]
  const colour = [FRAME >> 16, (FRAME >> 8) & 255, FRAME & 255]
  const shell = (rgb: number[]): Shell => ({
    positions: new Float32Array([x, floor, z, x, floor + 2.3, z, x, floor + 1.2, z]),
    colors: new Uint8Array([...rgb, ...rgb, ...rgb]),
    indices: new Uint32Array([0, 1, 2]),
    labels: [],
    common: 3,
    solidEnd: 3,
  })
  const before = shell(colour)
  const after = leavesOnGround(before).positions
  expect(after[1]).toBeCloseTo(floor + lift, 3)
  expect(Math.abs(after[4] - before.positions[4])).toBeLessThan(0.03)
  expect(leavesOnGround(shell([240, 240, 240])).positions).toEqual(before.positions)
})

it('brings the head of a whole door down with its foot', () => {
  const { at, floor, lift } = (heights as DoorHeights).leaves.find(({ whole }) => whole)!
  const [x, z] = [(at[0] + at[1]) / 2, (at[2] + at[3]) / 2]
  const colour = [FRAME >> 16, (FRAME >> 8) & 255, FRAME & 255]
  const { positions } = leavesOnGround<Shell>({
    positions: new Float32Array([x, floor, z, x, floor + 2.2, z, x, floor + 1.2, z]),
    colors: new Uint8Array([...colour, ...colour, ...colour]),
    indices: new Uint32Array([0, 1, 2]),
    labels: [],
    common: 3,
    solidEnd: 3,
  })
  expect(positions[1]).toBeCloseTo(floor + lift, 3)
  expect(positions[4]).toBeCloseTo(floor + 2.2 + lift, 3)
})

it('puts the walls and rooms that the ground may hide before the windows', () => {
  const [wall, window, slab] = [0x8a9da9, 0x9ccbd2, 0xaac3ce]
  const tints = [wall, window, wall, slab].flatMap((c) => [0, 1, 2].flatMap(() => [c >> 16, (c >> 8) & 255, c & 255]))
  const shell: Shell = {
    positions: new Float32Array(36),
    colors: new Uint8Array(tints),
    indices: Uint32Array.from({ length: 12 }, (_, i) => i),
    labels: [],
    common: 3,
    solidEnd: 12,
  }
  const { indices, common, rooms, rooted } = rootedWalls(shell)
  // The first is the foot of a wall, which the ground always hides. Then come a room's slab, a wall and a window.
  expect([...indices]).toEqual([0, 1, 2, 9, 10, 11, 6, 7, 8, 3, 4, 5])
  expect([common, rooms, rooted]).toEqual([3, 6, 9])
})

import { expect, it, vi } from 'vitest'

import { snapPoint } from './snapPick'

// Seen straight on: across is x, down is y, and depth is z.
const project = (x: number, y: number, z: number) => ({ x, y, depth: z })
const roof = [0, 0, 10, 100, 0, 10]
const behind = [0, -3, 40, 100, -3, 40]
const shown = () => true

it('takes the corner beside a click that landed past it', () => {
  const spot = snapPoint(roof, project, { x: -3, y: -2 }, 8, shown)
  expect(spot).toMatchObject({ point: [0, 0, 10], corner: true })
})

it('takes the edge where no corner is near', () => {
  const spot = snapPoint(roof, project, { x: 40, y: 3 }, 8, shown)
  expect(spot).toMatchObject({ point: [40, 0, 10], corner: false })
})

it('prefers the nearer surface, unless the click is plainly on the one behind', () => {
  const both = [...behind, ...roof]
  expect(snapPoint(both, project, { x: 0, y: -2 }, 8, shown)?.point).toEqual([0, 0, 10])
  const higher = [0, -7, 40, 100, -7, 40]
  expect(snapPoint([...higher, ...roof], project, { x: 0, y: -7 }, 8, shown)?.point).toEqual([0, -7, 40])
})

it('never takes a corner that something hides', () => {
  const visible = (spot: { depth: number }) => spot.depth > 20
  expect(snapPoint([...roof, ...behind], project, { x: 0, y: 0 }, 8, visible)?.point).toEqual([0, -3, 40])
  expect(snapPoint(roof, project, { x: 0, y: 0 }, 8, () => false)).toBeNull()
})

it('leaves a click alone when nothing is in reach, and does not ask the model', () => {
  const visible = vi.fn(shown)
  expect(snapPoint(roof, project, { x: 50, y: 30 }, 8, visible)).toBeNull()
  expect(visible).not.toHaveBeenCalled()
})

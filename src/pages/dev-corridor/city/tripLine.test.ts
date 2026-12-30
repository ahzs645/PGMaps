import { expect, it } from 'vitest'
import { makeGround } from './terrain'
import { departureTrace } from './tripLine'

it('keeps a scheduled trip on the terrain and never connects clipped sections', () => {
  const ground = makeGround({ side: 3, spacing: 20, origin: [0, 0], elevations: [0, 0, 0, 0, 10, 0, 0, 0, 0] })
  const { update, line } = departureTrace(ground)
  expect(line.visible).toBe(false)
  update([
    [
      [-20, 0],
      [20, 0],
    ],
    [
      [20, 20],
      [10, 20],
    ],
  ])
  expect(line.visible).toBe(true)
  const start = line.geometry.getAttribute('instanceStart')
  const end = line.geometry.getAttribute('instanceEnd')
  expect(start.count).toBe(3)
  expect(start.getY(0)).toBeCloseTo(-8.5)
  expect(end.getY(0)).toBeCloseTo(1.5)
  expect(end.getZ(1)).toBe(0)
  expect(start.getZ(2)).toBe(20)
  expect(end.getX(2)).toBe(10)
  update(null)
  expect(line.visible).toBe(false)
  line.geometry.dispose()
  line.material.dispose()
})

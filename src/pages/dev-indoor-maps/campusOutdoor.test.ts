import { expect, it } from 'vitest'

import { lampPosts, LAMP_HEIGHT } from './courtyard'
import { outdoorDrawing } from './campusOutdoor'
import { photoFrame } from './campusPhoto'

it('stands each courtyard lamp at its own place, in metres', () => {
  const [lng, lat] = lampPosts[0]
  const frame = photoFrame({ lng: lng + 0.001, lat: lat - 0.001 })
  const { positions, colors, indices } = outdoorDrawing(frame)
  expect(indices.length).toBe(positions.length / 3)
  expect(colors.length).toBe(positions.length)
  expect(positions.every(Number.isFinite)).toBe(true)
  for (const at of lampPosts) {
    const [x, , z] = frame.point({ lng: at[0], lat: at[1], elevation: 0 })
    const heights: number[] = []
    for (let i = 0; i < positions.length; i += 3)
      if (Math.hypot(positions[i] - x, positions[i + 2] - z) < 0.5) heights.push(positions[i + 1])
    expect(Math.max(...heights) - Math.min(...heights)).toBeCloseTo(LAMP_HEIGHT, 0)
  }
})

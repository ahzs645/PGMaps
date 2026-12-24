import { expect, it } from 'vitest'

import { metresBelowFloor } from './groundCheck'

const camera = { lng: 0, lat: 0, altitudeMeters: 95 }

it('says how far a camera is under its floor, past the floor’s own error', () => {
  expect(metresBelowFloor(camera, () => 100, 0.5)).toBe(5)
  expect(metresBelowFloor(camera, () => 95.4, 0.5)).toBeNull()
  expect(metresBelowFloor(camera, () => 90, 0.5)).toBeNull()
})

it('says nothing where the floor is not known', () => {
  expect(metresBelowFloor(camera, () => null, 0.5)).toBeNull()
  expect(metresBelowFloor(camera, () => NaN, 0.5)).toBeNull()
})

import { expect, test } from '@playwright/test'
import type { Line } from './src/model'
import { roadPens } from './src/roads'

test('Old Forest Road adds ink between the same sheet positions as the camera zooms in', () => {
  const road: Line = {
    kind: 'line',
    id: 'base-rhov-old-forest-road',
    type: 'road',
    minZoom: 0,
    base: true,
    major: true,
    unit: 7,
    pts: [
      [0, 0],
      [10, 0],
    ],
  }
  const faint = roadPens(road, 1.85)
  expect(faint.spacing).toBe(roadPens(road, 1).spacing)
  expect(faint.infill).toBeCloseTo(0.145885, 5)
  const full = roadPens(road, 5)
  expect(full.spacing).toBe(faint.spacing / 2)
  expect(full.infill).toBeCloseTo(0.976655, 5)
  expect(full.radius * 5).toBeCloseTo(1.75)
  // Bywater's path first gains a very faint second set at close zoom.
  const path = { ...road, type: 'path', base: false, major: false, minZoom: 10, unit: 0.9 }
  expect(roadPens(path, 14).infill).toEqual(0)
  const near = roadPens(path, 48)
  expect(near.infill * 0.8).toBeCloseTo(0.022425, 5)
  expect(near.radius * 48).toBeCloseTo(0.952)
})

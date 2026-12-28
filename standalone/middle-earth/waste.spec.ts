import { expect, test } from '@playwright/test'
import type { Area, Box } from './src/model'
import { wasteSurvey } from './src/waste'

test('Brown Lands keeps its original stipple as the finer layers come in', () => {
  // This window is fully inside the patch, away from the feathered edge.
  const area: Area = {
    id: 'rhov-brown-lands',
    kind: 'area',
    type: 'waste',
    minZoom: 2.5,
    density: 0.5,
    poly: [
      [1160, 515],
      [1210, 515],
      [1210, 560],
      [1160, 560],
    ],
  }
  const survey = wasteSurvey([area])
  const crop: Box = [1180, 535, 1190, 541]
  function sample(z: number, box = crop) {
    const dots = new Map<string, number>()
    survey(box, z, (x, y, index, _scale, opacity) => dots.set([x, y, index].join(','), opacity))
    return dots
  }

  expect([2, 2.2, 3, 6, 12, 30, 64, 96].map((z) => sample(z).size)).toEqual([0, 2, 6, 9, 18, 60, 309, 756])
  const key = '1185.4434814453125,540.4566650390625,3'
  expect(sample(2.2).get(key)).toBeCloseTo(0.3696)
  expect(sample(3).get(key)).toBeCloseTo(0.7)
  expect(sample(96, [1185, 540, 1186, 541]).get(key)).toBeCloseTo(0.7)
  const wet = wasteSurvey([{ ...area, fieldWater: [540 * 2048 + 1185] }])
  const marks: number[] = []
  wet([1185, 540, 1186, 541], 96, (x) => marks.push(x))
  expect(marks).toHaveLength(0)
})

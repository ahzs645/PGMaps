import { expect, it } from 'vitest'
import type { Walk } from '@/lib/sidewalks/types'
import { surveyText } from './look'

it('tells a path the survey found nothing on from one it never saw', () => {
  const walk: Walk = {
    id: '1',
    kind: 'sidewalk',
    name: '',
    width: 1.5,
    surface: 'Concrete',
    built: null,
    surveyed: true,
  }
  expect(surveyText([], walk)).toBe('None of these noted')
  expect(surveyText([], { ...walk, surveyed: false })).toBe('Not surveyed')
  expect(surveyText(['blocked', 'noRamp', 'blocked'], walk)).toBe('No curb ramp; Pole, sign or hydrant in the way (2)')
})

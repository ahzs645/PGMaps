import { expect, it } from 'vitest'
import { gradientStop } from '../src/maps/gradientStop'

it('keeps the pale end of a heatmap scale pale', () => {
  expect(gradientStop('rgba(59,130,246,0.28)')).toEqual({ stopColor: 'rgb(59, 130, 246)', stopOpacity: 0.28 })
  expect(gradientStop('#22c55e')).toEqual({ stopColor: '#22c55e', stopOpacity: 1 })
})

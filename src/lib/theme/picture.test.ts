import { expect, it } from 'vitest'
import { relativeLuminance } from '@/lib/interfaceTheme'
import { lightPictureColour, pictureColour } from './picture'

it('reads as text on white and keeps shades of one hue apart', () => {
  for (const colour of ['#ffe073', '#75ecd1', '#fffada', '#b1d87e', '#50d5ff', '#94f8ad', '#ffffff', '#ffb656']) {
    expect(1.05 / (relativeLuminance(lightPictureColour(colour)) + 0.05), colour).toBeGreaterThan(4.5)
  }
  expect(lightPictureColour('#50d5ff')).not.toBe(lightPictureColour('#799bff'))
})
it('leaves dark colours, and what is not a plain hex colour, alone', () => {
  expect(lightPictureColour('#1d2021')).toBe('#1d2021')
  expect(lightPictureColour('rgba(0,0,0,0)')).toBe('rgba(0,0,0,0)')
  expect(pictureColour('#50d5ff', false)).toBe('#50d5ff')
})

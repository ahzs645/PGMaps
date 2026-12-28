import { expect, it } from 'vitest'
import { lab } from 'd3'
import { metric } from '../../../standalone/atlas/src/model'
import { lightRamp } from './atlasTheme'

it('retains every atlas bin and the source palette while mapping high values to darker colours', () => {
  const { ramp } = metric('Income', '', '', 30_000, 165_000, '22264e 12618c 00bdaa fef990')
  const dark = [...ramp]
  const light = lightRamp(ramp)
  expect(ramp).toEqual(dark)
  expect(light).toHaveLength(25)
  const brightness = light.map((colour) => lab(colour).l)
  expect(brightness[0]).toBeGreaterThan(90)
  expect(brightness.at(-1)).toBeLessThan(45)
  for (let i = 1; i < brightness.length; i++) expect(brightness[i]).toBeLessThan(brightness[i - 1])
})

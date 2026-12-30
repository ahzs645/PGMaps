import { expect, it } from 'vitest'
import type { RadarVolume } from '../radar-volume/types'
import { stormLegend } from './legend'
import { DEFAULT_CAMERA, domainKm, projection } from './projection'
import { DEFAULT_STORM_SETTINGS } from './types'
import { radarCode } from './volume'

const volume: RadarVolume = {
  site: 'KTLX',
  time: '2013-05-31T23:32:59Z',
  bounds: [-98, 35, -97, 36],
  bottomKm: 0,
  topKm: 20,
  width: 1,
  height: 1,
  depth: 1,
  data: Uint8Array.of(radarCode(48)),
}
const view = projection(domainKm(volume, 1), DEFAULT_CAMERA, 800, 600)
const settings = { ...DEFAULT_STORM_SETTINGS, style: 'reflectivity', section: 'none', grid: true } as const

it('places the storm scale by value and marks what the threshold hides', () => {
  const legend = stormLegend(volume, { ...settings, threshold: 20 }, view, 10)
  expect(legend.title).toBe('KTLX · dBZ')
  expect(legend.detail).toMatch(/^10 km grid · \d+× height$/)
  expect(legend.masked).toBe(25)
  expect(legend.scale?.ticks.map(({ value, position }) => [value, position])).toEqual([
    [0, 0],
    [20, 25],
    [40, 50],
    [60, 75],
    [80, 100],
  ])
  const drizzle = stormLegend(volume, { ...settings, threshold: -10 }, view, 10)
  expect(drizzle.masked).toBe(0)
  expect(drizzle.scale?.ticks[0]).toEqual({ value: -10, position: 0 })
  expect(drizzle.scale?.stops[0].position).toBe(0)
})

it('leaves out the scale where the colours carry no value', () => {
  const legend = stormLegend(volume, { ...settings, style: 'cloud', rain: true, grid: false }, view, 10)
  expect(legend).toMatchObject({
    title: 'KTLX · Cloud rendering',
    scale: null,
    masked: 0,
    simulated: 'rain',
    wind: null,
  })
  expect(legend.detail).not.toContain('grid')
})

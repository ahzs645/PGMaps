import { describe, expect, it } from 'vitest'

import { scaleGroups, scaleReading, scaleSample, scaleSettings, scaleUnits } from '@/lib/mapApps/scale'
import { greatCircleMeters, scaleBarFor } from './map-scale'

describe('scale bar length', () => {
  it('picks the longest 1, 2 or 5 × 10ⁿ that fits', () => {
    expect(scaleBarFor(10, 100)).toEqual({ meters: 1000, pixels: 100, label: '1 km' })
    expect(scaleBarFor(4, 100)).toMatchObject({ meters: 200, label: '200 m' })
    expect(scaleBarFor(4, 100)!.pixels).toBeCloseTo(50, 10)
    expect(scaleBarFor(60, 100)).toMatchObject({ meters: 5000, label: '5 km' })
    expect(scaleBarFor(0.004, 100)).toMatchObject({ meters: 0.2, label: '20 cm' })
  })

  it('never draws a bar longer than it may', () => {
    for (const mpp of [0.37, 1.9, 7.3, 22, 180, 950]) expect(scaleBarFor(mpp, 120)!.pixels).toBeLessThanOrEqual(120)
  })

  it('draws nothing for a meaningless scale', () => {
    expect(scaleBarFor(0)).toBeNull()
    expect(scaleBarFor(Number.NaN)).toBeNull()
  })
})

describe('great-circle distance', () => {
  it('shrinks a degree of longitude with latitude, as the ground does', () => {
    const equator = greatCircleMeters({ lng: 0, lat: 0 }, { lng: 1, lat: 0 })
    const princeGeorge = greatCircleMeters({ lng: -122.75, lat: 53.9 }, { lng: -121.75, lat: 53.9 })
    expect(equator).toBeCloseTo(111195, -1)
    expect(princeGeorge / equator).toBeCloseTo(Math.cos((53.9 * Math.PI) / 180), 3)
  })
})

describe('scale menu shared by the map clients', () => {
  it('samples the same midline and pitch limit with explicit map overrides', () => {
    expect(scaleSample(390, 60)).toEqual({ start: [0, 195], end: [100, 195], width: 100 })
    expect(scaleSample(390, 61)).toBeNull()
    expect(scaleSample(390, 61, 75, 70)).toEqual({ start: [0, 195], end: [75, 195], width: 75 })
    expect(scaleSample(0, 0)).toBeNull()
    expect(scaleSample(390, 0, 0)).toBeNull()
  })

  it('fits the displayed distance to the projected length for every unit and width', () => {
    for (const { value } of scaleUnits) {
      for (const max of [72, 100, 120]) {
        for (const resolution of [0.004, 0.7, 5, 16, 40, 880, 9200]) {
          const metric = scaleBarFor(resolution, max)
          const reading = scaleReading(metric, value, scaleBarFor, max)!
          expect(reading.pixels).toBeLessThanOrEqual(max + 1e-9)
          expect(reading.pixels * resolution).toBeCloseTo(reading.meters, 8)
          if (value === 'dual') expect(reading.pixels).toBe(metric?.pixels)
        }
      }
      expect(scaleReading(null, value, scaleBarFor)).toBeNull()
    }
  })
  it('uses feet, miles and nautical miles without relabelling a metric length', () => {
    const distance = scaleBarFor(20)
    expect(scaleReading(distance, 'imperial', scaleBarFor)).toMatchObject({ meters: 1609.344, label: '1 mi' })
    expect(scaleReading(distance, 'nautical', scaleBarFor)).toMatchObject({ meters: 1852, label: '1 nmi' })
    expect(scaleReading(scaleBarFor(1), 'imperial', scaleBarFor)?.label).toBe('200 ft')
    expect(scaleReading(distance, 'dual', scaleBarFor)?.label).toBe('2 km · 1.24 mi')
  })
  it('restores valid selections independently and keeps one choice per group', () => {
    const prefs = scaleSettings({ unit: 'imperial', style: 'unknown' })
    expect(prefs).toEqual({ unit: 'imperial', style: 'line' })
    expect(scaleSettings(null)).toEqual({ unit: 'metric', style: 'line' })
    let settings = prefs
    const groups = scaleGroups(settings, (next) => {
      settings = next
    })
    expect(groups.map((group) => group.label)).toEqual(['Units', 'Design'])
    expect(groups[1].choices.map((item) => item.preview)).toEqual(['line', 'blocks'])
    const actions = [...groups[0].choices, ...groups[1].choices]
    expect(actions.filter((a) => a.selected).map((a) => a.id)).toEqual(['imperial', 'line'])
    actions.find((a) => a.id === 'blocks')!.onPress()
    expect(settings).toEqual({ unit: 'imperial', style: 'blocks' })
  })
})

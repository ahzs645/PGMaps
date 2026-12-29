import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readAreaMeasures } from '@/lib/areaMeasures/areaMeasures'
import { cityAreaMeasures } from './areaMeasures'
import { CITY_ACCESS_MEASURES, LONGEST, cityMeasureKey } from './areaMeasureSet'
import type { CityAccess } from './types'

const read = (name: string) => JSON.parse(readFileSync(`public/data/city-access/${name}.json`, 'utf8')) as unknown
const city = read('prince-george') as CityAccess
const file = cityAreaMeasures(city)

describe('City access for the labs', () => {
  it('is published in step with the city’s own file: run city-access:areas', () => {
    expect(read('prince-george-areas')).toEqual(file)
    expect(city.built.limitMinutes).toBe(LONGEST)
  })

  it('has every measure the set lists, and no other, for every block and area', () => {
    for (const level of ['da', 'db'] as const) {
      expect(Object.keys(file.levels[level]!.values).sort()).toEqual(
        CITY_ACCESS_MEASURES.measures.map(({ key }) => key).sort(),
      )
      const rows = readAreaMeasures(CITY_ACCESS_MEASURES, level, file)
      expect(rows.size).toBe(level === 'da' ? 135 : 813)
      for (const row of rows.values()) expect(Object.values(row).every((value) => value !== null)).toBe(true)
    }
  })

  it('never makes snow or leaving the bike at home quicker', () => {
    const { values } = file.levels.db!
    values['gp.noCycling'].forEach((minutes, i) => expect(minutes!).toBeGreaterThanOrEqual(values.gp[i]!))
    values['jobs45.noCycling'].forEach((share, i) => expect(share!).toBeLessThanOrEqual(values.jobs45[i]!))
  })

  it('shows somewhere out of reach as far, not as nothing', () => {
    const walk = city.services.find(({ id }) => id === 'library')!.times.winter
    const lost = walk.walk.findIndex((minutes, i) => minutes < 0 && walk.bus[i] < 0)
    expect(lost).toBeGreaterThan(-1)
    expect(file.levels.db!.values['library.snowNoCycling'][lost]).toBe(LONGEST)
  })

  it('averages an area over its blocks by the people the service is for', () => {
    const area = '59530018'
    const inside = city.blocks.id.map((id, i) => (id.startsWith(area) ? i : -1)).filter((i) => i >= 0)
    const mean = (weights: number[]) => {
      const values = file.levels.db!.values.secondary
      const all = inside.reduce((sum, i) => sum + weights[i], 0)
      return inside.reduce((sum, i) => sum + values[i]! * weights[i], 0) / all
    }
    const { codes, values } = file.levels.da!
    expect(values.secondary[codes.indexOf(area)]).toBeCloseTo(mean(city.blocks.secondary), 0)
  })

  it('finds the measure for what the page shows, and none without the bus', () => {
    const modes = { walk: true, bus: true, cycle: false }
    expect(cityMeasureKey('gp', modes, 'winter')).toBe('gp.snowNoCycling')
    expect(cityMeasureKey({ jobsWithin: 30 }, { ...modes, cycle: true }, 'usual')).toBe('jobs30')
    expect(cityMeasureKey('gp', { ...modes, bus: false }, 'usual')).toBeUndefined()
  })
})

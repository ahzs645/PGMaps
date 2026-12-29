import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bcgsMapsheet } from '@/lib/forestry/blockSheet/bcgs'
import { galleryLayer } from '@/lib/layerGallery/catalogue'
import {
  ageLabel,
  annual,
  forestComparison,
  models,
  route,
  sheetCentre,
  sitesFor,
  solarClass,
  themes,
  through,
  type Data,
  type Grid,
  type Mode,
  type Season,
} from './model'

const read = (name: string) => JSON.parse(readFileSync(new URL('./' + name + '.json', import.meta.url), 'utf8'))
const data: Data = {
  mines: read('mines'),
  energy: read('energy'),
  solar: read('solar'),
  fires: read('fires'),
  harvest: read('harvest'),
}
const rows = (mode: Mode, year = 2026) => sitesFor(data, mode, year, 1100, 25)

describe('BC resource registers', () => {
  it('keeps the inventories independent and each record addressable', () => {
    const counts = {
      mines: 51,
      geology: 25,
      stations: 170,
      turbines: 300,
      dams: 97,
      solar: 365,
      harvest: 3972,
      fires: 252,
    }
    for (const mode of Object.keys(counts) as (keyof typeof counts)[]) {
      const records = rows(mode, mode === 'fires' ? 2023 : 2026)
      expect(records).toHaveLength(counts[mode])
      expect(new Set(records.map((r) => r.id)).size).toBe(records.length)
      expect(records.every((r) => r.at[0] < -110 && r.at[0] > -141 && r.at[1] > 47 && r.at[1] < 61)).toBe(true)
    }
    expect(
      rows('mines')
        .slice(0, 5)
        .map((s) => s.id),
    ).toEqual(Object.keys(models))
    expect(rows('geology')[0]).toMatchObject({ name: 'Mount Milligan', group: 'Intrusive' })
    const grid: Grid = read('grid')
    expect(grid.km).toBe(22549)
    expect(grid.paths.every((p) => p.length >= 2)).toBe(true)
    for (const theme of Object.values(themes)) for (const id of theme.layers) expect(galleryLayer(id)).toBeTruthy()
  })
  it('maps every grouped sheet back to its original BCGS code', () => {
    expect(data.harvest!.cells.filter(([name]) => bcgsMapsheet(...sheetCentre(name)) !== name)).toEqual([])
    expect(data.harvest!.cells.reduce((n, [, , years]) => n + through(years, 2026).openings, 0)).toBe(
      296583 - 5798 - 10,
    )
  })
  it('separates the first planting from the opening and represents missing years as gaps', () => {
    const records: Season[] = [
      [2001, 1, 340, 0, 0, 200, 140],
      [2003, 0, 0, 1, 201, 0, 0],
    ]
    expect(through(records, 2001)).toMatchObject({ openings: 1, gross: 34, planted: 0 })
    expect(through(records, 2003)).toMatchObject({ openings: 1, gross: 34, planted: 1, treated: 20.1 })
    expect(ageLabel(through(records, 2003))).toMatch(/Insufficient/)
    expect(ageLabel({ gross: 100, known: 60, older: 30, openings: 1, planted: 0, treated: 0 })).toMatch(/^50%/)
    expect(annual(data, 'harvest', 2001, 2003, records)).toEqual([
      { year: 2001, primary: 34, secondary: null },
      { year: 2002, primary: null, secondary: null },
      { year: 2003, primary: null, secondary: 20.1 },
    ])
  })
  it('selects historical fires by fire year and keeps an absent category blank', () => {
    expect(data.fires?.every((f) => f[6] >= 100)).toBe(true)
    expect(annual(data, 'fires', 2023, 2023)[0].primary).toBeCloseTo(
      rows('fires', 2023).reduce((a, s) => a + Number(s.value), 0),
    )
    expect(annual(data, 'fires', 2023, 2023, undefined, ['Person', 'Lightning', 'Unknown'])[0].primary).toBeNull()
  })
  it('screens original municipal samples including equality at both limits', () => {
    expect(solarClass(1100, 25000, 1100, 25)).toBe('match')
    expect(solarClass(1099, 25000, 1100, 25)).toBe('low')
    expect(solarClass(1100, 25001, 1100, 25)).toBe('far')
    expect(data.solar?.find((s) => s.name === 'Prince George')).toMatchObject({ annual: 1056, metres: 1582 })
    expect(data.solar?.every((s) => s.monthly.length === 12 && s.metres >= 0)).toBe(true)
  })
  it('bounds the calendar to each register', () => {
    expect(route(new URLSearchParams('view=forests&mode=fires&year=2026')).year).toBe(2023)
    expect(route(new URLSearchParams('view=forests&mode=loss&year=1918')).year).toBe(2025)
    expect(route(new URLSearchParams('view=energy&mode=harvest')).mode).toBe('stations')
  })
  it('carries a chosen forest year into the nearest supported BC comparison, keeping first visits independent', () => {
    const change = (query: string, next: Mode) =>
      forestComparison(next, route(new URLSearchParams('view=forests&' + query)).forestYear)
    expect(change('mode=harvest', 'fires')).toEqual({})
    expect(change('mode=fires', 'loss')).toEqual({})
    expect(change('mode=fires&fire=current&year=2017', 'harvest')).toEqual({})
    expect(change('mode=fires&year=2026', 'loss')).toEqual({})
    expect(change('mode=fires&year=2017', 'loss')).toEqual({ year: '2017', scale: 'bc' })
    expect(change('mode=loss&year=2017', 'harvest')).toEqual({ year: '2017' })
    expect(change('year=2017', 'fires')).toEqual({ year: '2017' })
    expect(change('year=1900', 'fires')).toEqual({ year: '1917', fire: 'perimeters' })
    expect(change('year=1949', 'fires')).toEqual({ year: '1949', fire: 'perimeters' })
    expect(change('year=1950', 'fires')).toEqual({ year: '1950' })
    expect(change('year=1950', 'loss')).toEqual({ year: '2000', scale: 'bc' })
    expect(change('year=2026', 'fires')).toEqual({ year: '2026', fire: 'season' })
    expect(change('mode=fires&fire=season', 'loss')).toEqual({ year: '2025', scale: 'bc' })
  })
})

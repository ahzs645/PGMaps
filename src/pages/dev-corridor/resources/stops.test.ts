import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { annual, sitesFor, type Data, type Mode } from './model'
import { peakGross, regionalStops, related } from './stops'

const read = (file: string) => JSON.parse(readFileSync(new URL('./' + file + '.json', import.meta.url), 'utf8'))
const data: Data = {
  mines: read('mines'),
  energy: read('energy'),
  rivers: read('rivers'),
  harvest: read('harvest'),
  fires: null,
  solar: null,
}
const records = (mode: Mode, year = 2026) => sitesFor(data, mode, year, 1100, 25)

describe('resource chapters', () => {
  it('uses seven regional power plants and never restores a filtered category', () => {
    const plants = records('stations')
    expect(regionalStops(plants).map((r) => r.name)).toEqual([
      'G.M. Shrum',
      'Mica',
      'Kootenay Canal',
      'Bridge River 2',
      'Kemano',
      'Meikle Wind',
      'Burrard',
    ])
    const biomass = plants.filter((p) => p.group === 'Biomass')
    expect(regionalStops(biomass)).toEqual(biomass.slice(0, 6))
    expect(regionalStops([])).toEqual([])
  })

  it('relates only named generating stations to BC Hydro agreements and supports the two-plant agreement', () => {
    const agreements = records('run-of-river')
    const plants = records('stations')
    const matched = agreements.flatMap((row) => related('run-of-river', row, null))
    expect(matched).toHaveLength(15)
    expect(agreements.filter((row) => related('run-of-river', row, null).length === 0)).toHaveLength(3)
    for (const row of agreements) {
      for (const link of related('run-of-river', row, null)) {
        const plant = plants.find((r) => r.id === link.id)!
        expect(related('stations', plant, data.rivers!).map((l) => l.id)).toEqual([row.id])
        expect(related('stations', { ...plant, at: [0, 0] }, data.rivers!)).toEqual([])
      }
    }
  })

  it('keeps a mine selection when opening its mapped geology and leaves exploration separate', () => {
    const mines = records('mines')
    expect(mines.flatMap((m) => related('mines', m, null))).toHaveLength(25)
    expect(related('mines', mines[0], null)).toMatchObject([{ mode: 'geology', id: 'mount-milligan' }])
    expect(related('geology', records('geology')[0], null)).toMatchObject([{ mode: 'mines', id: 'mount-milligan' }])
  })

  it('uses the peak in this RESULTS extraction and no future season in mapsheet details', () => {
    expect(peakGross(annual(data, 'harvest', 1900, 2026))?.year).toBe(1988)
    expect(peakGross([{ year: 2001, primary: null, secondary: 22 }])).toBeNull()
    const early = records('harvest', 1950)
    expect(early[0].name).toBe('092B081')
    for (const row of early) {
      const fact = Object.fromEntries(row.details)
      expect(Number(String(fact['Peak gross to date']).slice(0, 4))).toBeLessThanOrEqual(1950)
      expect(fact['No planting recorded']).not.toMatch(/-/)
    }
  })
})

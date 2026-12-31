import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { classify, summarize, summerNbr, years, type Sample } from './analysis'
import { makeExamples } from './examples'
import { decodeCanlad, sampleCanlad } from './canlad'
import { bareScale, greenScale, greenLegend, swatches, observation } from './display'

const { fields, forests } = makeExamples(
  JSON.parse(readFileSync(new URL('./delta.generated.json', import.meta.url), 'utf8')),
  JSON.parse(readFileSync(new URL('./pg.generated.json', import.meta.url), 'utf8')),
)

const scene: Sample = { id: 'clear', date: '2024-02-05', ndvi: 0.3, nbr2: 0.175, nbr: 0.1, clear: 1, total: 1 }
describe('Monthly field estimates', () => {
  it('uses both unrounded ratios and separates ambiguity from gaps', () => {
    expect(classify(scene)).toBe('bare')
    expect(classify({ ...scene, ndvi: 0 })).toBe('bare')
    expect(classify({ ...scene, ndvi: -0.01 })).toBe('mixed')
    expect(classify({ ...scene, nbr2: 0.1751 })).toBe('mixed')
    expect(classify({ ...scene, ndvi: 0.4997 })).toBe('mixed')
    expect(classify({ ...scene, ndvi: 0.5 })).toBe('green')
    expect(classify({ ...scene, nbr2: null })).toBe('unknown')
    expect(classify(undefined)).toBe('unknown')
    expect(observation(undefined, false).color).toBe(swatches.unknown)
    expect(greenScale.colorForValue(null)).toBe(greenLegend.missing.color)
    expect(greenScale.colorForValue(0)).not.toBe(greenLegend.missing.color)
    expect(bareScale.colorForValue(null)).toBe(greenLegend.missing.color)
    expect(bareScale.colorForValue(0)).not.toBe(bareScale.colorForValue(30))
    expect(bareScale.colorForValue(150)).toBe(bareScale.colorForValue(366))
  })
  it('preserves leap days, masked months and empty years without inflating the numerator', () => {
    const masked = { ...scene, date: '2024-03-01', ndvi: null, nbr: null, nbr2: null, clear: 0 }
    const samples = [scene, scene, masked, { ...scene, date: '2024-05-17', ndvi: 0.6 }]
    expect(summarize(samples, [2024])).toMatchObject({
      usable: 2,
      days: { bare: 29, green: 31, mixed: 0, unknown: 306 },
      greenShare: 50,
    })
    expect(summarize(samples, [2023])).toMatchObject({ usable: 0, days: { unknown: 365 }, greenShare: null })
  })
  it('reproduces the Delta audit and the July 2024 example', () => {
    expect(fields).toHaveLength(25)
    const counts = { bare: 0, green: 0, mixed: 0, unknown: 0 }
    for (const field of fields) {
      expect(new Set(field.samples.map((s) => s.date.slice(0, 7))).size).toBe(60)
      for (const s of field.samples) {
        if (s.clear / s.total >= 0.6 !== (s.ndvi !== null)) throw new Error(field.id + ' ' + s.date)
        counts[classify(s)]++
      }
    }
    expect(counts).toEqual({ bare: 108, green: 447, mixed: 383, unknown: 562 })
    const c3 = fields.find((s) => s.id === 'C3')!
    expect(summarize(c3.samples, years)).toMatchObject({
      usable: 38,
      green: 18,
      winterGreen: 0,
      winterUsable: 7,
      greenShare: 1800 / 38,
      days: { bare: 331, unknown: 668 },
    })
    expect(c3.samples.find((s) => s.date === '2024-07-18')?.ndvi).toBeCloseTo(0.6287, 4)
  })
})
describe('Forest evidence', () => {
  it('checks co-located national data separately from B.C. events', () => {
    const grid = decodeCanlad(readFileSync(new URL('./canlad.png', import.meta.url)))
    const [fire, both, harvest] = forests
    expect(sampleCanlad(grid, fire.point)).toMatchObject({ year: 2023, label: 'Wildfire' })
    expect(sampleCanlad(grid, [-122.256976, 53.571954])).toMatchObject({ year: 2023, label: 'Harvest / clearing' })
    expect(sampleCanlad(grid, harvest.point)).toBeNull()
    expect(sampleCanlad(grid, [-122.287296, 53.61668])).toMatchObject({ combined: true, year: 2024, harvestYear: null })
    expect(sampleCanlad(grid, [-122.359838, 53.667395])).toMatchObject({
      combined: true,
      year: 2014,
      harvestYear: 2016,
    })
    expect(sampleCanlad(grid, fields[0].point)).toBeUndefined()
    expect(both.history.harvest.events[0].year).toBe(2022)
    expect(both.history.fire.events[0].year).toBe(2023)
    expect(forests.map((s) => s.annual[2].filter(Boolean).length)).toEqual([21, 9, 6])
  })
  it('requires multiple usable summer observations and excludes other dates', () => {
    const june = { ...scene, date: '2024-06-20' }
    expect(summerNbr([scene, june], 2024)).toBeNull()
    expect(summerNbr([scene, june, { ...scene, date: '2024-08-01', nbr: 0.5 }], 2024)).toBeCloseTo(0.3)
  })
})

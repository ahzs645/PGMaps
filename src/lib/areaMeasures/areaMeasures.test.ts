import { describe, expect, it } from 'vitest'
import { readAreaMeasures, weightedMeans, type AreaMeasureSet } from './areaMeasures'
import { AREA_MEASURE_SETS } from './sets'

const set = {
  id: 'noise',
  measures: [{ key: 'day' }, { key: 'night' }],
} as unknown as AreaMeasureSet
const file = {
  schema: 'area-measures-v1',
  set: 'noise',
  levels: { da: { codes: ['1', '2'], values: { day: [55, null], night: [40] } } },
}

describe('area measures', () => {
  it('reads values by area, keeping nothing measured apart from zero', () => {
    const rows = readAreaMeasures(set, 'da', file)
    expect(rows.get('1')).toEqual({ day: 55, night: null })
    expect(rows.get('2')).toEqual({ day: null, night: null })
  })

  it('gives nothing for a level it lacks, another page’s file or another form', () => {
    expect(readAreaMeasures(set, 'db', file).size).toBe(0)
    expect(readAreaMeasures(set, 'da', { ...file, set: 'light' }).size).toBe(0)
    expect(readAreaMeasures(set, 'da', { ...file, schema: 'area-measures-v2' }).size).toBe(0)
    expect(readAreaMeasures(set, 'da', null).size).toBe(0)
  })

  it('averages small areas by their people, leaving out the ones with no value', () => {
    expect(
      weightedMeans(['1', '1', '1', '2', '3'], ['1', '2', '3'], [10, 30, null, 5, null], [1, 3, 50, 0, 2]),
    ).toEqual([25, null, null])
  })

  it('names every measure once, and only parts its own set has', () => {
    expect(new Set(AREA_MEASURE_SETS.map(({ id }) => id)).size).toBe(AREA_MEASURE_SETS.length)
    for (const { measures } of AREA_MEASURE_SETS) {
      const keys = measures.map(({ key }) => key)
      expect(new Set(keys).size).toBe(keys.length)
      expect(new Set(measures.map(({ label }) => label)).size).toBe(keys.length)
      for (const { parts = [] } of measures) expect(keys).toEqual(expect.arrayContaining(parts))
    }
  })
})

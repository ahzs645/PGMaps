import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NearestFilter } from 'three'
import { type Grid } from './catalogue'
import { coverageTexture } from './comparisons'
import { readDisplay } from './landmarks'
import { checkedPair, type SurveyFile } from './surveys/pair'
import { comparisonPlot, pairedTransect, surveyMarker } from './surveyPlot'

const grid: Grid = JSON.parse(readFileSync(new URL('./grids/milligan.json', import.meta.url), 'utf8'))
const data: SurveyFile = JSON.parse(readFileSync(new URL('./surveys/milligan.json', import.meta.url), 'utf8'))
const pair = checkedPair(grid, data)

describe('Milligan paired survey display', () => {
  it('restores the signed difference only for the Milligan survey pair', () => {
    const query = new URLSearchParams('surface=surveys&focus=line-30-108-30-178&difference=1')
    expect(readDisplay('milligan', query)).toMatchObject({ focus: 'line-30-108-30-178', difference: true })
    expect(readDisplay('gibraltar', query).difference).toBeUndefined()
    query.set('surface', 'bedrock')
    expect(readDisplay('milligan', query).difference).toBeUndefined()
    query.set('surface', 'surveys')
    for (const value of ['0', '', 'true', '1e0']) {
      query.set('difference', value)
      expect(readDisplay('milligan', query).difference).toBe(false)
    }
  })
  it('hides a pinned sample over a chart gap, and restores it only after leaving the chart', () => {
    const line = pairedTransect(pair, 'line-30-108-30-178')!
    const pin = line.path[0]
    expect(line.newer.length).toBe(840)
    expect(line.newer.covered).toBeCloseTo(192)
    expect(line.newer.rise).toBeNull()
    expect(surveyMarker(line.path[1], pin)).toBe(line.path[1])
    expect(surveyMarker('gap', pin)).toBeUndefined()
    expect(surveyMarker(undefined, pin)).toBe(pin)
    expect(surveyMarker(undefined, null)).toBeUndefined()
  })
  it('highlights only the paired 12 m blocks on the same north-up grid', () => {
    const tex = coverageTexture(pair)
    const { width, height, data } = tex.image
    if (!data) throw Error('Missing paired survey pixels')
    expect([width, height, tex.magFilter, tex.minFilter]).toEqual([
      grid.columns,
      grid.rows,
      NearestFilter,
      NearestFilter,
    ])
    const matches = pair.newer.dm.every((h, i) => {
      const p = 4 * ((height - 1 - Math.floor(i / width)) * width + (i % width))
      return data[p + 3] === 255 && data[p + 1] > 180 === (h !== null)
    })
    expect(matches).toBe(true)
    tex.dispose()
  })
  it('pairs both date profiles and plots changes with a symmetric vertical axis', () => {
    const first = pairedTransect(pair, '')!
    expect(first.newer.length).toBe(144)
    const { stations, layers } = comparisonPlot(first, false)
    expect(layers.filter((l) => l.kind === 'line').map((l) => l.name)).toEqual(['2025', '2021'])
    expect(stations[0].b).toBe(1104.7)
    const delta = comparisonPlot(pairedTransect(pair, 'long')!, true)
    expect(delta.stations[0].y).toBeCloseTo(0.1, 5)
    expect(delta.stations.at(-1)?.y).toBeCloseTo(-0.2, 5)
    expect(delta.low).toBe(-delta.high)
    expect(delta.layers[1].points).toBe(delta.stations)
  })
  it('restores only valid Milligan line keys and leaves gaps on both curves', () => {
    const key = 'line-25-110-25-150'
    const q = new URLSearchParams({ surface: 'surveys', focus: key })
    expect(readDisplay('milligan', q)).toMatchObject({ surface: 'surveys', focus: key })
    expect(readDisplay('fording', q)).toMatchObject({ surface: 'elevation', focus: '' })
    expect(pairedTransect(pair, 'line-111-110-25-150')).toBeNull()
    expect(pairedTransect(pair, 'line-10-81-10-81')).toBeNull()
    const custom = pairedTransect(pair, key)!
    const gap = comparisonPlot(custom, true).stations.find((s) => s.at[1] === 125)
    expect(gap).toMatchObject({ a: null, b: null, y: null })
  })
})

import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, it, expect } from 'vitest'
import { pairedMeans, spectralLoss } from '@/lib/forestry/sentinel'
import { localFrame } from '@/lib/geo/sceneCamera'
import { crownStand, surveySource } from '@/lib/forestry/forestScene'
import { mortalityFraction, simulateStand, readScenario } from '@/lib/forestry/forestSimulation'
import { roadsideObservations } from '@/pages/dev-forestry/roadsideObservations'
import {
  burnPair,
  recoveryPair,
  surveyPair,
  modelEvidence,
  plotCSV,
  pairedStructure,
  metricGrid,
  plotOf,
  structurePlots,
} from './observations'
import { decodeTile, parseScene, sceneParams, type Pair } from './surveys'

const tile = decodeTile(
  'forest',
  JSON.parse(
    gunzipSync(
      readFileSync(new URL('../../../../public/data/lidar/plumas/forest.json.gz', import.meta.url)),
    ).toString(),
  ),
)
const scan = tile.scans[1]
const scenario = { mortalityPercent: 2, years: 10, sentinel: true }
const pair = surveyPair('forest')
describe('Sentinel-2 and forest scenarios', () => {
  it('aligns plot centres with the LiDAR metres, rejecting gaps and other regions', () => {
    const frame = localFrame(tile.site)
    for (let i = 0; i < 100; i++) {
      const p = frame.point((i % 10) * 20 - 90, Math.floor(i / 10) * 20 - 90)
      expect(pair.end.locate(p.lng, p.lat)).toBe(i)
      expect(pair.at(p.lng, p.lat)).toEqual(pair.plot(i))
      expect(plotOf(4000 * Math.floor(i / 10) + (i % 10) * 20)).toBe(i)
    }
    expect(pair.at(-122.6456, 53.91042)).toBeUndefined()
    expect(roadsideObservations.at(...tile.site)).toBeUndefined()
    expect(pairedMeans(roadsideObservations)?.count).toBe(9702)
    expect(pairedMeans(pair)?.count).toBe(80)
    expect(pairedMeans(surveyPair('hillside'))).toBeUndefined()
    expect(pairedMeans(surveyPair('open'))?.count).toBe(100)
  })
  it('pairs the same plots for burn and recovery and reverses the dNBR sign only', () => {
    const burn = pairedMeans(burnPair('forest'))!
    const recovery = pairedMeans(recoveryPair('forest'))!
    expect(burn.count).toBe(74)
    expect(burn.before.ndvi - burn.after.ndvi).toBeCloseTo(0.37, 3)
    expect(burn.before.ndmi - burn.after.ndmi).toBeCloseTo(0.423, 3)
    expect(burn.before.nbr - burn.after.nbr).toBeCloseTo(0.632, 3)
    expect(recovery.after.nbr - recovery.before.nbr).toBeCloseTo(0.129, 3)
    for (const surface of ['dnbr', 'recovery'] as const) {
      const values = metricGrid('forest', { surface, flight: 0 })!.filter((x): x is number => x != null)
      expect(values).toHaveLength(74)
      expect(values.reduce((a, b) => a + b, 0) / values.length).toBeCloseTo(surface === 'dnbr' ? 0.632 : 0.129, 3)
    }
  })
  it('keeps the sensor date independent of the survey and does not use later images', () => {
    const views: Pair = [
      { surface: 'ndmi', flight: 0, spectral: '2022-07-13' },
      { surface: 'nbr', flight: 1, spectral: '2021-06-18' },
    ]
    expect(parseScene(new URLSearchParams(sceneParams('forest', views, 'split'))).pair).toEqual(views)
    expect(parseScene(new URLSearchParams('leftSentinel=bad')).pair[0].spectral).toBeUndefined()
    expect(modelEvidence('forest', { flight: 0, surface: 'trees', image: '2022' })).toBeUndefined()
    expect(modelEvidence('forest', { flight: 1, surface: 'landscape', image: '2018' })).toBeUndefined()
    expect(modelEvidence('forest', { flight: 1, surface: 'landscape', image: '2020' })?.end.day).toBe('2020-06-23')
    expect(modelEvidence('forest', { flight: 0, surface: 'landscape', image: '2022' })?.end.day).toBe('2022-07-13')
  })
  it('bounds the scenario, leaves gains alone and respects zero risk', () => {
    const before = { ndvi: 1, ndmi: 1, nbr: 1 },
      after = { ndvi: -1, ndmi: -1, nbr: -1 }
    expect(spectralLoss({ before, after })).toBe(1)
    expect(spectralLoss({ before: after, after: before })).toBe(0)
    expect(mortalityFraction(scenario, 1)).toBeCloseTo(1 - 0.96 ** 10)
    expect(mortalityFraction({ ...scenario, mortalityPercent: 75 }, 1)).toBe(1)
    expect(readScenario(scenario)).toEqual(scenario)
    const trees = crownStand(tile.site, scan.trees)
    expect(simulateStand(trees, scenario, roadsideObservations)).toEqual(simulateStand(trees, scenario))
    const live = simulateStand(trees, { ...scenario, mortalityPercent: 0 }, pair)
    expect(live.some((t, i) => t.slenderness < trees[i].slenderness)).toBe(true)
    expect(live.every((t, i) => t.drawing !== 'snag' && t.slenderness >= trees[i].slenderness * 0.8)).toBe(true)
  })
  it('uses the same conditioned crowns in native and WebGPU scenes without touching measurements', () => {
    const trees = crownStand(tile.site, scan.trees)
    const original = structuredClone(scan.trees)
    const native = simulateStand(trees, scenario, pair)
    const base = simulateStand(trees, scenario)
    expect(base.filter((t) => t.drawing === 'snag')).toHaveLength(43)
    expect(native.filter((t) => t.drawing === 'snag')).toHaveLength(70)
    const source = surveySource(tile.site, tile.z, scan, scenario, pair)
    expect(source.survey.points).toBe(scan.points)
    native.forEach((t, i) => {
      if (!pair.at(t.lng, t.lat)) expect(t).toEqual(base[i])
      expect([t.lng, t.lat, t.heightMeters]).toEqual([trees[i].lng, trees[i].lat, trees[i].heightMeters])
      const record = source.trees.at(i)
      if (t.drawing === 'snag') expect([record.state, record.stateFrom]).toEqual(['dead', 'rule'])
      else {
        expect(record.state).toBeNull()
        expect(record.crownWidth).toBeCloseTo(t.heightMeters * t.slenderness)
        expect(record.crownFrom).toBe(t.slenderness < trees[i].slenderness ? 'rule' : 'measured')
        expect(source.drawAs(record, i).species).toBe(t.drawing)
      }
    })
    expect(scan.trees).toEqual(original)
  })
  it('exports 100 paired plots, retaining missing observations and original footprint fractions', () => {
    const rows = plotCSV(tile)
      .split('\n')
      .map((r) => r.split(','))
    const col = rows[0].indexOf('ndvi_2021-11-25')
    expect(rows).toHaveLength(101)
    expect(rows.slice(1).filter((row) => row[col] === '')).toHaveLength(20)
    expect(rows[1].slice(0, 2)).toEqual(['-90', '-90'])
    const cover = pairedStructure(tile)!
    expect(cover.count).toBe(80)
    expect(cover.high).toBeCloseTo(0.385, 3)
    expect(cover.crowns).toBeCloseTo(0.166, 3)
    expect(cover.fitted).toBeCloseTo(0.312, 3)
    expect(cover.asymmetric).toBeCloseTo(0.312625, 5)
    expect(rows[0].slice(-4)).toEqual([
      'fitted_fraction_2018',
      'fitted_fraction_2021',
      'asymmetric_fraction_2018',
      'asymmetric_fraction_2021',
    ])
    const plots = structurePlots(scan)
    expect(plots.every((v) => v.crowns >= 0 && v.crowns <= 1)).toBe(true)
    expect(rows[100].slice(0, 2)).toEqual(['90', '90'])
  })
})

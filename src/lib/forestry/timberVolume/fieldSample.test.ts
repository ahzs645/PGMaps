import { describe, expect, it } from 'vitest'
import { compileTrees, fillHeights, mapCorrectedEstimate, plotMeanEstimate, t95, vriValueAt } from './fieldSample'
import { treeVolume } from './taper/treeVolume'
import type { VolumeEstimate } from './types'
import type { VriPieceResult } from './vriArea'

const options = {
  design: { kind: 'fixed' as const, areaHa: 0.02 },
  bec: 'SBS',
  minDbhCm: 17.5,
  topDibCm: 10,
  stumpM: 0.3,
}
const meta = { label: 'Plots', quantity: 'gross-merchantable' as const, definition: 'd', source: 's' }

describe('compiling measured trees', () => {
  it('expands fixed-area and prism trees to per-hectare volume', () => {
    const tree = { plot: 'p1', species: 'PLI', dbhCm: 30, heightM: 24, live: true }
    const v = treeVolume({ species: 'PL', bec: 'SBS', dbhCm: 30, heightM: 24 })!
    const fixed = compileTrees([tree], options)
    expect(fixed.plots[0].merchM3ha).toBeCloseTo(v.merchantableM3 * 50, 9)
    expect(fixed.plots[0].stemsHa).toBeCloseTo(50, 9)
    const prism = compileTrees([tree], { ...options, design: { kind: 'prism', baf: 5 } })
    const perHa = 5 / ((Math.PI * 30 ** 2) / 40_000)
    expect(prism.trees[0].perHa).toBeCloseTo(perHa, 9)
    expect(prism.plots[0].basalAreaM2ha).toBeCloseTo(5, 9)
  })

  it('counts a tree under the utilization in whole stem only, and flags trees without a height', () => {
    const { plots, trees } = compileTrees(
      [
        { plot: 'p', species: 'SX', dbhCm: 15, heightM: 14, live: true },
        { plot: 'p', species: 'SX', dbhCm: 35, heightM: null, live: true },
        { plot: 'p', species: 'SX', dbhCm: 35, heightM: 28, live: false },
      ],
      options,
    )
    expect(trees[0].merchM3ha).toBe(0)
    expect(trees[0].wholeStemM3ha).toBeGreaterThan(0)
    expect(trees[1].problem).toMatch(/height/)
    expect(trees[2].merchM3ha).toBe(0)
    expect(plots[0].missing).toBe(1)
  })
})

describe('area totals from field plots', () => {
  it('gives area × mean with a t-based interval', () => {
    const e = plotMeanEstimate([100, 200, 300], 10, meta)!
    expect(e.totalM3).toBe(2000)
    expect(e.uncertainty!.seM3).toBeCloseTo((10 * 100) / Math.sqrt(3), 9)
    expect(e.uncertainty!.ci95[1] - 2000).toBeCloseTo(4.303 * e.uncertainty!.seM3, 6)
    expect(plotMeanEstimate([100], 10, meta)).toBeNull()
    expect(t95(1)).toBe(12.706)
    expect(t95(60)).toBeCloseTo(2.0, 2)
  })

  it('corrects a map by the plots’ mean difference, only for the same quantity', () => {
    const map = {
      methodId: 'm',
      label: 'Map',
      quantity: 'gross-merchantable',
      definition: '',
      evidence: 'imported',
      totalM3: 1500,
      supportedHa: 10,
      areaHa: 10,
      missingHa: 0,
      excluded: [],
      partial: [],
      dates: [],
      source: 'map',
    } satisfies VolumeEstimate
    const plots = [
      { m3ha: 160, map: 150 },
      { m3ha: 190, map: 180 },
      { m3ha: 140, map: 150 },
      { m3ha: 999, map: null },
    ]
    const { estimate } = mapCorrectedEstimate(plots, map, meta)
    expect(estimate!.totalM3).toBeCloseTo(10 * (150 + 10 / 3), 9)
    expect(estimate!.uncertainty!.n).toBe(3)
    expect(mapCorrectedEstimate(plots, { ...map, quantity: 'net-inventory' }, meta).why).toMatch(/different quantity/)
    expect(mapCorrectedEstimate(plots, { ...map, missingHa: 2 }, meta).why).toMatch(/without a value/)
  })

  it('reads the VRI map at a plot as its estimate does', () => {
    const square = (x: number): GeoJSON.Polygon => ({
      type: 'Polygon',
      coordinates: [
        [
          [x, 54],
          [x + 1, 54],
          [x + 1, 55],
          [x, 55],
          [x, 54],
        ],
      ],
    })
    const piece = (x: number, density: number | null, status: string) =>
      ({ geometry: square(x), result: { density, status } }) as unknown as VriPieceResult
    const pieces = [
      piece(0, 200, 'Inventory net live volume'),
      piece(1, null, 'Non-treed inventory polygon'),
      piece(2, null, 'Live volume unavailable for utilization'),
    ]
    expect(vriValueAt(pieces, [0.5, 54.5])).toBe(200)
    expect(vriValueAt(pieces, [1.5, 54.5])).toBe(0)
    expect(vriValueAt(pieces, [2.5, 54.5])).toBeNull()
    expect(vriValueAt(pieces, [9, 9])).toBeNull()
  })
})

describe('heights from the file’s own measured trees', () => {
  it('fits a Curtis curve per species group and marks the heights it fills', () => {
    const measured = [10, 15, 20, 25, 30, 35].map((d, i) => ({
      plot: 'p',
      species: 'PLI',
      dbhCm: d,
      heightM: 1.3 + Math.exp(3.4 - 9 / d),
      live: true,
      lonLat: null,
      ...(i === 0 ? {} : {}),
    }))
    const { trees, filled, curves } = fillHeights([
      ...measured,
      { plot: 'p', species: 'PLI', dbhCm: 22, heightM: null, live: true },
    ])
    expect(filled).toBe(1)
    expect(curves[0]).toMatchObject({ group: 'PL', n: 6 })
    expect(curves[0].a).toBeCloseTo(3.4, 9)
    expect(trees[6].heightM).toBeCloseTo(1.3 + Math.exp(3.4 - 9 / 22), 9)
    expect(trees[6].heightEstimated).toBe(true)
    expect(fillHeights([{ plot: 'p', species: 'SX', dbhCm: 20, heightM: null, live: true }]).filled).toBe(0)
  })
})

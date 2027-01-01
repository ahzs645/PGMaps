import { AsyncResult } from 'effect/reactivity'
import { expect, it } from 'vitest'
import { settled, testRegistry } from '@/lib/state/testing'
import { readHybridAtom } from './hybrid'
import { standSummary, parseHybrid, colour, themes } from '../../inventory/hybrid'
const f = {
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-123, 53],
        [-122, 52],
        [-123, 52],
        [-123, 53],
      ],
    ],
  },
  properties: { id: 'S1' },
}
const cell = {
  ...f,
  properties: {
    id: 'H1',
    stand: 'S1',
    area_ha: 0.04,
    valid_ha: 0.04,
    outside: false,
    detected: 3,
    SPH_GT_10m: 300,
    SPH_MERCH: 250,
    TOT_STEM_GT_10m: 12,
    TOT_STEM_MERCH: 10,
    GROSS_MVOL_PRED_HA: 100,
    NET_MVOL_PRED_HA: 90,
    DWB_Factor: 0.9,
    NET_VOL_TREE: 0.36,
    QMD: 20,
    AV_DIAM: 19,
    Basal_Area_Ha: 9.42,
    Top_Height: 21,
    LoreyHt: 20,
    MAX_HT: 22,
    SPECIES_LABEL: 'PLI100',
    suppressed_ha: 20,
    unlinked_ha: 75,
    unlinked_suppressed_ha: 12,
    aba_sph: 340,
    logs: 4,
    cad: 120,
    paid: 1,
    trim: 0.01,
    residual: 0.01,
  },
}
const input = { format: 'pgmaps-hybrid-1', cells: [cell], stands: [f] }
it('opens local hexagons through the file service and uses inclusive class limits', async () => {
  const registry = testRegistry()
  try {
    registry.set(readHybridAtom, new Blob([JSON.stringify(input)]))
    const result = await settled(registry, readHybridAtom)
    expect(AsyncResult.isSuccess(result)).toBe(true)
    if (AsyncResult.isSuccess(result)) expect(result.value.bounds).toEqual([-123, 52, -122, 53])
    expect(colour(cell.properties, themes[1])).toBe(themes[1].palette[0])
    expect(colour({ ...cell.properties, NET_VOL_TREE: null }, themes[4])).toBe('#94a3b8')
  } finally {
    registry.dispose()
  }
})
it('rejects duplicate cells, unmatched stands, invalid coordinates and inconsistent totals', () => {
  expect(() => parseHybrid(JSON.stringify({ ...input, cells: [cell, cell] }))).toThrow()
  for (const p of [{ stand: 'missing' }, { TOT_STEM_MERCH: 15 }, { NET_MVOL_PRED_HA: 92 }, { valid_ha: 0 }])
    expect(() =>
      parseHybrid(JSON.stringify({ ...input, cells: [{ ...cell, properties: { ...cell.properties, ...p } }] })),
    ).toThrow()
  expect(() => parseHybrid(JSON.stringify(input).replace('-123', '-190'))).toThrow()
})
it('supports rounding at 100% merchantability but rejects meaningful excess', () => {
  const all = (epsilon: number) =>
    JSON.stringify({
      ...input,
      cells: [{ ...cell, properties: { ...cell.properties, SPH_GT_10m: 250 - epsilon, TOT_STEM_GT_10m: 10 } }],
    })
  expect(parseHybrid(all(1e-12)).cells).toHaveLength(1)
  expect(() => parseHybrid(all(0.001))).toThrow()
})

it('weights stand volume by valid hectares and keeps old packages readable', () => {
  const old = parseHybrid(JSON.stringify(input))
  expect(old.calibration).toBeUndefined()
  const other = {
    ...cell,
    properties: { ...cell.properties, id: 'H2', valid_ha: 0.02, TOT_STEM_MERCH: 5, TOT_STEM_GT_10m: 6, outside: true },
  }
  const calibration = { plots: 130, links: 1245, method: 'Forest' }
  const parsed = parseHybrid(JSON.stringify({ ...input, calibration, cells: [cell, other] }))
  expect(parsed.calibration).toEqual(calibration)
  const summary = standSummary(parsed.cells, 'S1')
  expect(summary.valid).toBeCloseTo(0.06)
  expect(summary.flagged).toBeCloseTo(0.02)
  expect(summary.total).toBe(18)
  expect(summary.net).toBeCloseTo(5.4)
  expect(summary.count).toBe(2)
})

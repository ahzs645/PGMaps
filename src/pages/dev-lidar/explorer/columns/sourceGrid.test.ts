import { describe, it, expect } from 'vitest'
import { resolveRamp } from '../attributes'
import { sourceCsv } from './sourceExport'
import { hydrateSourceVoxels, type SourceVoxelSummary } from './sourceGrid'
import { sourceCell, sourceGeometry, sourceRanges, sourceColumn, sourceColumnAtOffset } from './sourceScene'
import { countLegend, sourceScale, sourceDefaults } from './sourceScale'

const summary: SourceVoxelSummary = {
  metric: 'point_count',
  voxel_size_m: [0.5, 0.5, 0.5],
  grid: { width: 3, height: 2, transform: [400000, 0.5, 0, 5700000, 0, -0.5] },
  band_count: 4,
  height_reference: 'metres above DTM',
  domain_cells: { valid: 5, excluded: 1, invalid_dtm: 0 },
  point_accounting: { read: 138, nonfinite: 2, excluded_domain: 3, invalid_dtm: 1, negative_height: 2, included: 130 },
  occupied_voxels: 5,
  nodata: 4294967295,
  validity_mask: { '0': 'excluded', '1': 'valid', '2': 'invalid DTM' },
  noise_mask_applied_to_counts: false,
}
const entries = [0, 1, 5, 2, 6, 10, 7, 17, 18, 100]
const data = hydrateSourceVoxels(summary, entries)
const scale = resolveRamp([1, 10], 'Forest')
describe('published occupied voxels', () => {
  it('retains sorted sparse addresses, correct north-to-south centres and half-open band limits', () => {
    expect(Array.from(data.ids)).toEqual([0, 5, 6, 7, 18])
    expect(data.occupiedColumns).toBe(3)
    expect(sourceCell(data, 0)).toMatchObject({
      x: 0,
      y: 0,
      level: 0,
      east: 400000.25,
      north: 5699999.75,
      bottom: 0,
      top: 0.5,
    })
    expect(sourceCell(data, 1)).toMatchObject({ x: 2, y: 1, east: 400001.25, north: 5699999.25 })
    expect(sourceCell(data, 4)).toMatchObject({ x: 0, y: 0, level: 3, bottom: 1.5, top: 2 })
    const ranges = sourceRanges(data)
    expect(ranges.full).toEqual([1, 100])
    expect(ranges.height).toEqual([0, 1.5])
    expect(ranges.bounds).toEqual([0, 0, 0, 1.5, 1, 2])
    expect(ranges.percentile[1]).toBeCloseTo(83.4)
    expect(ranges.central[0]).toBeCloseTo(1.2)
    expect(ranges.central[1]).toBeCloseTo(83.4)
  })
  it('enforces distinct grid addresses, positive counts, nodata exclusion, bounds and unsigned precision', () => {
    expect(() =>
      hydrateSourceVoxels({ ...summary, domain_cells: { valid: 2, excluded: 4, invalid_dtm: 0 } }, entries),
    ).toThrow(/valid source domain/)
    for (const [i, x] of [
      [0, -1],
      [2, 0],
      [4, 4],
      [8, 24],
      [8, 1.7],
      [9, NaN],
      [9, 0],
      [9, -2],
      [9, 4294967295],
      [9, 4294967296],
    ]) {
      const invalid = entries.slice()
      invalid[i] = x
      expect(() => hydrateSourceVoxels(summary, invalid)).toThrow(/address/)
    }
  })
  it('refuses rotated or non-cubic grids and incomplete or mis-accounted source products', () => {
    expect(() =>
      hydrateSourceVoxels({ ...summary, grid: { ...summary.grid, transform: [0, 0.5, 0.1, 0, 0, -0.5] } }, entries),
    ).toThrow(/grid/)
    expect(() => hydrateSourceVoxels({ ...summary, voxel_size_m: [0.5, 0.5, 1] }, entries)).toThrow(/grid/)
    expect(() =>
      hydrateSourceVoxels({ ...summary, point_accounting: { ...summary.point_accounting, read: 137 } }, entries),
    ).toThrow(/totals/)
    expect(() =>
      hydrateSourceVoxels({ ...summary, domain_cells: { ...summary.domain_cells, valid: 4 } }, entries),
    ).toThrow(/totals/)
    expect(() => hydrateSourceVoxels(summary, entries.slice(0, -2))).toThrow(/totals/)
    expect(() => hydrateSourceVoxels(summary, [...entries.slice(0, -1), 99])).toThrow(/included/)
  })
  it('keeps counts beyond the colour limits, omits gaps and identifies display indices in a selected XY column', () => {
    const g = sourceGeometry(data, { counts: null, starts: null }, scale)
    expect(g.points).toBe(130)
    expect(g.peak).toBe(4)
    expect(g.positions).toEqual(
      new Float32Array([0.25, 0.75, 0.25, 1.25, 0.25, 0.25, 0.25, 0.75, 0.75, 0.75, 0.75, 0.75, 0.25, 0.75, 1.75]),
    )
    expect(g.colors.slice(6, 9)).toEqual(g.colors.slice(12, 15))
    const p = sourceColumn(data, g.indices, g.peak)
    expect(p).toMatchObject({ total: 111, peak: 100, active: 2 })
    expect(p.bands.map((b) => [b.level, b.count, b.display])).toEqual([
      [0, 1, 0],
      [1, 10, 2],
      [3, 100, 4],
    ])
  })
  it('applies count and start bounds inclusively, including an isolated band or no matches', () => {
    const g = sourceGeometry(data, { counts: [10, 17], starts: [0.5, 0.5] }, scale)
    expect(g.indices).toEqual(new Uint32Array([2, 3]))
    expect(g.points).toBe(27)
    expect(sourceColumn(data, g.indices, 1)).toMatchObject({
      total: 17,
      bands: [{ level: 1, count: 17, display: 1 }],
      active: 0,
    })
    const empty = sourceGeometry(data, { counts: null, starts: [1, 1] }, scale)
    expect(empty.indices).toHaveLength(0)
    expect(empty.peak).toBe(-1)
    expect(empty.points).toBe(0)
  })
  it('exports original counts, projected centres, source credit and indexes for visible records only', async () => {
    const csv = await sourceCsv({ id: 'nazko', crs: 3005, source: 'example' }, data, new Uint32Array([1, 4]))
    const lines = (await csv.text()).trim().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain('upper_m_above_dtm,point_count')
    expect(lines[1]).toBe('3794,3005,5,2,1,0,400001.25,5699999.25,0.5,0,0.5,2,example')
    expect(lines[2]).toBe('3794,3005,18,0,0,3,400000.25,5699999.75,0.5,1.5,2,100,example')
  })
  it('finds all occupied source bands at an XY address without wrapping an out-of-domain index', () => {
    const p = sourceColumnAtOffset(data, 0)
    expect(p).toMatchObject({ total: 111, peak: 100, active: -1 })
    expect(p.bands.map((b) => b.display)).toEqual([0, 2, 4])
    expect(sourceColumnAtOffset(data, 5).bands).toEqual([{ level: 0, count: 2, display: 1 }])
    for (const offset of [-1, 2, 6, 0.5, NaN]) expect(sourceColumnAtOffset(data, offset).bands).toEqual([])
  })
  it('uses the observed survey defaults and annotates the PNG ramp in actual points', () => {
    expect(sourceDefaults('3792')).toEqual({ mode: 'linear', limits: 'percentile' })
    expect(sourceDefaults('3793')).toEqual({ mode: 'log10', limits: 'central' })
    expect(sourceDefaults('3794')).toEqual({ mode: 'log10', limits: 'central' })
    expect(countLegend(sourceScale([2, 537], 'Forest', false, 'log10', 'central'))).toBe(
      '2–537 points per voxel · Log₁₀ 0.3–2.7 · 5th–95th',
    )
    expect(countLegend(sourceScale([1, 359], 'Forest', false, 'log10', 'central'))).toBe(
      '1–359 points per voxel · Log₁₀ 0.0–2.6 · 5th–95th',
    )
  })
  it('maps powers of ten to equal colour steps and keeps raw filters, indices, counts and CSV unchanged', async () => {
    const log = sourceScale([1, 100], 'Forest', false, 'log10', 'full')
    const linear = sourceScale([1, 100], 'Forest', false, 'linear', 'full')
    expect(log.stop(0.5)).toBe(log.colorForValue(10))
    expect(log.stop(0.5)).toBe(linear.colorForValue(50.5))
    expect(log.stop(0)).toBe(sourceScale([1, 100], 'Forest', true, 'log10', 'custom').stop(1))
    expect(log.colorForValue(0)).toBe(log.missingColor)
    expect(log.colorForValue(-1)).toBe(log.missingColor)
    const a = sourceGeometry(data, { counts: [10, 17], starts: null }, log)
    const b = sourceGeometry(data, { counts: [10, 17], starts: null }, linear)
    expect(a.indices).toEqual(new Uint32Array([2, 3]))
    expect(a.points).toBe(27)
    expect(a.positions).toEqual(b.positions)
    expect(a.colors).not.toEqual(b.colors)
    const csv = await sourceCsv({ id: '3793', crs: 26911, source: 'source' }, data, a.indices)
    expect(
      (await csv.text())
        .trim()
        .split('\r\n')
        .slice(1)
        .map((line) => line.split(',')[11]),
    ).toEqual(['10', '17'])
  })
})

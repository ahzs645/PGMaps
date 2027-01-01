import { describe, expect, it } from 'vitest'
import {
  displayTileValue,
  formatTileValue,
  pairTiles,
  TILE_METRICS,
  tileSide,
  tileValue,
  type PlotTile,
} from './tileMetrics'

import type { Cloud } from './cloud'
import { readView, viewHash } from './viewState'
import { comparisonProduct, searchViews, viewChoices } from './viewChoices'

// Synthetic plot with independent model results and shared vegetation metrics.
function tiles(side: 4 | 5 = 5) {
  function model(offset: number): PlotTile[] {
    return Array.from({ length: side * side }, (_, i) => {
      const col = i % side,
        row = Math.floor(i / side)
      return {
        tile_id: i + 1,
        tile_xmin: 1_000_000.125 + col * 20,
        tile_ymin: 925_000.875 + row * 20,
        edge_tile: col === 0 || col === side - 1 || row === 0 || row === side - 1,
        zq90: 9.75,
        height_mean: 6,
        height_max: 12,
        zsd: 1,
        zskew: -0.42,
        zkurt: 1.5,
        veg_density: 0.125,
        vox_filled: 2_000,
        vox_total: 16_000,
        metric_height_upper_m: 16,
        vci: 0.8,
        box_dim_fixed: 1.9,
        rumple: 2.5,
        gap_fraction: 0.1234,
        chm_sd: 5,
        chm_cv: 1.25,
        n_seg_total: i + 6,
        n_trees: i + 4 + offset,
        tree_height_mean: 10 - offset,
        tree_height_max: 12,
        tree_height_gini: 0,
        tree_crownarea_mean: 1.5,
        tree_crownarea_max: 2.25,
        tree_crownarea_gini: 0.25,
        tree_volume_mean: 1.125,
        tree_volume_max: 1.875,
        tree_volume_gini: 0.25,
      }
    })
  }
  return { fm: model(1), sat: model(0) }
}

describe('Finding and reopening views', () => {
  function survey(): Cloud {
    return {
      id: '3792',
      label: 'Example plot',
      origin: [1_000_000.125, 925_000.875],
      crs: 26911,
      size: 80,
      sourceCount: 2,
      source: 'example',
      ids: new Uint32Array([9, 11]),
      positions: new Float32Array([1, 1, 4, 1, 2, 7]),
      heightRange: [4, 7],
      models: [
        { id: 'fm', label: 'ForestMamba', instance: new Int32Array([2, 2]), score: new Float32Array([0.8, 0.8]) },
        { id: 'sat', label: 'SegmentAnyTree', instance: new Int32Array([-1, 0]) },
      ],
      tiles: pairTiles(tiles(4)),
      gpsTime: new Float64Array([1, 2]),
    }
  }
  it('lists all structural measurements and only the available point fields and comparisons', () => {
    const plot = survey()
    const entries = viewChoices(plot, ['3792', '3793'])
    expect(entries.flatMap((v) => (v.metric ? [v.metric] : []))).toEqual(TILE_METRICS.map((m) => m.key))
    expect(searchViews(entries, 'canopy  gaps').map((v) => v.metric)).toEqual(['gap_fraction'])
    expect(searchViews(entries, 'gps TIME').map((v) => v.attribute)).toEqual(['gps'])
    expect(searchViews(entries, 'SegmentAnyTree').map((v) => v.attribute)).toEqual(['instance'])
    expect(searchViews(entries, 'ForestMamba score').map((v) => v.attribute)).toEqual(['score'])
    expect(entries.filter((v) => v.attribute === 'agreement')).toHaveLength(1)
    expect(entries.some((v) => v.attribute === 'rgb' || v.field === 'elevation' || v.sheet === 'ground')).toBe(false)
    expect(entries.flatMap((v) => (v.product ? [v.product] : []))).toEqual(['surveys', 'tiles'])
    expect(viewChoices(plot, ['3792']).some((v) => v.product)).toBe(false)
    expect(comparisonProduct('#plot=3792&panel=dates&product=profiles')).toBe('profiles')
    expect(comparisonProduct('#product=toString')).toBe('surveys')
  })
  it('keeps local unclassified data distinct from models and published products', () => {
    const plot = survey()
    plot.id = 'local'
    plot.local = { normalized: false, originZ: 250, segments: false, withheld: 0, format: 6 }
    plot.models = [{ id: 'source', label: 'Source', instance: new Int32Array([-1, -1]) }]
    plot.tiles = undefined
    plot.crs = 0
    plot.elevation = new Float64Array([254, 257])
    const entries = viewChoices(plot, ['3792', '3793'])
    expect(
      entries.filter((v) =>
        ['rasters', 'methods', 'dates', 'tiles', 'counts', 'catalog', 'boundaries'].includes(v.view),
      ),
    ).toEqual([])
    expect(entries.filter((v) => v.group === 'Prediction layers' || v.field === 'terrain')).toEqual([])
    expect(searchViews(entries, 'above minimum').map((v) => v.attribute)).toEqual(['height'])
    expect(searchViews(entries, 'QSM').map((v) => v.view)).toEqual(['structure'])
    expect(entries.some((v) => v.field === 'elevation')).toBe(true)
  })
  it('round trips percentages in displayed units and applies model-specific bounds', () => {
    const plot = survey()
    for (const [i, pair] of plot.tiles!.entries()) pair.fm.gap_fraction = pair.sat.gap_fraction = i / 20
    const { state, camera } = readView(plot, '#view=tiles&metric=gap_fraction&tileRange=10,65')
    expect(state.tileRange).toEqual([10, 65])
    expect(readView(plot, viewHash(plot, state, camera, null)).state.tileRange).toEqual([10, 65])
    expect(readView(plot, '#metric=n_trees&compare=sat&tileRange=4,19').state.tileRange).toEqual([4, 19])
    expect(readView(plot, '#metric=n_trees&compare=fm&tileRange=4,19').state.tileRange).toBeNull()
    for (const bad of ['0,101', '1,', 'foo', '1,0', '1,2,3', '1,Infinity'])
      expect(readView(plot, '#metric=gap_fraction&tileRange=' + bad).state.tileRange).toBeNull()
  })
})

describe('Structural tile metrics', () => {
  it('defines all 27 fields once in five groups with eleven segmentation-specific measures', () => {
    const { tile_id, tile_xmin, tile_ymin, edge_tile, ...metrics } = tiles().fm[0]
    expect([tile_id, tile_xmin, tile_ymin, edge_tile]).toEqual([1, 1_000_000.125, 925_000.875, true])
    expect(TILE_METRICS.map((m) => m.key).sort()).toEqual(Object.keys(metrics).sort())
    const groups = [...new Set(TILE_METRICS.map((m) => m.group))]
    expect(groups.map((g) => TILE_METRICS.filter((m) => m.group === g).length)).toEqual([6, 4, 2, 4, 11])
    for (const m of TILE_METRICS) {
      expect(m.modelDependent).toBe(m.key.startsWith('tree_') || m.key.startsWith('n_'))
      expect(m.label.trim()).toBeTruthy()
      expect(m.description.trim()).toBeTruthy()
    }
  })

  it('pairs by ID in geographic grid order regardless of input ordering, without mutating either grid', () => {
    const rows = tiles()
    rows.fm.reverse()
    rows.sat.push(rows.sat.shift()!)
    const before = structuredClone(rows)
    const pairs = pairTiles(rows)
    expect(rows).toEqual(before)
    expect(pairs).toHaveLength(25)
    expect(tileSide(pairs)).toBe(5)
    expect(pairs.filter((p) => p.fm.edge_tile)).toHaveLength(16)
    for (const [i, pair] of pairs.entries()) {
      expect(pair.fm.tile_id).toBe(i + 1)
      expect(pair.sat.tile_id).toBe(i + 1)
      expect(tileValue(pair, 'n_trees', 'fm')).toBe(i + 5)
      expect(tileValue(pair, 'n_trees', 'sat')).toBe(i + 4)
      expect(tileValue(pair, 'n_trees', 'delta')).toBe(1)
      expect(tileValue(pair, 'tree_height_mean', 'delta')).toBe(-1)
      expect(tileValue(pair, 'zq90', 'delta')).toBe(0)
    }
  })

  it('pairs 4 × 4 surveys by geographic position, including all 12 boundary tiles', () => {
    const rows = tiles(4)
    rows.fm.reverse()
    for (const row of rows.sat) Object.assign(row, { n_tiles_plot: 16 })
    const pairs = pairTiles(rows, 4)
    expect(pairTiles(rows)).toEqual(pairs)
    expect(tileSide(pairs)).toBe(4)
    expect(pairs.filter(({ fm }) => !fm.edge_tile).map(({ sat }) => sat.tile_id)).toEqual([6, 7, 10, 11])
    expect(pairs[15].fm.tile_xmin - pairs[0].fm.tile_xmin).toBe(60)
    expect(pairs[15].sat.tile_ymin - pairs[0].sat.tile_ymin).toBe(60)
  })

  it('rejects mismatched survey dimensions, incomplete tables and missing source edge flags', () => {
    const a = tiles(4)
    const b = tiles()
    expect(() => pairTiles(a, 5)).toThrow(/5 × 5/)
    expect(() => pairTiles(b, 4)).toThrow(/4 × 4/)
    expect(() => pairTiles({ fm: a.fm, sat: b.sat })).toThrow(/grid/)
    expect(() => pairTiles({ fm: b.fm.slice(0, 16), sat: b.sat.slice(0, 16) })).toThrow(/geometry/)
    expect(() => tileSide(a.fm.slice(1))).toThrow(/grid/)
    Object.assign(a.fm[1], { n_tiles_plot: 25 })
    expect(() => pairTiles(a)).toThrow(/tile count/)
    Object.assign(a.fm[1], { n_tiles_plot: 16, edge_tile: undefined })
    expect(() => pairTiles(a)).toThrow(/geometry/)
  })

  it('keeps missing measurements distinct from valid zeroes on either side of a difference', () => {
    const rows = tiles()
    rows.fm[0].tree_height_gini = null
    rows.sat[1].tree_height_gini = null
    const [a, b] = pairTiles(rows)
    expect(tileValue(a, 'tree_height_gini', 'sat')).toBe(0)
    expect(tileValue(a, 'tree_height_gini', 'fm')).toBeNull()
    expect(tileValue(a, 'tree_height_gini', 'delta')).toBeNull()
    expect(tileValue(b, 'tree_height_gini', 'delta')).toBeNull()
    expect(formatTileValue('tree_height_gini', null)).toBe('No data')
    expect(formatTileValue('tree_height_gini', 0)).toBe('0.000')
  })

  it('keeps ratios in source units and uses percentage points only when formatting a difference', () => {
    const pair = pairTiles(tiles())[0]
    const ratio = tileValue(pair, 'gap_fraction', 'fm')
    expect(ratio).toBe(0.1234)
    expect(displayTileValue('gap_fraction', ratio)).toBeCloseTo(12.34)
    expect(displayTileValue('veg_density', null)).toBeNull()
    expect(formatTileValue('gap_fraction', ratio)).toBe('12.34%')
    expect(formatTileValue('veg_density', -0.0123, 'delta')).toBe('-1.23 pp')
    expect(formatTileValue('zq90', 9.75)).toBe('9.75 m')
    expect(formatTileValue('vox_total', 16000)).toBe('16,000')
    expect(formatTileValue('tree_crownarea_max', 2.25)).toBe('2.25 m²')
    expect(formatTileValue('tree_volume_mean', 1.125)).toBe('1.125 m³')
    expect(formatTileValue('chm_cv', 1.25)).toBe('1.250')
    expect(formatTileValue('zskew', -0.00001)).toBe('0.000')
    expect(formatTileValue('height_mean', Number.NaN)).toBe('No data')
  })

  it('rejects incomplete or displaced grids, even if both have 25 distinct IDs', () => {
    const rows = tiles()
    expect(() => pairTiles({ ...rows, fm: rows.fm.slice(1) })).toThrow(/grid/)
    const shifted = rows.sat.map((t) => ({ ...t, tile_xmin: t.tile_xmin + 20 }))
    expect(() => pairTiles({ ...rows, sat: shifted })).toThrow(/grids disagree/)
    rows.sat[0].tile_ymin += 1e-8
    expect(pairTiles(rows)).toHaveLength(25)
    rows.sat[0].zq90 = 8
    expect(() => pairTiles(rows)).toThrow(/Shared zq90/)
  })

  it.each([
    { tile_id: 1 },
    { tile_id: 26 },
    { tile_id: 1.5 },
    { tile_xmin: NaN },
    { tile_ymin: Infinity },
    { tile_ymin: 925_020 },
    { edge_tile: true },
    { n_trees: 20 },
    { n_trees: 0.5 },
    { n_seg_total: -1 },
    { vox_filled: 16_001 },
    { veg_density: 1.1 },
    { tree_volume_gini: -0.5 },
    { tree_volume_mean: 2.5 },
    { zskew: NaN },
    { zsd: Infinity },
    { chm_cv: undefined },
  ])('rejects a malformed interior tile with %o', (mutation) => {
    const rows = tiles()
    Object.assign(rows.fm[12], mutation)
    expect(() => pairTiles(rows)).toThrow()
  })
})

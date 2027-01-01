import { describe, expect, it } from 'vitest'
import type { Cloud } from '../cloud'
import { TILE_METRICS, pairTiles, type PlotTile } from '../tileMetrics'
import { indexAt, pointLayer, pointRenderer, tileNumber, tileProduct } from './overlays'
import { cellCentre, plotFrame, pointProducts } from './products'
import { nativeCode, rasterCode, readRasterSettings, restoreLayers } from './rasterSettings'
import { rasterStack, sheetCsv, stackRenderer, toSheet } from './stack'

function survey(side: 4 | 5 = 4): Cloud {
  const rows = Array.from({ length: side * side }, (_, i) => {
    const x = i % side,
      y = Math.floor(i / side)
    return {
      ...Object.fromEntries(TILE_METRICS.map((m) => [m.key, null])),
      tile_id: i + 1,
      tile_xmin: 999.625 + x * 20,
      tile_ymin: 2000.125 + y * 20,
      edge_tile: x === 0 || x === side - 1 || y === 0 || y === side - 1,
      n_trees: i,
      gap_fraction: 0.5,
    } as PlotTile
  })
  const cloud: Cloud = {
    id: side === 4 ? '3792' : 'nazko',
    source: 'fixture',
    sourceCount: 200,
    tiles: pairTiles({ fm: rows, sat: rows.map((r) => ({ ...r, n_trees: 5 })) }),
    label: 'Test',
    crs: side === 4 ? 26911 : 3005,
    origin: [1000, 2000],
    size: side * 20,
    positions: new Float32Array([0.1, 0.3, -0.2, 17, 41, 5.5]),
    heightRange: [-0.2, 5.5],
    xy: new Float64Array([0.1, 0.3, 17.125, 41.25]),
    ids: new Uint32Array([3, 456]),
    models: [{ id: 'fm', label: 'ForestMamba', instance: new Int32Array([-1, 2]) }],
    rgb: new Uint8Array([220, 50, 40, 30, 160, 70]),
  }
  return cloud
}
const settings = { mode: 'relief' as const, gap: 12, gain: 1, markMissing: false }

describe('Point and structural overlays', () => {
  it.each([4, 5] as const)('restores signed metrics and masks for a grid of side %i', (side) => {
    const cloud = survey(side)
    const { dsm } = pointProducts(cloud)
    const initial = [toSheet(dsm), { ...toSheet(tileProduct(cloud)), visible: false }]
    const hash = '#plot=' + cloud.id + '&panel=rasters'
    const code = '&rsActive=tiles&rsMetric=n_trees%2Cdelta&rsStyle=tiles%2CSpectral%2C0%2C1%2C-3%2C3'
    const state = restoreLayers(cloud, initial, [], readRasterSettings(cloud, hash + code), (key, mode) =>
      tileProduct(cloud, key, mode),
    )
    expect(state.sheets[1]).toMatchObject({
      ramp: 'Spectral',
      range: [-3, 3],
      mask: true,
      tile: { mode: 'delta', key: 'n_trees' },
    })
    expect(nativeCode(cloud, initial, state)).toBe(code)
    expect(rasterCode(cloud, hash + code)).toBe(code)
    expect(rasterCode(cloud, hash + '&rsMetric=gap_fraction,delta')).toBe('')
    expect(rasterCode(cloud, hash + '&rsMetric=unknown,fm')).toBe('')
    expect(rasterCode(cloud, hash + code + '000')).toBe('')
  })

  it('retains independent overlay buffers and never rewrites a previous selection', () => {
    const cloud = survey()
    const frame = plotFrame(cloud)
    const draw = pointRenderer(cloud, frame)
    const first = draw(10, 15, 'height').geometry
    const raised = draw(15, 15, 'height').geometry
    expect(raised.positions).not.toBe(first.positions)
    expect(raised.colors).toBe(first.colors)
    expect(raised.pickIndices).toBe(first.pickIndices)
    const masked = draw(15, 7, 'height').geometry
    expect(masked.positions).toBe(raised.positions)
    expect(masked.colors).toBe(raised.colors)
    expect([...masked.pickIndices]).toEqual([7, 8])
    expect([...first.pickIndices]).toEqual([15, 16])
    const rgb = draw(15, 7, 'rgb').geometry
    expect(rgb.positions).toBe(masked.positions)
    expect(rgb.pickIndices).toBe(masked.pickIndices)
    expect(rgb.colors).toEqual(cloud.rgb)
    expect(rgb).toEqual(pointLayer(cloud, frame, 15, 7, 'rgb').geometry)
  })

  it('keeps loaded column buffers intact while the structural metric changes', () => {
    const cloud = survey()
    const { frame, dsm } = pointProducts(cloud)
    const draw = stackRenderer(frame)
    const source = toSheet(dsm)
    const fm = draw([source, toSheet(tileProduct(cloud))], settings)
    const delta = draw([source, toSheet(tileProduct(cloud, 'n_trees', 'delta'))], settings)
    expect(delta.geometry.positions).toBe(fm.geometry.positions)
    expect(delta.geometry.colors).toBe(fm.geometry.colors)
    expect(delta.geometry.columnHeights).toBe(fm.geometry.columnHeights)
    expect(delta.geometry.triangles!.colors).not.toEqual(fm.geometry.triangles!.colors)
    const noData = draw([source, toSheet(tileProduct(cloud, 'tree_volume_mean'))], settings)
    expect(noData.geometry.positions).toBe(fm.geometry.positions)
    expect(noData.count).toBe(2)
    expect(noData.pick(2)).toBeNull()
    expect(fm.pick(2)).toEqual({ layer: 1, cell: 0 })
  })

  it('uses full precision XY, preserves height differences and offsets point pick indices', () => {
    const cloud = survey()
    cloud.origin = [1000.25, 2000.5]
    const frame = plotFrame(cloud)
    const before = cloud.positions.slice()
    const { geometry, top } = pointLayer(cloud, frame, 21, 698, 'rgb')
    expect(geometry.positions[0]).toBeCloseTo(0.35, 5)
    expect(geometry.positions[1]).toBeCloseTo(0.8, 5)
    expect(geometry.positions[2]).toBeCloseTo(21, 5)
    expect(geometry.positions[3]).toBe(17.375)
    expect(geometry.positions[4]).toBe(41.75)
    expect(geometry.positions[5]).toBeCloseTo(26.7, 5)
    expect(top).toBeCloseTo(26.7)
    expect(Array.from(geometry.pickIndices)).toEqual([698, 699])
    expect(geometry.colors).toEqual(cloud.rgb)
    expect(pointLayer(cloud, frame, 0, 0, 'height').geometry.colors).not.toEqual(cloud.rgb)
    expect(cloud.positions).toEqual(before)
  })

  it.each([0, 0.25])(
    'keeps the drawn point and its exact pick in the same north-up half-metre cell after a %s m offset',
    (offset) => {
      const cloud = survey()
      cloud.origin = [1000 + offset, 2000 + offset]
      // Float32 alone would place the first return on both edges, one row south and one column east.
      cloud.xy = Float64Array.of(64.5 - offset - 1e-6, 64.5 - offset + 1e-6, 64.5 - offset, 64.5 - offset)
      const frame = plotFrame(cloud)
      const grid = { ...frame, width: 159, height: 159, resolution: 0.5 }
      const sheet = { ...pointProducts(cloud).dsm, grid }
      const { positions } = pointLayer(cloud, frame, 0, 0, 'height').geometry
      const cells = [0, 1].map((i) => {
        const native = indexAt(
          frame,
          [cloud.origin[0] + cloud.xy![2 * i], cloud.origin[1] + cloud.xy![2 * i + 1]],
          sheet,
        )
        const drawn = indexAt(
          frame,
          [frame.west + positions[3 * i], frame.north - frame.height + positions[3 * i + 1]],
          sheet,
        )
        expect(drawn).toBe(native)
        return drawn
      })
      expect(cells[1] - cells[0]).toBe(grid.width + 1)
    },
  )
  it.each([4, 5] as const)(
    'renders source grids of side %i on their own edges and separates point, mesh and raster picks',
    (side) => {
      const cloud = survey(side)
      const { frame, dsm } = pointProducts(cloud)
      const layer = toSheet(tileProduct(cloud, 'n_trees', 'delta'))
      const stack = rasterStack(frame, [layer, toSheet(dsm)], settings)
      const { triangles, positions } = stack.geometry
      expect(positions.length).toBe(6)
      expect(triangles!.positions.length).toBe(side * side * 18)
      expect(triangles!.positions[0]).toBe(-0.375)
      expect(triangles!.positions[1]).toBe(side * 20 + 0.125)
      expect(stack.geometry.bounds[0]).toBe(-0.375)
      expect(stack.geometry.bounds[4]).toBe(side * 20 + 0.125)
      expect(stack.count).toBe(side * side + 2)
      expect(stack.pick(stack.count)).toBeNull()
      const csv = sheetCsv(layer, frame, cloud.id).trim().split('\r\n')
      expect(csv.length).toBe(side * side + 1)
      layer.values.forEach((v, i) => {
        const id = tileNumber(i, side)
        expect(v).toBe(id - 1 - 5)
        expect(csv[i + 1].endsWith(',' + id + ',n_trees')).toBe(true)
        expect(triangles!.pickIndices[2 * i]).toBe(i + 2)
        expect(stack.pick(triangles!.pickIndices[2 * i + 1])).toEqual({ layer: 0, cell: i })
        expect(indexAt(frame, cellCentre(frame, i, layer.grid), layer)).toBe(i)
      })
      expect(indexAt(frame, [999.625, 2000.125], layer)).toBe((side - 1) * side)
      expect(indexAt(frame, [1019.625, 2020.125], layer)).toBe((side - 2) * side + 1)
      expect(indexAt(frame, [999.6, 2000.125], layer)).toBe(-1)
      expect(indexAt(frame, [1000, 2000 + side * 20])).toBe(0)
    },
  )
  it('applies source percentages, shared model semantics, missing values and masking', () => {
    const cloud = survey()
    const frame = plotFrame(cloud)
    const layer = toSheet(tileProduct(cloud, 'gap_fraction', 'delta'))
    expect(layer.values.every((v) => v === 50)).toBe(true)
    expect(layer.tile?.unit).toBe('%')
    expect(layer.model).toBe('Shared')
    const missing = toSheet(tileProduct(cloud, 'tree_volume_mean'))
    expect(missing.valid).toBe(0)
    expect(rasterStack(frame, [missing], settings).count).toBe(0)
    expect(rasterStack(frame, [missing], { ...settings, markMissing: true }).count).toBe(16)
    layer.range = [0, 40]
    layer.mask = true
    expect(rasterStack(frame, [layer], settings).count).toBe(0)
    expect(sheetCsv(layer, frame, cloud.id)).toContain(',50,%,,Masked,')
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fileLayer } from '../../imports/files'
import { readCore } from '../../inventory/pointCodec'
import { inventoryCloud, type Cloud } from '../cloud'
import {
  alignedProduct,
  cellCentre,
  gridBounds,
  pointProducts,
  surveyProducts,
  terrainProduct,
  type Frame,
  type SurveyRasters,
} from './products'
import { moveSheet, NO_DATA_RGB, rasterStack, sheetCsv, stackRenderer, toSheet, type StackSettings } from './stack'

function plot(): Cloud {
  return {
    id: 'test',
    label: 'Test',
    source: 'synthetic',
    size: 2,
    crs: 3157,
    origin: [100, 200],
    ids: new Uint32Array([0, 1, 2, 3, 4]),
    sourceCount: 5,
    heightRange: [-0.5, 42],
    positions: new Float32Array([0.25, 1.4, -0.5, 0.4, 1.5, 9.5, 1, 1, 11, 0.75, 0.5, 0, 2, 1.5, 42]),
    elevation: new Float64Array([199.5, 209.5, 211.1, 201, 242]),
    models: [
      { id: 'sat', label: 'SAT', instance: new Int32Array(5), semantic: new Uint8Array([1, 0, 1, 0, 1]) },
      { id: 'forainet', label: 'ForAINet', instance: new Int32Array(5), semantic: new Uint8Array([0, 4, 255, 2, 2]) },
    ],
  }
}

const settings: StackSettings = { mode: 'relief', markMissing: false, gain: 1, gap: 12 }

describe('Source rasters at native resolution', () => {
  const frame = { west: 340001, north: 4700000, width: 80, height: 80, crs: 'EPSG:26911' as const }
  function source(): SurveyRasters {
    const shared = { ...frame, schema: 'revelstoke-raster-v1' as const, dataset: 3792 as const, noData: -9999 }
    const surface = { ...shared, width: 159, height: 159, resolution: 0.5 }
    const cells = Array.from({ length: 159 * 159 }, (_, i) => (i === 1 ? null : i === 2 ? -9999 : (i % 60) / 2))
    return {
      dtm: { ...shared, resolution: 1, values: new Array(80 * 80).fill(-0.1) },
      chm: { ...surface, values: cells },
      dsm: { ...surface, values: cells.slice() },
    }
  }
  it('validates survey identity, registration and native dimensions independently for each layer', () => {
    const supplied = source()
    expect(surveyProducts(undefined, '3792', frame)).toEqual({ layers: {}, warning: undefined })
    expect(surveyProducts(supplied, '3793', frame).layers).toEqual({})
    supplied.dtm!.north = frame.north + 0.5
    supplied.dsm!.resolution = 1
    const result = surveyProducts(supplied, '3792', frame)
    expect(result.warning).toMatch(/DTM, DSM/)
    expect(Object.keys(result.layers)).toEqual(['chm'])
    expect(result.layers.chm).toMatchObject({
      valid: 159 * 159 - 2,
      grid: { width: 159, height: 159, resolution: 0.5 },
    })
    expect(Array.from(result.layers.chm!.values.slice(0, 4))).toEqual([0, NaN, NaN, 1.5])
  })
  it('keeps the Nazko half-metre west offset in exports and picks, including the east edge', () => {
    const frame = { west: 1050000, north: 835000, width: 101, height: 101, crs: 'EPSG:3005' as const }
    const shared = { ...frame, schema: 'nazko-raster-v1' as const, dataset: 3794 as const, noData: -999999 }
    const rasters: SurveyRasters = {
      dtm: { ...shared, resolution: 1, values: new Array(101 * 101).fill(0) },
      chm: {
        ...shared,
        west: frame.west + 0.5,
        resolution: 0.5,
        width: 201,
        height: 201,
        values: new Array(201 * 201).fill(12.5),
      },
    }
    const { layers, warning } = surveyProducts(rasters, 'nazko', frame)
    expect(warning).toBeUndefined()
    expect(layers.chm?.source).toBe('3Dtrees 3794 · CHM')
    const dtm = toSheet(layers.dtm!),
      chm = toSheet(layers.chm!)
    expect(gridBounds(frame, chm.grid)).toEqual({ left: 0.5, right: 101, bottom: 0.5, top: 101 })
    expect(gridBounds(frame, dtm.grid)).toEqual({ left: 0, right: 101, bottom: 0, top: 101 })
    expect(cellCentre(frame, 0, chm.grid)).toEqual([frame.west + 0.75, frame.north - 0.25])
    const stack = rasterStack(frame, [chm, dtm], settings)
    expect(stack.count).toEqual(201 * 201 + 202 * 202)
    expect(stack.nativeIndex(0, chm)).toBe(-1)
    expect(stack.nativeIndex(1, chm)).toBe(0)
    expect(stack.nativeIndex(201, chm)).toBe(200)
    expect(stack.nativeIndex(201, dtm)).toBe(100)
    expect(stack.nativeIndex(202 * 201, chm)).toBe(-1)
    const first = stack.selection(0, 1)!
    expect(Array.from(stack.geometry.positions.slice(first * 3, first * 3 + 2))).toEqual([0.75, 100.75])
    rasters.chm!.west = frame.west
    expect(surveyProducts(rasters, 'nazko', frame).warning).toContain('CHM')
  })

  it('assigns picks to the containing native cell and leaves the uncovered half-metre strip outside', () => {
    const { layers, warning } = surveyProducts(source(), '3792', frame)
    expect(warning).toBeUndefined()
    const dtm = toSheet(layers.dtm!),
      dsm = toSheet(layers.dsm!)
    const stack = rasterStack(frame, [dtm, dsm], { ...settings, markMissing: true })
    expect(stack.geometry.voxelSize).toBe(0.5)
    expect(stack.count).toBe(160 * 160 + 159 * 159)
    expect([0, 1, 160, 161].map((i) => stack.nativeIndex(i, dtm))).toEqual([0, 0, 0, 0])
    expect([0, 1, 160, 161].map((i) => stack.nativeIndex(i, dsm))).toEqual([0, 1, 159, 160])
    expect(stack.nativeIndex(159, dsm)).toBe(-1)
    expect(stack.nativeIndex(159 * 160, dsm)).toBe(-1)
    expect(stack.selection(1, 159)).toBeNull()
    expect(stack.pick(stack.selection(1, 161))).toEqual({ layer: 1, cell: 161 })
    expect(stack.nativeIndex(159, dtm)).toBe(79)
    expect(cellCentre(frame, 0, dtm.grid)).toEqual([frame.west + 0.5, frame.north - 0.5])
    expect(cellCentre(frame, 0, dsm.grid)).toEqual([frame.west + 0.25, frame.north - 0.25])
    expect(cellCentre(frame, 159 * 159 - 1, dsm.grid)).toEqual([frame.west + 79.25, frame.north - 79.25])
    for (const [sheet, n] of [
      [dtm, 6400],
      [dsm, 25281],
    ] as const) {
      const csv = sheetCsv(sheet, frame, '3792').trim().split('\r\n')
      expect(csv).toHaveLength(n + 1)
      expect(csv[1]).toContain(',' + sheet.grid!.resolution + ',')
      expect(csv[2]).toContain(sheet === dtm ? ',Valid,' : ',NoData,')
    }
  })
})

describe('Native raster products', () => {
  it('matches north-up pixel edges, omits out-of-frame points and separates absolute from normalized Z', () => {
    const cloud = plot()
    const original = cloud.positions.slice()
    const { frame, counts, outside, dsm, dtm, canopies } = pointProducts(cloud)
    expect(frame).toEqual({ crs: 'EPSG:3157', west: 100, north: 202, width: 2, height: 2 })
    expect(cellCentre(frame, 0)).toEqual([100.5, 201.5])
    expect(cellCentre(frame, 3)).toEqual([101.5, 200.5])
    expect(Array.from(counts)).toEqual([2, 0, 1, 1])
    expect(outside).toBe(1)
    expect(Array.from(dsm.values)).toEqual([209.5, NaN, 201, 211.1])
    expect(Array.from(dtm!.values)).toEqual([200, NaN, 201, 200.1])
    expect(Array.from(canopies[0].values)).toEqual([-0.5, NaN, NaN, 11])
    expect(Array.from(canopies[1].values)).toEqual([9.5, NaN, 0, NaN])
    expect(cloud.positions).toEqual(original)
  })

  it('accounts for the projected offset of normalized scans and preserves negative ground residuals', () => {
    const cloud = plot()
    cloud.origin = [100.125, 200.625]
    cloud.crs = 3005
    cloud.elevation = undefined
    cloud.models = [{ id: 'fm', label: 'FM', instance: new Int32Array(5), semantic: new Uint8Array([0, 1, 2, 0, 0]) }]
    const { frame, dtm, canopies, dsm } = pointProducts(cloud)
    expect(frame).toEqual({ crs: 'EPSG:3005', west: 100, north: 203, width: 3, height: 3 })
    expect(dtm).toBeNull()
    expect(canopies[0].valid).toBe(2)
    expect(canopies[0].values[0]).toBe(9.5)
    expect(dsm.values[2]).toBe(42)
    const terrain = {
      schema: 'nazko-terrain-v1',
      ...frame,
      resolution: 1,
      noData: -9999,
      values: [-0.15, 0, 0.1, -9999, null, 0, 0, 0, 0],
    }
    expect(terrainProduct(terrain, frame)).toMatchObject({ valid: 7, domain: [-0.15, 0.1] })
    expect(() => terrainProduct({ ...terrain, west: 100.5 }, frame)).toThrow(/match/)
    expect(() => terrainProduct({ ...terrain, values: [1] }, frame)).toThrow(/match/)
    expect(() => terrainProduct({ ...terrain, values: terrain.values.map(() => Infinity) }, frame)).toThrow(/match/)
  })

  it.each(['3792', '3793'])('uses the measured normalized height grid for %s without manufacturing terrain', (id) => {
    const cloud = plot()
    cloud.id = id
    cloud.crs = 26911
    cloud.size = 80
    cloud.elevation = undefined
    cloud.models.push({
      id: 'fm',
      label: 'ForestMamba',
      semantic: new Uint8Array([0, 2, 1, 0, 255]),
      instance: new Int32Array(5),
    })
    const { frame, dsm, dtm, canopies, outside } = pointProducts(cloud)
    expect(frame).toMatchObject({ crs: 'EPSG:26911', width: 80, height: 80 })
    expect(outside).toBe(0)
    expect(dtm).toBeNull()
    expect(dsm).toMatchObject({ id: 'height', valid: 4, reference: 'Normalized Z' })
    expect(dsm.values[78 * 80]).toBe(9.5)
    expect(dsm.values[78 * 80 + 1]).toBeNaN()
    expect(dsm.values[78 * 80 + 2]).toBe(42)
    expect(canopies.map((s) => s.model)).toEqual(['SAT', 'ForestMamba'])
    expect(canopies[0].values[78 * 80]).toBe(-0.5)
    expect(canopies[1].values[78 * 80]).toBe(9.5)
    expect(canopies[1].values[78 * 80 + 2]).toBeNaN()
    cloud.models = [{ id: 'source', label: 'Source', instance: new Int32Array(5) }]
    const bare = pointProducts(cloud)
    expect(bare.canopies).toEqual([])
    expect(bare.dsm.values).toEqual(dsm.values)
  })

  it('preserves cell membership on either side of a display rounding boundary', () => {
    const cloud = plot()
    cloud.elevation = undefined
    cloud.size = 80
    cloud.xy = new Float64Array([0.25, 1.4, 0.4, 1.5, 63.999999, 64.000001, 0.75, 0.5, 64.000001, 63.999999])
    cloud.positions.set([64, 64, 11], 6)
    cloud.positions.set([64, 64, 42], 12)
    const { counts, dsm } = pointProducts(cloud)
    expect(counts[15 * 80 + 63]).toBe(1)
    expect(counts[16 * 80 + 64]).toBe(1)
    expect(dsm.values[15 * 80 + 63]).toBe(11)
    expect(dsm.values[16 * 80 + 64]).toBe(42)
    expect(cloud.positions[6]).toBe(64)
  })

  it('reconciles a saved BC core and sample-level elevations with native rows', async () => {
    const data = JSON.parse(readFileSync(new URL('../../inventory/inventory.generated.json', import.meta.url), 'utf8'))
    const packed = readFileSync(new URL('../../inventory/points/0-28.grid', import.meta.url))
    const core = await readCore(new Response(new Uint8Array(packed)), false)
    const cloud = inventoryCloud(core, data, '0-28')
    const { counts, outside, frame, dtm, dsm, canopies } = pointProducts(cloud)
    expect(frame.width).toBe(50)
    expect(frame.height).toBe(50)
    expect(counts.reduce((a, b) => a + b, 0) + outside).toBe(core.points.length)
    expect(dtm?.valid).toBe(dsm.valid)
    expect(dsm.valid).toBe(20)
    expect(dtm?.domain![0]).toBeGreaterThan(500)
    expect(canopies.map((c) => c.model)).toEqual(['SegmentAnyTree', 'ForAINet'])
    expect(canopies.every((c) => c.valid > 0 && c.domain![1] < 100)).toBe(true)
  })

  it('uses the existing GeoTIFF reader and crops only aligned native pixels, retaining NoData', async () => {
    const bytes = readFileSync(new URL('../../fixtures/source-height-1m.tif', import.meta.url))
    const layer = await fileLayer(new File([bytes], 'height.tif'))
    if (layer.kind !== 'raster') throw Error('Expected raster')
    const frame: Frame = {
      crs: layer.source.crs,
      west: layer.nativeBounds[0] - 1,
      north: layer.nativeBounds[3] + 1,
      width: layer.width + 2,
      height: layer.height + 2,
    }
    const imported = alignedProduct(layer, frame, 'height')
    expect(imported.valid).toBe(layer.valid)
    expect(imported.grid).toMatchObject({ width: layer.width, height: layer.height, resolution: 1 })
    expect(rasterStack(frame, [toSheet(imported)], settings).nativeIndex(0, toSheet(imported))).toBe(-1)
    layer.values.forEach((v, i) => {
      expect(imported.values[i]).toBe(v === layer.noData ? NaN : v)
    })
    const west = frame.west - 0.5,
      north = frame.north - 0.5
    const fine = alignedProduct(
      {
        ...layer,
        resolution: [0.5, -0.5],
        nativeBounds: [west, north - layer.height / 2, west + layer.width / 2, north],
      },
      frame,
      'height',
    )
    expect(fine.grid).toMatchObject({
      width: layer.width - 1,
      height: layer.height,
      resolution: 0.5,
      west: frame.west,
      north,
    })
    expect(cellCentre(frame, 0, fine.grid)).toEqual([frame.west + 0.25, north - 0.25])
    const stack = rasterStack(frame, [toSheet(imported), toSheet(fine)], settings)
    expect(stack.nativeIndex(0, toSheet(fine))).toBe(-1)
    expect(stack.nativeIndex(2 * frame.width, toSheet(fine))).toBe(0)
    fine.values.forEach((value, i) => {
      const original = Math.floor(i / (layer.width - 1)) * layer.width + 1 + (i % (layer.width - 1))
      expect(value).toBe(imported.values[original])
    })
    expect(() => alignedProduct(layer, { ...frame, crs: 'EPSG:3005' }, 'height')).toThrow(/embedded/)
    expect(() => alignedProduct(layer, { ...frame, north: frame.north - 0.5 }, 'height')).toThrow(/Align/)
    expect(() => alignedProduct(layer, { ...frame, west: frame.west + 100 }, 'height')).toThrow(/overlap/)
    expect(() => alignedProduct({ ...layer, resolution: [-1, -1] }, frame, 'height')).toThrow(/Align/)
  })
})

describe('Raster sheets and inspection', () => {
  const { frame, dsm, dtm, canopies } = pointProducts(plot())
  const sheets = [canopies[0], dsm, dtm!].map(toSheet)
  it('recolours in place on the grid without mutating the previous frame or uploading new coordinates', () => {
    const draw = stackRenderer(frame)
    const before = draw(sheets, settings)
    const original = before.geometry.colors.slice()
    const recoloured = [{ ...sheets[0], reverse: true, range: [0, 10] as [number, number] }, ...sheets.slice(1)]
    const after = draw(recoloured, settings)
    expect(after.geometry.positions).toBe(before.geometry.positions)
    expect(after.geometry.columnHeights).toBe(before.geometry.columnHeights)
    expect(after.geometry.colors).not.toEqual(original)
    expect(before.geometry.colors).toEqual(original)
    expect(after.geometry).toEqual(rasterStack(frame, recoloured, settings).geometry)
    const masked = draw([{ ...recoloured[0], mask: true }, ...recoloured.slice(1)], settings)
    expect(masked.count).toBe(6)
    expect(before.count).toBe(8)
    expect(masked.selection(0, 0)).toBeNull()
    expect(before.selection(0, 0)).not.toBeNull()
  })

  it('retains buffers only for visible layers and agrees with a cold render after changing the stack', () => {
    const draw = stackRenderer(frame)
    const hidden = sheets.map((s) => ({ ...s, visible: false }))
    expect(draw(hidden, settings).geometry.positions.buffer.byteLength).toBe(0)
    for (const next of [sheets, moveSheet(sheets, 1, 1), [toSheet(canopies[1]), ...hidden], sheets]) {
      for (const config of [settings, { ...settings, gap: 8 }, { ...settings, markMissing: true, gain: 3 }]) {
        const warm = draw(next, config)
        const cold = rasterStack(frame, next, config)
        expect(warm.geometry).toEqual(cold.geometry)
        expect(warm.bases).toEqual(cold.bases)
        for (let i = 0; i < warm.count; i++) {
          const cell = warm.pick(i)!
          expect(cell).toEqual(cold.pick(i))
          expect(warm.selection(cell.layer, cell.cell)).toBe(i)
        }
      }
    }
  })
  it('registers each layer at the same XY, with independent vertical offsets and reversible pick indices', () => {
    const stack = rasterStack(frame, sheets, settings)
    expect(stack.count).toBe(8)
    expect(stack.bases.get('chm')).toBeGreaterThan(stack.bases.get('dsm')!)
    expect(stack.bases.get('dsm')).toBeGreaterThan(stack.bases.get('dtm')!)
    expect(stack.pick(null)).toBeNull()
    expect(stack.pick(stack.count)).toBeNull()
    expect(stack.selection(0, 1)).toBeNull()
    for (let i = 0; i < stack.count; i++) {
      const { layer, cell } = stack.pick(i)!
      expect(stack.selection(layer, cell)).toBe(i)
      const data = sheets[layer]
      const [east, north] = cellCentre(frame, cell)
      const [x, y, z] = stack.geometry.positions.slice(i * 3, i * 3 + 3)
      expect([x, y]).toEqual([east - frame.west, north - (frame.north - frame.height)])
      expect(z - stack.geometry.columnHeights[i] / 2).toBeCloseTo(stack.bases.get(data.id)!, 4)
      expect(stack.geometry.columnHeights[i]).toBeGreaterThan(0)
    }
    expect(stack.geometry.positions.every(Number.isFinite)).toBe(true)
    const moved = moveSheet(sheets, 0, 1)
    expect(moved.map((s) => s.id)).toEqual(['dsm', 'chm', 'dtm'])
    expect(moveSheet(sheets, 0, -1)).toBe(sheets)
    expect(sheets[0].id).toBe('chm')
  })

  it('keeps display masks out of source data, and marks missing cells without replacing them with zeroes', () => {
    const sheet = toSheet(canopies[0])
    sheet.range = [3, 11]
    sheet.mask = true
    const stack = rasterStack(frame, [sheet], { ...settings, markMissing: true })
    expect(stack.count).toBe(3)
    expect(stack.selection(0, 0)).toBeNull()
    const first = stack.selection(0, 1)!
    expect(Array.from(stack.geometry.colors.slice(first * 3, first * 3 + 3))).toEqual(NO_DATA_RGB)
    const csv = sheetCsv(sheet, frame, 'test').split('\r\n')
    expect(csv[1]).toContain(',-0.5,m,Normalized Z,Masked,')
    expect(csv[2]).toContain(',,m,Normalized Z,NoData,')
    expect(csv[4]).toContain(',11,m,Normalized Z,Valid,')
    expect(sheet.values[0]).toBe(-0.5)
    expect(sheet.values[1]).toBeNaN()
    expect(rasterStack(frame, [{ ...sheet, visible: false }], settings).count).toBe(0)
  })

  it('keeps scalar data flat, even with relief enabled, and applies gain to metric relief only', () => {
    const sheet = toSheet(dsm)
    const flat = rasterStack(frame, [sheet], { ...settings, mode: 'flat' })
    const scalar = rasterStack(frame, [{ ...sheet, metres: false }], settings)
    expect(scalar.geometry).toEqual(flat.geometry)
    expect(new Set(flat.geometry.columnHeights).size).toBe(1)
    const raised = rasterStack(frame, [sheet], { ...settings, gain: 2 })
    expect(raised.geometry.columnHeights[2] - raised.geometry.columnHeights[1]).toBeCloseTo(2 * (211.1 - 201), 4)
  })
})

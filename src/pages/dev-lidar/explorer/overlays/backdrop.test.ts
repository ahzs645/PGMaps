import { hexToRgb, resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { describe, expect, it } from 'vitest'
import type { Cloud } from '../cloud'
import { cellCentre, gridBounds, plotFrame, surveyProducts, type SurveyRasters } from '../rasters/products'
import { TILE_METRICS, type PlotTile, type TilePair } from '../tileMetrics'
import { buildBackdrop, hasBackdrop, type BackdropOptions } from './backdrop'
import { rgbProjection } from './rgb'
import { readView, viewHash } from '../viewState'

const options: BackdropOptions = { metric: 'n_trees', compare: 'fm', ramp: 'Forest', reverse: false }
const cloud: Cloud = {
  id: '3792',
  label: 'Synthetic survey',
  origin: [402050, 5693542],
  crs: 26911,
  source: 'fixture',
  size: 80,
  sourceCount: 2,
  positions: Float32Array.of(0, 1, -0.5, 5, 7, 12),
  ids: Uint32Array.of(9, 21),
  heightRange: [-0.5, 12],
  models: [],
}

function raster(resolution: 0.5 | 1): NonNullable<SurveyRasters['dtm']> {
  const side = resolution === 1 ? 80 : 159
  return {
    schema: 'revelstoke-raster-v1',
    dataset: 3792,
    crs: 'EPSG:26911',
    west: cloud.origin[0],
    north: cloud.origin[1] + cloud.size,
    width: side,
    height: side,
    resolution,
    noData: -9999,
    values: Array(side * side).fill(null),
  }
}

function pair(id: number, fm: number | null, sat: number | null): TilePair {
  const tile = (count: number | null) =>
    ({
      ...Object.fromEntries(TILE_METRICS.map(({ key }) => [key, null])),
      tile_id: id,
      tile_xmin: cloud.origin[0] - 0.447625 + ((id - 1) % 4) * 20,
      tile_ymin: cloud.origin[1] + 0.12155 + Math.floor((id - 1) / 4) * 20,
      edge_tile: true,
      n_trees: count,
      veg_density: 0.125,
    }) as PlotTile
  return { fm: tile(fm), sat: tile(sat) }
}

describe('registered source backdrops', () => {
  it.each(['dtm', 'dsm', 'chm'] as const)('registers Nazko %s to the same edges as the raster map', (key) => {
    const plot: Cloud = { ...cloud, id: 'nazko', crs: 3005, size: 100, origin: [1050000.51194, 834899.88893] }
    const frame = plotFrame(plot)
    const step = key === 'dtm' ? 1 : 0.5
    const inset = key === 'dtm' ? 0 : 0.5
    const side = key === 'dtm' ? 101 : 201
    const source: NonNullable<SurveyRasters['chm']> = {
      schema: 'nazko-raster-v1',
      dataset: 3794,
      crs: 'EPSG:3005',
      west: 1050000 + inset,
      north: 835000,
      width: side,
      height: side,
      resolution: step,
      noData: -9999,
      values: Array(side * side).fill(null),
    }
    const indices = [0, side - 1, side * (side - 1), side * side - 1]
    indices.forEach((index, n) => {
      source.values[index] = n
    })
    plot.rasters = { [key]: source }
    const product = surveyProducts(plot.rasters, plot.id, frame).layers[key]!
    const edges = gridBounds(frame, product.grid)
    expect(edges).toEqual({ left: inset, right: 101, top: 101, bottom: inset })
    const layer = buildBackdrop(plot, key, options)!
    expect(layer.valid).toBe(4)
    const picker = layer.inspect()
    const p = layer.triangles.positions
    // The raster map uses its whole-metre southwest corner as origin. The point scene uses the
    // fractional plot origin. At BC Albers coordinates, casting either to Float32 first moves cells.
    const dx = frame.west - plot.origin[0]
    const dy = frame.north - frame.height - plot.origin[1]
    expect(p[0]).toBe(Math.fround(edges.left + dx))
    expect(p[7]).toBe(Math.fround(edges.top + dy))
    expect(p[3 * 18 + 3]).toBe(Math.fround(edges.right + dx))
    expect(p[3 * 18 + 1]).toBe(Math.fround(edges.bottom + dy))
    indices.forEach((index, n) => {
      const k = n * 18
      const [east, north] = cellCentre(frame, index, product.grid)
      const pickId = plot.ids.length + index
      expect([...picker.triangles.pickIndices!.slice(2 * n, 2 * n + 2)]).toEqual([pickId, pickId])
      const cell = picker.pick(pickId)!
      expect(cell.value).toBe(n)
      expect(cell.centre[0] + plot.origin[0]).toBeCloseTo(east, 8)
      expect(cell.centre[1] + plot.origin[1]).toBeCloseTo(north, 8)
      expect(p[k + 6] - p[k]).toBeCloseTo(step, 5)
      expect(p[k + 7] - p[k + 1]).toBeCloseTo(step, 5)
      expect((p[k + 6] + p[k]) / 2).toBeCloseTo(east - plot.origin[0], 5)
      expect((p[k + 7] + p[k + 1]) / 2).toBeCloseTo(north - plot.origin[1], 5)
    })
    source.west += 0.5
    expect(buildBackdrop(plot, key, options)).toBeNull()
  })

  it.each(['dsm', 'chm'] as const)('preserves native half-metre %s edges, zeroes and missing cells', (key) => {
    const source = raster(0.5)
    source.values[0] = 0
    source.values[1] = source.noData
    source.values[source.values.length - 1] = 12
    const data = { ...cloud, rasters: { [key]: source } }
    const { triangles, valid, domain, lower, upper, colors } = buildBackdrop(data, key, options)!
    expect(valid).toBe(2)
    expect(domain).toEqual([0, 12])
    expect(lower).toBe(-0.75)
    expect(upper).toBe(lower)
    expect(triangles.pickIndices).toBeUndefined()
    expect(triangles.positions).toHaveLength(36)
    expect(triangles.colors).toHaveLength(36)
    expect(Array.from(triangles.positions.slice(0, 9))).toEqual([0, 79.5, lower, 0.5, 79.5, lower, 0.5, 80, lower])
    expect(Array.from(triangles.positions.slice(18, 27))).toEqual([79, 0.5, lower, 79.5, 0.5, lower, 79.5, 1, lower])
    const reverse = buildBackdrop(data, key, { ...options, reverse: true })!
    expect(reverse.colors).toEqual([...colors].reverse())
    for (let i = 0; i < 36; i += 3) {
      const color = colors[i < 18 ? 0 : colors.length - 1]
      expect(Array.from(triangles.colors.slice(i, i + 3))).toEqual(hexToRgb(color))
    }
    expect(reverse.triangles.colors.slice(0, 18)).toEqual(triangles.colors.slice(18))
    expect(source.values[1]).toBe(-9999)
  })

  it('preserves negative terrain residuals and skips absent, empty or misregistered sources', () => {
    const dtm = raster(1)
    const data = { ...cloud, rasters: { dtm } }
    expect(buildBackdrop(data, 'dtm', options)).toBeNull()
    expect(buildBackdrop(data, 'dsm', options)).toBeNull()
    dtm.values[0] = -0.015
    dtm.values[79] = 0.025
    const layer = buildBackdrop(data, 'dtm', options)!
    expect(layer.domain).toEqual([-0.015, 0.025])
    expect(layer.label).toMatch(/residual/)
    expect(Array.from(layer.triangles.positions.slice(18, 24))).toEqual([79, 79, -0.75, 80, 79, -0.75])
    expect(buildBackdrop({ ...data, id: '3793' }, 'dtm', options)).toBeNull()
    expect(buildBackdrop({ ...data, crs: 3005 }, 'dtm', options)).toBeNull()
    dtm.west += 1
    expect(buildBackdrop(data, 'dtm', options)).toBeNull()
  })

  it('subtracts origins before Float32 conversion and uses signed, pairwise model differences', () => {
    const data = { ...cloud, tiles: [pair(1, 2, 9), pair(2, 5, null), pair(5, 9, 6)] }
    const layer = buildBackdrop(data, 'tiles', { ...options, compare: 'delta' })!
    expect(layer.domain).toEqual([-7, 7])
    expect(layer.valid).toBe(2)
    expect(layer.label).toMatch(/FM − SAT/)
    const picker = layer.inspect()
    expect(picker.pick(data.ids.length)).toMatchObject({ value: -7, location: 'Tile 1' })
    expect(picker.pick(data.ids.length + 1)).toBeNull()
    expect(picker.pick(data.ids.length + 2)).toMatchObject({ value: 3, location: 'Tile 5' })
    const p = layer.triangles.positions
    expect(p[0]).toBeCloseTo(-0.447625, 6)
    expect(p[1]).toBeCloseTo(0.12155, 6)
    expect(p[3]).toBeCloseTo(19.552375, 5)
    expect(p[19]).toBeCloseTo(20.12155, 5)
    expect(buildBackdrop(data, 'tiles', options)?.domain).toEqual([2, 9])
    expect(buildBackdrop(data, 'tiles', { ...options, compare: 'sat' })?.domain).toEqual([6, 9])
  })

  it('uses displayed percent for shared metrics and keeps the legend constant on a single tile', () => {
    const data = { ...cloud, detailTile: 3, tiles: [pair(1, null, 7), pair(3, null, 4)] }
    const layer = buildBackdrop(data, 'tiles', { ...options, metric: 'veg_density', compare: 'delta' })!
    expect(layer).toMatchObject({ domain: [12.5, 12.5], unit: '%', valid: 1 })
    expect(layer.inspect().pick(data.ids.length)).toMatchObject({ value: 12.5, location: 'Tile 3' })
    expect(layer.colors[0]).toBe(layer.colors[1])
    expect(layer.triangles.positions[0]).toBeCloseTo(39.552375, 5)
    expect(buildBackdrop(data, 'tiles', options)).toBeNull()
    expect(buildBackdrop(cloud, 'tiles', options)).toBeNull()
  })
})

describe('sheet-only cell inspection', () => {
  it('keeps original raster addresses across gaps and rejects point slots, NoData and out-of-range IDs', () => {
    const chm = raster(0.5)
    const last = chm.values.length - 1
    chm.values[0] = 0
    chm.values[1] = chm.noData
    chm.values[last] = 19.75
    const layer = buildBackdrop({ ...cloud, rasters: { chm } }, 'chm', options)!
    const { triangles, pick } = layer.inspect()
    const first = cloud.ids.length
    expect(triangles.positions).toBe(layer.triangles.positions)
    expect(triangles.colors).toBe(layer.triangles.colors)
    expect(layer.triangles.pickIndices).toBeUndefined()
    expect([...triangles.pickIndices!]).toEqual([first, first, first + last, first + last])
    expect(pick(first)).toMatchObject({
      centre: [0.25, 79.75, -0.75],
      location: 'Row 1 · Column 1',
      stepX: 0.5,
      stepY: 0.5,
      value: 0,
    })
    expect(pick(first + last)).toMatchObject({
      centre: [79.25, 0.75, -0.75],
      location: 'Row 159 · Column 159',
      value: 19.75,
    })
    for (const id of [null, NaN, Infinity, -1, 0, first - 1, first + 0.1, first + 1, first + 2, first + last + 1])
      expect(pick(id)).toBeNull()
  })

  it('preserves unequal preview pixel dimensions, true black and alpha holes', () => {
    const photo = {
      width: 2,
      height: 2,
      stepX: 1.5,
      stepY: 0.25,
      west: -0.25,
      north: 11,
      date: null,
      rgba: Uint8ClampedArray.of(0, 0, 0, 255, 255, 0, 0, 0, 9, 9, 9, 0, 1, 2, 3, 128),
    }
    const { triangles, pick } = buildBackdrop(cloud, 'orthophoto', { ...options, photo })!.inspect()
    expect([...triangles.pickIndices!]).toEqual([2, 2, 5, 5])
    expect(pick(2)).toMatchObject({ centre: [0.5, 10.875, -0.75], value: null, rgb: [0, 0, 0] })
    expect(pick(3)).toBeNull()
    expect(pick(4)).toBeNull()
    expect(pick(5)).toMatchObject({ centre: [2, 10.625, -0.75], rgb: [1, 2, 3], stepX: 1.5, stepY: 0.25 })
    expect(pick(5)?.returnId).toBeUndefined()
  })
})

describe('optional aerial imagery', () => {
  const photo = {
    width: 2,
    height: 2,
    west: 2,
    north: 11,
    stepX: 1.5,
    stepY: 0.5,
    date: '2024-04-05',
    rgba: Uint8ClampedArray.from([255, 0, 0, 255, 9, 9, 9, 0, 0, 255, 0, 255, 0, 0, 255, 128]),
  }
  it('aligns independent X and Y pixel sizes, omits transparent cells and identifies the date gap', () => {
    expect(hasBackdrop(cloud, 'orthophoto')).toBe(false)
    expect(hasBackdrop(cloud, 'orthophoto', photo)).toBe(true)
    const layer = buildBackdrop(cloud, 'orthophoto', { ...options, photo })!
    expect(layer.valid).toBe(3)
    expect(layer.caption).toContain('1 day before LiDAR')
    expect(layer.domain).toBeNull()
    const { positions, colors } = layer.triangles
    expect([...positions.slice(0, 9)]).toEqual([2, 10.5, -0.75, 3.5, 10.5, -0.75, 3.5, 11, -0.75])
    expect([...positions.slice(18, 21)]).toEqual([2, 10, -0.75])
    expect([...positions.slice(36, 39)]).toEqual([3.5, 10, -0.75])
    expect([...colors.slice(0, 3), ...colors.slice(18, 21), ...colors.slice(36, 39)]).toEqual([
      255, 0, 0, 0, 255, 0, 0, 0, 255,
    ])
    expect(
      buildBackdrop(cloud, 'orthophoto', { ...options, photo: { ...photo, rgba: new Uint8ClampedArray(16) } }),
    ).toBeNull()
    expect(buildBackdrop({ ...cloud, crs: 0 }, 'orthophoto', { ...options, photo })).toBeNull()
  })
  it('omits the local image and restores a visible cloud when a view is shared', () => {
    const sample = { ...cloud, models: [{ id: 'source', label: 'Source', instance: new Int32Array([-1, -1]) }] }
    const { state, camera } = readView(sample, '#plot=3792')
    const hash = viewHash(sample, { ...state, sheet: 'orthophoto', hidePoints: true }, camera, null)
    expect(hash).not.toMatch(/sheet|orthophoto|noPoints/)
    expect(readView(sample, hash).state).toMatchObject({ sheet: null, hidePoints: false })
  })
})

describe('backdrops derived from loaded returns', () => {
  it('preserves measured RGB, zeroes and empty cells and chooses the highest return, then the lower source ID', () => {
    const data: Cloud = {
      ...cloud,
      ids: Uint32Array.of(9, 7, 5, 21, 30),
      positions: Float32Array.of(0, 80, 2, 0.2, 79.75, 9, 0.5, 79.6, 9, 0.5, 79.75, 1, 80, 0, -0.5),
      // Two points round to the same Float32 X on opposite sides of a half-metre edge.
      xy: Float64Array.of(0, 80, 0.2, 79.75, 0.49999999, 79.6, 0.50000001, 79.75, 80, 0),
      rgb: Uint8Array.of(120, 10, 20, 59, 52, 41, 251, 22, 63, 0, 0, 0, 99, 200, 70),
    }
    const layer = buildBackdrop(data, 'rgb', options)!
    expect(layer).toMatchObject({ label: 'Survey RGB', domain: null, colors: [], valid: 3, unit: '' })
    expect(layer.note).toMatch(/highest loaded RGB return in each 0.5 m cell/)
    expect(layer.caption).toMatch(/Sample projection.*No orthophoto/)
    expect(layer.triangles.positions).toHaveLength(54)
    expect(layer.triangles.pickIndices).toBeUndefined()
    const projected = layer.inspect()
    const ids = projected.triangles.pickIndices!
    expect(projected.pick(ids[0])).toMatchObject({ returnId: 5, rgb: [251, 22, 63] })
    expect(projected.pick(ids[2])).toMatchObject({ returnId: 21, rgb: [0, 0, 0] })
    expect(projected.pick(ids[4])).toMatchObject({ returnId: 30, rgb: [99, 200, 70] })
    expect([...layer.triangles.positions.slice(0, 9)]).toEqual([0, 79.5, -0.75, 0.5, 79.5, -0.75, 0.5, 80, -0.75])
    expect([...layer.triangles.positions.slice(36, 45)]).toEqual([79.5, 0, -0.75, 80, 0, -0.75, 80, 0.5, -0.75])
    const expected = [
      [251, 22, 63],
      [0, 0, 0],
      [99, 200, 70],
    ]
    for (let i = 0; i < 54; i += 3) {
      expect([...layer.triangles.colors.slice(i, i + 3)]).toEqual(expected[Math.floor(i / 18)])
    }
    expect(buildBackdrop(data, 'rgb', { ...options, ramp: 'Ice', reverse: true })!.triangles).toEqual(layer.triangles)
    expect(buildBackdrop(cloud, 'rgb', options)).toBeNull()
    expect(buildBackdrop({ ...cloud, rgb: new Uint8Array(3) }, 'rgb', options)).toBeNull()
  })

  it('bounds projections for local file extents and uses precise absolute Z to break Float32 ties', () => {
    const data: Cloud = {
      ...cloud,
      id: 'local',
      size: 100000,
      local: { normalized: false, originZ: 310, format: 2, withheld: 0, segments: false },
      positions: Float32Array.of(0, 0, 0, 0, 0, 0, 100000, 100000, 2),
      elevation: Float64Array.of(310, 310.00000001, 312),
      rgb: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9),
      ids: Uint32Array.of(1, 2, 3),
    }
    const projected = rgbProjection(data)!
    expect(projected.values.length).toBeLessThanOrEqual(242 ** 2)
    expect(projected.step).toBe(500)
    expect(projected.valid).toBe(2)
    expect([...projected.values.filter(Number.isFinite)]).toEqual([2, 1])
    expect(hasBackdrop(data, 'rgb')).toBe(true)
    expect(hasBackdrop({ ...data, crs: 3157 }, 'ground')).toBe(false)
    expect(buildBackdrop({ ...data, positions: new Float32Array(9).fill(NaN) }, 'rgb', options)).toBeNull()
  })

  it('maps BC reconstructed terrain in CGVD2013 to colour only, with northwest shading and literal holes', () => {
    const data: Cloud = {
      ...cloud,
      id: 'BC',
      crs: 3157,
      size: 50,
      ids: Uint32Array.of(0, 1, 2, 3),
      positions: Float32Array.of(0.2, 49.5, 2, 0.9, 49.2, 20, 1.2, 49.4, 1, 4.2, 49.3, 8),
      heightRange: [1, 20],
      elevation: Float64Array.of(102, 122, 105, 113),
    }
    const layer = buildBackdrop(data, 'ground', options)!
    expect(layer).toMatchObject({ domain: [101, 105], unit: 'm CGVD2013', valid: 3, lower: 0.75, upper: 0.75 })
    expect(layer.note).toMatch(/elevation minus normalized height/)
    expect(layer.inspect().pick(data.ids.length)).toMatchObject({ value: 101, centre: [0.5, 49.5, 0.75] })
    const { positions, colors } = layer.triangles
    expect(positions).toHaveLength(54)
    expect([...positions.slice(0, 9)]).toEqual([0, 49, 0.75, 1, 49, 0.75, 1, 50, 0.75])
    expect(positions[36]).toBe(4)
    expect(positions.filter((_, i) => i % 3 === 2).every((z) => z === 0.75)).toBe(true)
    const scale = resolveContinuousScale({ domain: [101, 105], colors: layer.colors })
    // Eastward gradient 3 at the first two cells. No neighbouring data at the last cell.
    for (const [i, value, slope] of [
      [0, 101, 3],
      [1, 104, 3],
      [2, 105, 0],
    ]) {
      const factor = 0.6 + 0.5 * ((0.5 * slope + Math.SQRT1_2) / Math.hypot(1, slope))
      const shaded = hexToRgb(scale.colorForValue(value)).map((c) => Math.round(c * factor))
      expect([...colors.slice(18 * i, 18 * i + 3)]).toEqual(shaded)
    }
    expect(buildBackdrop({ ...data, crs: 26911 }, 'ground', options)).toBeNull()
    expect(buildBackdrop({ ...data, elevation: undefined }, 'ground', options)).toBeNull()
  })
})

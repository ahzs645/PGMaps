import { describe, expect, it } from 'vitest'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { analyse } from './analysis'
import { type PublicationSource, readOptions } from './model'
import { fitExtent, suggestedDistance } from './projection'
import { giStar, hexagons, surface } from './spatial'
import { classIndex, hotspotStyle } from './style'

function ring(x: number, y = 53, span = 0.008) {
  return [
    [x, y],
    [x + span, y],
    [x + span, y + span],
    [x, y + span],
    [x, y],
  ]
}

function source(values: (number | null)[], polygons = false): PublicationSource {
  const features: GeoJSON.Feature[] = values.map((value, i) => ({
    type: 'Feature',
    properties: { value, name: 'Site ' + (i + 1) },
    geometry: polygons
      ? { type: 'Polygon', coordinates: [ring(-123 + i * 0.01)] }
      : { type: 'Point', coordinates: [-123, 53 + i * 0.01] },
  }))
  return {
    id: 'study',
    name: 'Study',
    credit: 'Synthetic',
    style: simpleStyle('#004466'),
    geometry: polygons ? 'fill' : 'point',
    attributes: inferAttributes(features),
    features,
  }
}

describe('research classes and labels', () => {
  it('retains exact manual thresholds, including a boundary equal to the maximum', () => {
    const s = source([5, 10.1, 10.1234, 12, null], true)
    const input = { method: 'graduated', field: 'value', breaks: [10.1234, 12] }
    const a = analyse(s, readOptions(input, s))
    expect(a.result.indices).toEqual([0, 0, 1, 2, 3])
    expect(a.result.key.map((k) => k.label)).toEqual(['< 10.1234', '10.1234 to 12', '≥ 12', 'No data'])
    for (const breaks of [[5], [13], [6, 6], [7, 6], [NaN]]) {
      expect(() => analyse(s, readOptions({ ...input, breaks }, s))).toThrow('breaks')
    }
  })
  it('retains a separate no-data swatch when a manual scale already has twelve classes', () => {
    const breaks = Array.from({ length: 11 }, (_, i) => i + 1)
    const s = source([0, ...breaks, null], true)
    const a = analyse(s, readOptions({ design: 'cells', field: 'value', breaks }, s))
    expect(a.result.key).toHaveLength(13)
    expect(a.result.key.at(-1)).toMatchObject({ key: 'missing', count: 1 })
    expect(new Set(a.result.key.map((e) => e.color)).size).toBe(13)
  })
  it('enforces distinct per-class names without overriding missing data or empty classes', () => {
    const s = source([1, 1, 3, null], true)
    const o = readOptions({ design: 'density', field: 'value', breaks: [2, 3], classField: 'name' }, s)
    const run = () => analyse(s, o)
    expect(run).toThrow('consistent')
    s.features[0].properties!.name = s.features[1].properties!.name = 'Low'
    s.features[2].properties!.name = 'High'
    expect(run().result.key.map((k) => k.label)).toEqual(['Low', '2 to 3', 'High', 'No data'])
    for (const invalid of ['Low', '2 to 3', 'No data', '', {}, null]) {
      s.features[2].properties!.name = invalid
      expect(run).toThrow(/consistent|distinct/)
    }
  })
  it('excludes unusable measurements consistently from both class boundaries and counts', () => {
    const s = source([2, 4, 6, null, null])
    s.features[3].properties!.value = '900'
    s.features[4].properties!.value = false
    const o = readOptions({ method: 'graduated', field: 'value' }, s)
    const a = analyse(s, o)
    expect(a.result.style).toMatchObject({ min: 2, max: 6 })
    expect(a.used).toBe(3)
    expect(a.result.key.at(-1)).toMatchObject({ key: 'missing', count: 2 })
    expect(() => analyse(s, readOptions({ ...o, field: 'unknown' }, s))).toThrow('numeric column')
  })
  it('accepts context labels only from the selected context', () => {
    const s = source([1, 2, 3])
    const background = { ...source([5, 6]), id: 'reference' }
    const options = readOptions({ contextLabelField: 'name' }, s)
    expect(analyse(s, options, background).context?.labelField).toBe('name')
    expect(() => analyse(s, options)).toThrow('context label')
    expect(() => analyse(s, { ...options, contextLabelField: 'unknown' }, background)).toThrow('context label')
    expect(() => analyse(s, options, s)).toThrow('different context')
  })
})

describe('Gi* inference and paired measurements', () => {
  it('keeps normal z-scores unchanged under common offsets and changes of units', () => {
    const data = Array.from({ length: 1200 }, (_, i) => ({ x: i, y: 0, index: i, value: i % 5 }))
    const baseline = giStar(data, 5)
    for (const [offset, scale] of [
      [1e15, 1],
      [0, 1e-220],
      [0, 1e250],
    ]) {
      const transformed = giStar(
        data.map((p) => ({ ...p, value: offset + p.value * scale })),
        5,
      )
      const error = Math.max(...transformed.map((v, i) => Math.abs(v.z! - baseline[i].z!)))
      expect(error).toBeLessThan(1e-12)
    }
    expect(() => giStar(data, 0)).toThrow('distance')
  })
  it('uses 90% thresholds only for the seven-band study and never scores missing or isolated sites', () => {
    const s = source([1, 2, 3, 4, null, 10])
    const o = readOptions({ method: 'gi-star', field: 'value', distance: 1200 }, s)
    const a = analyse(s, o)
    const b = analyse(s, { ...o, design: 'clusters' })
    expect(a.result.key.map((k) => k.label)).toEqual([
      'Cold · 99%',
      'Cold · 95%',
      'Not significant',
      'Hot · 95%',
      'Hot · 99%',
      'No comparison',
    ])
    expect(b.result.key.map((k) => k.label)).toEqual([
      'Cold · 99%',
      'Cold · 95%',
      'Cold · 90%',
      'Not significant',
      'Hot · 90%',
      'Hot · 95%',
      'Hot · 99%',
      'No comparison',
    ])
    expect(b.result.key.at(-1)?.count).toBe(2)
    expect(b.observations!.key.at(-1)).toMatchObject({ label: 'No data', count: 1 })
    const bins = (seven: boolean) =>
      [-2.6, -2, -1.7, 0, 1.7, 2, 2.6].map((z) =>
        classIndex(hotspotStyle('z', seven), { ...s.features[0], properties: { z } }),
      )
    expect(bins(false)).toEqual([0, 1, 2, 2, 2, 3, 4])
    expect(bins(true)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })
})

describe('surfaces, aggregation and clipping', () => {
  it('integrates weighted Gaussian KDE on a padded grid and reports σ separately from quartic radius', () => {
    const s = source([1, 2, null, 4])
    const o = readOptions({ design: 'density', field: 'value', kernel: 'gaussian', distance: 300 }, s)
    const a = analyse(s, o)
    expect(a.caption).toContain('Gaussian KDE · σ 300 m')
    expect(a.warnings.join(' ')).toContain('3.4σ')
    expect(a.result.name).toContain('/ km²')
    if (a.result.kind !== 'raster') throw Error('Expected a density surface')
    const { grid, indices } = a.result
    const mass = (grid.values.reduce<number>((sum, v) => sum + v!, 0) * grid.cellSize ** 2) / 1e6
    expect(mass).toBeCloseTo(7, 8)
    expect(indices[0]).toBe(-1)
    expect(a.used).toBe(3)
    expect(analyse(s, { ...o, kernel: 'quartic' }).caption).toContain('Quartic KDE · 300 m radius')
  })
  it('averages colocated readings once and retains their multiplicity at neighbouring pixels', () => {
    const points = [1, 2, 8].map((value, index) => ({ x: 0, y: 0, value, index }))
    const constant = surface(points, [0, 0, 0, 0], 20, 'idw')
    expect(new Set(constant.values)).toEqual(new Set([null, 11 / 3]))
    const grid = surface([...points, { x: 15, y: 0, index: 3, value: 7 }], [0, 0, 15, 0], 20, 'idw')
    const col = Math.floor((6 - grid.originX) / grid.cellSize),
      row = Math.floor(grid.originY / grid.cellSize)
    const x = grid.originX + (col + 0.5) * grid.cellSize,
      y = grid.originY - (row + 0.5) * grid.cellSize
    const d1 = x * x + y * y,
      d2 = (x - 15) ** 2 + y * y
    expect(grid.values[row * grid.width + col]).toBeCloseTo((11 / d1 + 7 / d2) / (3 / d1 + 1 / d2), 12)
  })
  it('does not relabel distinct observations as a constant on a paired IDW map', () => {
    const s = source([1, 2, 8])
    s.features.forEach((f) => (f.geometry = s.features[0].geometry))
    const a = analyse(s, readOptions({ method: 'idw', field: 'value', page: 'comparison', breaks: [2, 6] }, s))
    expect(a.observations?.indices).toEqual([0, 1, 2])
    expect(a.result.key.map((k) => k.count > 0)).toEqual([false, true, false])
    expect(a.observations!.key.map((k) => k.label)).toEqual(a.result.key.map((k) => k.label))
  })
  it('uses a compensated hexagon mean and avoids clipping symbols on a short frame', () => {
    const cells = hexagons(
      [1e16, 1, -1e16].map((value, index) => ({ x: 10, y: 20, value, index })),
      100,
      (p) => p,
    )
    expect(cells[0].properties).toMatchObject({ count: 3, mean: 1 / 3 })
    const { extent, scale } = fitExtent([0, 0, 0, 1000], 120, 35)
    expect((extent[3] - 1000) / scale).toBeGreaterThan(2.2)
    expect(suggestedDistance([0, 0, 0, 4_000_000], 0.25)).toBe(500_000)
  })
  it('rejects exterior holes and zero-area parts even when another polygon has positive area', () => {
    const s = source([1, 2], true)
    const o = readOptions({ method: 'graduated', field: 'value', areaShare: true }, s)
    s.features[0].geometry = { type: 'Polygon', coordinates: [ring(-123), ring(-123.01, 53, 0.002)] }
    expect(() => analyse(s, o)).toThrow('holes')
    s.features[0].geometry = { type: 'MultiPolygon', coordinates: [[ring(-123)], [ring(-123.01, 53, 0)]] }
    expect(() => analyse(s, o)).toThrow('positive areas')
    s.features[0].geometry = { type: 'MultiPolygon', coordinates: [[ring(-123)], [ring(-123.01)]] }
    const a = analyse(s, o)
    expect(a.result.key[0].areaKm2! / a.result.key.at(-1)!.areaKm2!).toBeCloseTo(2, 6)
  })
})

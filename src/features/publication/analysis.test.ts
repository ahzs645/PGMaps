import { describe, expect, it } from 'vitest'
import { parseCsvText } from '@/lib/geoFileImport'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { analyse, panelLayers } from './analysis'
import { defaultOptions, methodsFor, figureTemplate, readOptions, readTemplate, type PublicationSource } from './model'
import { fitExtent, projectedBounds } from './projection'
import { giStar, hexagons, surface } from './spatial'

function data(
  csv = 'lat,lon,reading\n53.9,-122.7,1\n53.91,-122.7,2\n53.92,-122.7,3\n53.93,-122.7,4\n53.94,-122.7,\n91,0,42',
) {
  const { collection, skipped } = parseCsvText(csv)
  return {
    id: 'sites',
    name: 'Stations',
    credit: 'Synthetic',
    geometry: 'point',
    features: collection.features,
    attributes: inferAttributes(collection.features),
    style: simpleStyle('#1d4ed8'),
    skipped,
  } satisfies PublicationSource
}
const source = data()
const settings = defaultOptions(source)
const samples = [1, 2, 3, 4, 5, 6].map((value, index) => ({ x: 100 + index, y: 100, value, index }))

describe('publication analysis in metres', () => {
  it('keeps the input order and exact boundaries, separates missing values and reports import losses', () => {
    const a = analyse(source, { ...settings, method: 'graduated', field: 'reading', classes: 3 })
    expect(a.epsg).toBe(32610)
    expect(a.result.indices).toEqual([0, 1, 2, 2, 3])
    expect(a.result.key.map((k) => k.count)).toEqual([1, 1, 2, 1])
    expect(a.result.key.at(-1)?.label).toBe('No data')
    expect(a.warnings[0]).toContain('1 row')
    expect(source.features[0].properties).toEqual({ reading: 1 })
    expect(projectedBounds(data('lat,lon\n-12,130')).epsg).toBe(32752)
    expect(() => projectedBounds(data('lat,lon\n1,-179\n1,179'))).toThrow('local')
    expect(() => projectedBounds({ ...source, geometry: 'fill' })).toThrow('Separate')
    const { scale, extent } = fitExtent([0, 0, 0, 0], 100, 200)
    expect(scale).toBe(5)
    expect(extent).toEqual([-250, -500, 250, 500])
  })
  it('keeps distance analyses local and chooses a common BC CRS for a wide reference layer', () => {
    const bc = { ...data('lat,lon,reading\n54,-137,1\n55,-115,3'), id: 'bc' }
    expect(methodsFor(bc)).toEqual(['layer', 'graduated'])
    expect(analyse(bc, { ...settings, method: 'graduated', field: 'reading' }).epsg).toBe(3005)
    expect(analyse(source, settings, bc).epsg).toBe(3005)
    expect(() => analyse(bc, { ...settings, method: 'idw', field: 'reading' })).toThrow('UTM')
    expect(() => analyse(source, { ...settings, method: 'hex' }, bc)).toThrow('UTM')
    expect(() => analyse(data('lat,lon\n47,-141\n55,-126'), settings)).toThrow('UTM')
  })
  it('integrates quartic density to the source mass, including duplicate sites', () => {
    const grid = surface([samples[0], { ...samples[0], value: 3 }], [100, 100, 100, 100], 25, 'kde')
    const volume = (grid.values.reduce<number>((sum, v) => sum + v!, 0) * grid.cellSize ** 2) / 1e6
    expect(volume).toBeCloseTo(4, 5)
    expect(grid.values[0]).toBe(0)
    const a = analyse(source, { ...settings, method: 'kde', field: 'reading', distance: 500 })
    expect(panelLayers(a).map((l) => l.kind)).toEqual(['vector', 'raster'])
    expect(a.result.name).toContain('km²')
    expect(a.warnings.join(' ')).toContain('missing')
    expect(() => analyse(data('lat,lon,reading\n1,1,-2'), { ...settings, method: 'kde', field: 'reading' })).toThrow(
      'non-negative',
    )
  })
  it('interpolates values rather than density and leaves unsupported pixels empty', () => {
    const grid = surface(
      [
        { ...samples[0], value: -5 },
        { ...samples[0], value: 2 },
      ],
      [100, 100, 100, 100],
      25,
      'idw',
    )
    expect(grid.values[0]).toBeNull()
    expect(grid.values[360 * grid.width + 360]).toBeCloseTo(-1.5)
    const a = analyse(source, { ...settings, method: 'idw', field: 'reading', distance: 2000 })
    expect(a.result.kind).toBe('raster')
    expect(a.result.name).toBe('Reading')
  })
  it('uses one consistent hex lattice across filters, conserving count and computing actual means', () => {
    const cells = hexagons([...samples, { ...samples[0], x: 300 }], 10, (p) => p)
    expect(cells.reduce((n, c) => n + c.properties!.count, 0)).toBe(7)
    expect(cells.at(-1)?.properties).toMatchObject({ count: 1, mean: 1 })
    const mean = analyse(source, { ...settings, method: 'hex', field: 'reading', distance: 20000 })
    expect(mean.result.kind === 'vector' && mean.result.features[0].properties).toMatchObject({ count: 4, mean: 2.5 })
    const count = analyse(source, { ...settings, method: 'hex', distance: 20000 })
    expect(count.result.kind === 'vector' && count.result.features[0].properties).toMatchObject({ count: 5 })
  })
  it('matches hand-calculated Gi* with self and both boundary neighbours', () => {
    const scores = giStar(samples, 1)
    // x̄ = 3.5, population variance = 35/12, first sum 3 with two unit weights.
    expect(scores[0].z).toBeCloseTo((3 - 7) / Math.sqrt(((35 / 12) * (6 * 2 - 4)) / 5), 9)
    expect(scores[1].neighbors).toBe(2)
    expect(scores[5].z).toBeCloseTo(-scores[0].z!)
    expect(giStar(samples, 1000).every((s) => s.z === null)).toBe(true)
    expect(giStar(samples, 0.5).every((s) => s.z === null)).toBe(true)
    expect(() =>
      giStar(
        samples.map((p) => ({ ...p, value: 2 })),
        1,
      ),
    ).toThrow('variation')
    const a = analyse(source, { ...settings, method: 'gi-star', field: 'reading', distance: 1500 })
    expect(a.result.key.at(-1)?.label).toBe('No comparison')
    expect(a.warnings.join(' ')).toContain('multiple-testing')
  })
  it('keeps uniform fields uniform and does not fabricate a gradient from rounding error', () => {
    const uniform = samples.map((p) => ({ ...p, value: 0.1 }))
    const grid = surface(uniform, [100, 100, 105, 100], 30, 'idw')
    expect(new Set(grid.values)).toEqual(new Set([null, 0.1]))
    expect(
      hexagons([uniform[0], uniform[0], uniform[0], { ...uniform[0], x: 205 }], 20, (p) => p).map(
        (c) => c.properties!.mean,
      ),
    ).toEqual([0.1, 0.1])
    const equal = data('lat,lon,reading\n53.9,-122.70,20\n53.91,-122.71,20')
    const a = analyse(equal, { ...settings, method: 'idw', field: 'reading', classification: 'quantile' })
    expect(a.result.key).toHaveLength(1)
    expect(a.result.key[0].label).toBe('20')
  })
  it('keeps distant sites without readings in view and shows valid sample counts', () => {
    const sparse = data('lat,lon,reading\n53.915,-122.70,20\n53.920,-122.712,20\n53.905,-122.4,')
    const a = analyse(sparse, { ...settings, method: 'hex', distance: 100, field: 'reading', page: 'comparison' })
    const sourceExtent = projectedBounds(sparse).bounds
    expect(a.bounds[2]).toBeGreaterThanOrEqual(sourceExtent[2])
    expect(a.count).toBe(3)
    expect(a.used).toBe(2)
  })
  it('retains the precision of small class breaks and avoids false quantile classes', () => {
    const close = data('lat,lon,reading\n53.9,-122.7,1\n53.91,-122.7,1.0045\n53.92,-122.7,1.01')
    const o = { ...settings, method: 'graduated' as const, field: 'reading', classes: 3 }
    const a = analyse(close, o)
    expect(a.result.key[0].label).not.toBe('< 1')
    expect(new Set(a.result.key.map((k) => k.label)).size).toBe(3)
    const tied = data('lat,lon,reading\n1,1,1\n1,1,1\n1,1,1\n1,1,1\n1,1,2')
    expect(() => analyse(tied, { ...o, classification: 'quantile' })).toThrow('Ties')
  })
  it('preserves pre-existing score columns and does not cover observations with context', () => {
    const values = data(
      'lat,lon,reading,gi_z,gi_neighbors\n53.90,-122.7,1,40,2\n53.91,-122.7,2,41,3\n53.92,-122.7,3,42,4\n53.93,-122.7,4,43,5',
    )
    const a = analyse(
      values,
      { ...settings, method: 'gi-star', distance: 1500, field: 'reading' },
      { ...source, id: 'reference' },
    )
    expect(a.result.kind === 'vector' && a.result.features[0].properties).toMatchObject({
      gi_z: 40,
      gi_neighbors: 2,
      gi_neighbors_: 1,
      gi_z_: expect.any(Number),
    })
    expect(panelLayers(a)).toEqual([a.result, a.context])
  })
  it('rejects invalid coordinates, geometry and under-resolved surfaces before output', () => {
    const invalid = data('lat,lon\n53.91,-122.7')
    invalid.features[0].geometry = { type: 'Point', coordinates: [500000, 5999000] }
    expect(() => analyse(invalid, settings)).toThrow('longitude')
    expect(() => analyse({ ...invalid, features: [] }, settings)).toThrow('filters')
    expect(() => analyse(source, { ...settings, method: 'idw', field: 'reading', distance: 1 })).toThrow('radius')
    expect(() => analyse(source, { ...settings, method: 'gi-star', field: 'reading', distance: 1 })).toThrow(
      'local comparisons',
    )
  })
  it('round trips a template without geometry and validates fields, enums and bounds at runtime', () => {
    const template = figureTemplate({ ...settings, method: 'kde', distance: 150 })
    expect(template).not.toContain('features')
    expect(readTemplate(template, source).distance).toBe(150)
    for (const invalid of [
      { field: 'oops' },
      { distance: NaN },
      { title: ' ' },
      { page: '__proto__' },
      { method: 'gi-star' },
      { classes: 100 },
      { path: 'remote' },
    ]) {
      expect(() => readOptions(invalid, source)).toThrow()
    }
  })
})

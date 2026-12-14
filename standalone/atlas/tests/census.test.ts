import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepareAtlas, prepareComparison, selectedIndices, withDatasets, format, type AtlasData } from '../src/model'
import { layoutFor } from '../src/layout'
import { legendProps } from '../src/drawing'
const data = JSON.parse(readFileSync(new URL('../src/pg.generated.json', import.meta.url), 'utf8')) as AtlasData
const model = prepareAtlas(data)
test('legends follow the map domain and palette across compact, grid and focused maps', () => {
  for (const metric of model.metrics) {
    const legend = legendProps(metric, false, false)
    assert.equal(legend.colors, metric.ramp)
    assert.equal(legend.minLabel, format(metric, metric.lo, true))
    assert.equal(legend.maxLabel, format(metric, metric.hi, true))
    assert.equal(legend.overlaySize, 'md')
    assert.deepEqual(legendProps(metric, false, true), { ...legend, overlaySize: 'sm' })
    assert.deepEqual(legendProps(metric, true, true), { ...legend, overlaySize: 'lg' })
  }
  const income = legendProps(model.metrics[0], false, true)
  assert.equal(income.minLabel, '$45k')
  assert.equal(income.maxLabel, '$145k')
  assert.equal(income.description, 'Household income colour scale from $45,000 to $145,000')
  assert.equal(legendProps(model.metrics[1], false, true).minLabel, '0%')
})
test('Prince George population and an independently checked DA match the 2021 profile', () => {
  assert.equal(model.metrics.length, 40)
  assert.equal(model.tracts.length, 135)
  assert.equal(
    model.tracts.reduce((sum, a) => sum + a.values[16]!, 0),
    76708,
  )
  const start = model.findTract(model.startPoint)!
  assert.equal(start.id, '59530053')
  assert.deepEqual(start.values.slice(0, 4), [65000, 14.5, 38.9, 3093.5])
  assert.equal(start.values[16], 503)
  assert.equal(model.tracts.filter((a) => a.values[0] === null).length, 4)
  assert.equal(format(model.metrics[0], null), 'N/A')
  for (const [name, x, y] of model.places) assert.ok(model.findTract(model.project(x, y)), name)
  for (const a of model.tracts)
    a.values.forEach((v, i) => {
      if (v != null && model.metrics[i].unit === 'percent') assert.ok(v >= 0 && v <= 100)
    })
})
test('Reject mismatched columns, duplicate shapes, bad projections, and invalid project defaults', () => {
  const first = data.features[0]
  for (const invalid of [
    { features: [{ ...first, values: [] }] },
    { features: [first, first] },
    { projection: [0, 0, 0, 1] },
    { initial: ['age', 'age'] },
  ])
    assert.throws(() => prepareAtlas({ ...data, ...invalid } as AtlasData))
})
test('Bookmarks preserve order, unrelated parameters and project defaults', () => {
  assert.deepEqual(prepareComparison(data, 'population,age').selection, [16, 2])
  for (const ids of [[], ['invalid'], ['age', 'age'], data.metrics.slice(0, 17).map((m) => m.id)]) {
    assert.throws(() => selectedIndices(data.metrics, ids))
    assert.deepEqual(prepareComparison(data, ids.join(',')).selection, model.defaults)
  }
  const original = new URLSearchParams('collection=local')
  const params = withDatasets(original, ['age', 'income'], model.initial)
  assert.equal(params.get('datasets'), 'age,income')
  assert.equal(withDatasets(params, model.initial, model.initial).toString(), original.toString())
})
test('All 1 through 16 map selections fit, including partial pages and single map focus', () => {
  for (let n = 1; n <= 16; n++)
    for (const size of [1, 2, 4])
      for (const portrait of [false, true]) {
        const seen: number[] = []
        for (let i = 0; i < n; i += size * size) {
          const { start, count, rows, cols, page, pages } = layoutFor(n, size, i, null, portrait)
          assert.ok(rows <= size && cols <= size && rows * cols >= count && page < pages)
          for (let j = 0; j < count; j++) seen.push(start + j)
        }
        assert.deepEqual(
          seen,
          Array.from({ length: n }, (_, i) => i),
        )
        const focused = layoutFor(n, size, 0, n - 1, portrait)
        assert.equal(focused.start, n - 1)
        assert.equal(focused.count, 1)
      }
})

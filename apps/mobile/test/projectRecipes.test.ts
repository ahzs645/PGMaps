import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { sceneLayers } from '@/lib/mapApps/projectScene'
import { labLevels, regions } from '@/lib/mapApps/boundaries'
import {
  compileCustomFormula,
  parseFilterValue,
  pointFilters,
  pointFilterDraft,
  pointOperations,
  recipeSources,
  slugifyMetricId,
} from '@/maps/scorebuilder/lib/customRecipes'
import { CENSUS_COMPOSER_PRESETS, censusPresetToMetricRecipe } from '@/maps/scorebuilder/lib/censusComposer'
import {
  computePointMetricRecipe,
  pointRecordsFromFeatureCollection,
  type MetricRecipe,
} from '@/maps/scorebuilder/lib/metricRecipes'
import { reader } from '../src/maps/source'
import { labDefaults, calculateLab, prepareLab, labWebLink, readLabSelection, labLinkDetails } from '../src/maps/labs'
import { modelExport } from '../src/projects/modelAnalysis'
import { indexReportData } from '../src/projects/labExport'
import { withStudyFactors } from '../src/projects/presets'
import { projectBook } from '../src/projects/book'
import { alternateSystems, selectSystem, transferStudy } from '../src/projects/boundaryChoices'
import { boundaryBook } from '../src/projects/useProjectStudy'
import { editRecipe } from '../src/projects/recipeColumns'
import { pointValues, censusValues } from '../src/projects/recipeInputs'
import { factorMap, modelFor, baseEdits, computeScores, modelTerms, validEdits } from '../src/projects/model'
import { projectStudy, acceptsStudy, boundaryRegion } from '../src/projects/projectStudy'

const data = (path: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        '../../../vendor/bcdatamapper/datascrapers/' +
          path.replace('/data/census/', 'census/output/').replace('/data/walkability/', 'walkability/output/'),
        import.meta.url,
      ),
      'utf8',
    ),
  )
const input = modelFor('score-example-livability-da')!
const formula: MetricRecipe = {
  id: 'local_test',
  label: 'Local test',
  source: 'custom',
  operation: 'derivedExpression',
  direction: 'higherIsWorse',
  proxyLevel: 'experimental',
  format: 'index',
  expression: 'populationDensity + 1',
}
it('adds, edits and removes formulas, resolves ID collisions and prevents breaking dependent formulas', () => {
  const edits = editRecipe(input, baseEdits, { recipe: formula })
  expect(acceptsStudy(input, edits)).toBe(true)
  const study = projectStudy(input, undefined, undefined, edits.recipes)
  expect(study.rows[0].metrics.local_test).toBe(input.rows[0].metrics.populationDensity + 1)
  expect(modelTerms(study, edits).at(-1)?.weight).toBe(-35)
  expect(computeScores(study, edits).map((r) => r.score)).not.toEqual(computeScores(input).map((r) => r.score))
  const next = editRecipe(input, edits, { recipe: { ...formula, expression: 'local_test * 2' } })
  expect(next.recipes?.[1].recipe.id).toBe('local_test_2')
  expect(() => editRecipe(input, next, undefined, formula.id)).toThrow(/Unknown variable/)
  const change = editRecipe(input, next, { recipe: { ...formula, expression: 'populationDensity + 7' } }, formula.id)
  const updated = projectStudy(input, undefined, undefined, change.recipes)
  expect(updated.rows[0].metrics.local_test_2).toBe(2 * (input.rows[0].metrics.populationDensity + 7))
  expect(editRecipe(input, edits, undefined, formula.id)).toEqual(baseEdits)
  expect(input.rows[0].metrics.local_test).toBeUndefined()
})
it('allows arithmetic and named functions and rejects unsupported names, operations and stale columns', () => {
  expect(compileCustomFormula({ ...formula, expression: '(max(x,2) ** 2) % 5' }, ['x']).evaluate({ x: 3 })).toBe(4)
  expect(compileCustomFormula({ ...formula, expression: 'x / 0' }, ['x']).evaluate({ x: 1 })).toBeNull()
  for (const expression of ['unknown + 1', 'local_test', 'populationDensity / 0', '2+2', 'window.foo()', 'x;foo', '('])
    expect(() => editRecipe(input, baseEdits, { recipe: { ...formula, expression } })).toThrow()
  for (const id of ['__proto__', 'constructor', 'populationDensity'])
    expect(validEdits({ weights: {}, recipes: [{ recipe: { ...formula, id } }] })).toBe(false)
  const recipe: MetricRecipe = { ...formula, source: 'user.field', operation: 'pointDensityInPolygon' }
  expect(acceptsStudy(input, { weights: {}, recipes: [{ recipe, values: { incomplete: 1 } }] })).toBe(false)
})
it('adds formula dependencies even if they have no direct weight, and assigns valid numeric labels', () => {
  expect(slugifyMetricId('2021 Count')).toBe('m_2021_count')
  expect(recipeSources([{ ...formula, expression: 'crimeDensity + 1' }])).toContain('crime')
  expect(recipeSources([{ ...formula, source: 'restaurants', operation: 'pointCountInPolygon' }])).toEqual([
    'restaurants',
  ])
})
it.each(labLevels)('round-trips formula-only links and never exposes imported aggregates on %s', (level) => {
  const lab = prepareLab(level, 'index', data(regions[level].file).features)
  const recipe = { ...formula, expression: 'mean(parkDensity,parkAreaRatio)+1' }
  const edits = editRecipe(lab.model, baseEdits, { recipe })
  const selected = { ...labDefaults, edits }
  expect(labLinkDetails(lab, selected).label).toBe('Share recipe link')
  const link = new URL(labWebLink('https://example.test/score-builder', lab, selected))
  const read = readLabSelection(lab, link.searchParams)!
  expect(read.edits.recipes).toEqual([{ recipe }])
  expect(calculateLab(lab, read).ranking.map((r) => r.score)).toEqual(
    calculateLab(lab, selected).ranking.map((r) => r.score),
  )
  const changed = editRecipe(lab.model, edits, {
    recipe: { ...formula, id: 'secret', label: 'Joined count', source: 'user.field', operation: 'pointCountInPolygon' },
    values: Object.fromEntries(lab.model.rows.map((r) => [r.region.id, 12345])),
  })
  const privateUrl = labWebLink(link.toString(), lab, { ...selected, edits: changed })
  expect(privateUrl).not.toMatch(/secret|12345|recipes=/)
  expect(labLinkDetails(lab, { ...selected, edits: changed }).label).toBe('Share starting model link')
  const model = projectStudy(lab.model, undefined, undefined, changed.recipes)
  const scores = computeScores(model, changed)
  const csv = modelExport('csv', model, changed, scores, lab.captured, lab.spatial)
  expect(csv.name).toContain(lab.captured)
  expect(csv.data).toContain('Joined count')
  expect(csv.data).toContain('12345')
  const geo = JSON.parse(modelExport('geojson', model, changed, scores, lab.captured, lab.spatial).data)
  expect(geo.inputSnapshot).toBe(lab.captured)
  expect(geo.features[0].properties.secret).toBe(12345)
  expect(indexReportData(model, changed, scores, lab.captured).description).toContain('local area values')
  link.searchParams.set('recipes', encodeURIComponent(JSON.stringify([{ ...recipe, expression: 'unknown + 1' }])))
  expect(readLabSelection(lab, link.searchParams)).toBeUndefined()
})
it('uses the complete Census code and actual tables and rejects missing vectors and non-census systems', async () => {
  const source = { ...reader(new AbortController().signal), json: async <T>(path: string) => data(path) as T }
  const recipe = censusPresetToMetricRecipe(CENSUS_COMPOSER_PRESETS[0])
  const values = await censusValues(recipe, input, source)
  expect(Object.values(values).some((v) => v > 0 && v < 1)).toBe(true)
  const edit = editRecipe(input, baseEdits, { recipe, values })
  expect(acceptsStudy(input, edit)).toBe(true)
  await expect(censusValues(recipe, modelFor('score-example-lha-monitoring-comparison')!, source)).rejects.toThrow(
    /census/i,
  )
  await expect(
    censusValues({ ...recipe, censusNumerator: { category: 'age', vector: 'missing' } }, input, source),
  ).rejects.toThrow(/unavailable/)
})
it('uses the same spatial tests as web for all five point operations, including radius beyond polygon bounds', async () => {
  const region = boundaryRegion(input.rows[0].region, {
    type: 'Polygon',
    coordinates: [
      [
        [-123.01, 54],
        [-123, 54],
        [-123, 54.01],
        [-123.01, 54.01],
        [-123.01, 54],
      ],
    ],
  })!
  const fc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [-123.005, -122.996, -123.004].map((longitude, i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, 54.005] },
      properties: { group: 'shop', cost: i + 2 },
    })),
  }
  for (const operation of pointOperations) {
    const recipe: MetricRecipe = {
      ...formula,
      source: 'user.field',
      operation: operation.value,
      radiusMeters: 2000,
      propertyField: 'cost',
      filters: [{ field: 'group', operator: 'in', value: parseFilterValue('shop,park', 'in') }],
    }
    const result = await pointValues(recipe, [region], fc, new AbortController().signal)
    expect(result?.values[region.id]).toBe(
      computePointMetricRecipe(recipe, [region], pointRecordsFromFeatureCollection(fc))[0].value,
    )
    if (operation.value === 'countWithinCentroidRadius') expect(result?.values[region.id]).toBe(3)
  }
})
it('round-trips multiple typed filters and applies every condition to the same point', async () => {
  const filters = pointFilters([
    pointFilterDraft(),
    { field: ' group ', operator: 'in', value: 'shop,park' },
    { field: 'open', operator: 'equals', value: 'true' },
    { field: 'cost', operator: 'notIn', value: '5, 6' },
    { field: 'name', operator: 'exists', value: 'ignored' },
    { field: 'cost', operator: 'notEquals', value: '4' },
  ])!
  expect(filters).toHaveLength(5)
  expect(pointFilters(filters.map(pointFilterDraft))).toEqual(filters)
  const lab = prepareLab('communityPolygon', 'index', data(regions.communityPolygon.file).features)
  const region = boundaryRegion(lab.model.rows[0].region, {
    type: 'Polygon',
    coordinates: [
      [
        [-124, 52],
        [-122, 52],
        [-122, 54],
        [-124, 54],
        [-124, 52],
      ],
    ],
  })!
  const recipe: MetricRecipe = { ...formula, operation: 'pointCountInPolygon', source: 'user.field', filters }
  const points: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [1, 2, 3, 4, 5, 6].map((cost) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-123, 53] },
      properties: { group: 'shop', open: cost !== 2, cost, name: cost === 3 ? null : 'Outlet' },
    })),
  }
  const result = await pointValues(recipe, [region], points, new AbortController().signal)
  expect(result?.values[region.id]).toBe(1)
})
it('renders custom percentages and density using the recipe on the selected area', () => {
  const lab = prepareLab('communityPolygon', 'index', data(regions.communityPolygon.file).features)
  let edits = editRecipe(lab.model, baseEdits, {
    recipe: { ...formula, label: 'Public space', expression: 'parkAreaRatio', format: 'percent' },
  })
  edits = editRecipe(lab.model, edits, {
    recipe: { ...formula, label: 'Parks', expression: 'parkDensity', format: 'density' },
  })
  const place = calculateLab(lab, { ...labDefaults, edits, sparse: true }).places.find((p) =>
    p.detail?.some((line) => line.startsWith('Public space')),
  )
  expect(place?.detail).toEqual(
    expect.arrayContaining([expect.stringMatching(/^Public space .*%$/), expect.stringMatching(/^Parks .*km²$/)]),
  )
})
it('uses complete captured systems, carrying compatible weights only and restoring the original book', () => {
  const raw = JSON.parse(
    readFileSync(
      new URL('../../../public/data/projects/scorebuilder/example-livability-da.json', import.meta.url),
      'utf8',
    ),
  )
  const book = projectBook(raw)!
  const systems = alternateSystems(input)
  expect(systems.map((s) => s.level)).toEqual(
    expect.arrayContaining([
      'ct',
      'healthAuthority',
      'communityPolygon',
      'elementarySchoolCatchment',
      'bcDaSimplified',
    ]),
  )
  const edit = editRecipe(input, baseEdits, { recipe: formula })
  const modified = projectStudy(input, undefined, undefined, edit.recipes)
  const display = withStudyFactors(book, modified)
  expect(display.views?.at(-1)?.ids).toEqual(['factor-local_test'])
  expect(display.workspace.layers.at(-1)?.id).toBe('factor-local_test')
  expect(book.workspace.layers.some((layer) => layer.id === 'factor-local_test')).toBe(false)
  for (const [format, expression, units] of [
    ['density', 'populationDensity', 'km²'],
    ['percent', 'parkAreaRatio', '%'],
  ] as const) {
    const updated = editRecipe(input, baseEdits, { recipe: { ...formula, format, expression } })
    const draft = projectStudy(input, undefined, undefined, updated.recipes)
    const shown = withStudyFactors(book, draft)
    const style = sceneLayers(shown, shown.scenes[0], shown.views!.at(-1)!.ids)[0]
    const painted = factorMap(draft, { style, source: data(regions.da.file) })
    expect(painted.legend?.[0].label).toContain(units)
    expect(painted.source?.features[0].properties?.factorValue).toContain(units)
  }
  const ct = selectSystem(input, modified, 'ct', edit)
  expect(ct.transferred).toBe(true)
  expect(acceptsStudy(ct.target, ct.next)).toBe(true)
  expect(ct.next.recipes).toEqual(edit.recipes)
  expect(transferStudy(input, input, ct.target, { ...baseEdits, points: { anything: 1 } })).toBeUndefined()
  for (const { level } of systems) {
    const { next, target } = selectSystem(input, input, level, baseEdits)
    const changed = boundaryBook(book, next.boundary)!
    expect(changed.model?.rows[0].region.level).toBe(level)
    expect(changed.workspace.layers[0].data).not.toBe(book.workspace.layers[0].data)
    expect(acceptsStudy(target, next)).toBe(true)
    expect(computeScores(target, next).every((r) => Number.isFinite(r.score))).toBe(true)
  }
  expect(boundaryBook(book)).toBe(book)
  expect(boundaryBook(book, 'missing')).toBeUndefined()
}, 30000)

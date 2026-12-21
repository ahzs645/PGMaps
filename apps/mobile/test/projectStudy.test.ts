import { monitorLegend } from '@/maps/scorebuilder/lib/indexMonitors'
import { foodRiskLegend, foodRiskPoints } from '@/maps/scorebuilder/lib/foodRiskPoints'
import { storySections } from '../src/projects/legend'
import { projectFrame } from '../src/projects/projectFrame'
import { readFileSync } from 'node:fs'
import { sceneLayers } from '@/lib/mapApps/projectScene'
import { projectBook } from '../src/projects/book'
import { SceneSources } from '../src/projects/sources'
import { reader } from '../src/maps/source'
import { expect, it } from 'vitest'
import { scoreProjectRegions } from '@/maps/scorebuilder/lib/scoreProjectRegions'
import {
  PERTURBATION_TRIALS,
  REFERENCE_PRESET,
  perturbedTrialWeights,
  rankedWithAudit,
  rankedWithConfidence,
  rankForTrials,
  stressTestRegions,
  type RankRegions,
} from '@/maps/scorebuilder/lib/scoreTrials'
import { scoredRegionsCsv } from '@/maps/scorebuilder/lib/scoredRows'
import { visibleRankings } from '@/maps/scorebuilder/lib/visibleRankings'
import { airTermVisible } from '../src/projects/indexPoints'
import {
  modelFor,
  baseEdits,
  computeScores,
  inputsDate,
  validEdits,
  modelInput,
  modelTerms,
} from '../src/projects/model'
import {
  projectStudy,
  layerBoundaries,
  countMetric,
  acceptsStudy,
  importPointCounts,
  studyInView,
} from '../src/projects/projectStudy'
import { analyseModel, modelExport } from '../src/projects/modelAnalysis'
import type { PaintedLayer } from '../src/projects/sources'

const all = modelFor('park-access-equity')!
const study = all.rows.slice(0, 10).map(({ region }) => region.id)
const model = projectStudy(all, study)
const signal = () => new AbortController().signal
const noWait = async () => {}

// Deliberately order polygons opposite the score rows. Matching is by area code, never by index.
const features = study
  .map((id, x) => ({
    type: 'Feature',
    properties: { code: id.split(':').at(-1) },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, 0],
          [x + 1, 0],
          [x + 1, 1],
          [x, 1],
          [x, 0],
        ],
      ],
    },
  }))
  .reverse()
const makeLayer = (polygons = features) =>
  ({
    source: { type: 'FeatureCollection', features: polygons },
    style: { layer: { idProperty: 'code' } },
  }) as unknown as PaintedLayer
const layer = makeLayer()

it('recomputes inputs within the selected universe and only offers captured factors', () => {
  expect(projectStudy(all)).toBe(all)
  expect(model.rows.map((r) => r.region.id)).toEqual(study)
  expect(model.metricRanges).not.toEqual(all.metricRanges)
  const added = modelTerms(all, baseEdits).find((t) => !t.weight)
  expect(added).toBeDefined()
  const edits = { additive: true, weights: { [added!.key]: 80 } }
  expect(computeScores(model, edits).map((r) => r.score)).not.toEqual(
    computeScores(model, { ...edits, weights: {} }).map((r) => r.score),
  )
  expect(computeScores(all).map((r) => [r.region.id, r.score])).toEqual(all.reference)
  expect(studyInView(model, layer, [0.1, 0.1, 1.9, 0.9])).toEqual(study.slice(0, 2))
  expect(() => layerBoundaries(model, makeLayer(features.slice(1)))).toThrow(/no longer match/)
  expect(() => layerBoundaries(model, makeLayer([...features, features[0]]))).toThrow(/Duplicate/)
})

it('restores saved edits only for complete, matching input snapshots', () => {
  const edits = { ...baseEdits, study, captured: inputsDate() }
  expect(acceptsStudy(all, edits)).toBe(true)
  expect(acceptsStudy(all, { ...edits, captured: '1990-01-01' })).toBe(false)
  expect(acceptsStudy(all, { ...edits, weights: { notCaptured: 10 } })).toBe(false)
  expect(acceptsStudy(all, { ...edits, study: ['other', ...study] })).toBe(false)
  expect(validEdits({ ...edits, study: [study[0], study[0]] })).toBe(false)
  expect(validEdits({ ...edits, study: [study[0]] })).toBe(false)
  expect(validEdits({ ...edits, points: { [study[0]]: -1 } })).toBe(false)
  expect(acceptsStudy(all, { ...edits, points: { [study[0]]: 1 } })).toBe(false)
})

it('uses the browser point recipe, keeps area totals only, and exports the recomputed ranks and polygons', async () => {
  const points = [
    [0.123, 0.4],
    [0.6, 0.7],
    [1.1, 0.8],
  ]
  const geo = {
    type: 'FeatureCollection',
    features: points.map((coordinates) => ({
      type: 'Feature',
      properties: { label: 'private' },
      geometry: { type: 'Point', coordinates },
    })),
  }
  const csv = ['lon,lat,label', ...points.map((p) => p.join(',') + ',private'), '1.2,,skip'].join('\n')
  const parsed = await importPointCounts(model, layer, csv, 'samples.csv', signal())
  expect(parsed?.matched).toBe(2)
  expect(parsed?.warnings[0]).toMatch(/1 rows/)
  const { counts } = parsed!
  expect(Object.values(counts)).toEqual([2, 1, ...study.slice(2).map(() => 0)])
  expect((await importPointCounts(model, layer, JSON.stringify(geo), 'samples.geojson', signal()))?.counts).toEqual(
    counts,
  )
  expect((await importPointCounts(model, layer, csv.replaceAll(',', '\t'), 'samples.tsv', signal()))?.counts).toEqual(
    counts,
  )
  const key = countMetric.key
  const edits = { study, points: counts, additive: true, weights: { [key]: 100 } }
  expect(acceptsStudy(model, edits)).toBe(true)
  const custom = projectStudy(model, undefined, counts)
  expect(modelTerms(custom, edits).at(-1)?.share).toBeGreaterThan(0)
  const scores = computeScores(custom, edits)
  expect(scores.map((r) => r.score)).not.toEqual(
    computeScores(model, { additive: true, weights: {} }).map((r) => r.score),
  )
  expect(model.rows[0].metrics[key]).toBeUndefined()
  const regions = layerBoundaries(custom, layer)
  const { name, data } = modelExport('geojson', custom, edits, scores, inputsDate(), regions)
  expect(name).toContain(inputsDate())
  expect(data).not.toContain('private')
  expect(data).not.toContain('0.123')
  const exported = JSON.parse(data).features
  expect(exported).toHaveLength(study.length)
  const first = exported.find((f: GeoJSON.Feature) => f.properties?.code === study[0].split(':').at(-1))
  expect(first.properties[key]).toBe(2)
  expect(first.geometry).toEqual(features.at(-1)?.geometry)
  expect(first.properties.comparisonUniverse).toContain('Custom study area')
  expect(first.properties.areaKm2).toBeGreaterThan(0)
  expect(modelExport('csv', custom, edits, scores, inputsDate(), regions).data).toContain(countMetric.label)
  expect(() => modelExport('geojson', custom, edits, scores, inputsDate(), [])).toThrow(/Load/)
  await expect(importPointCounts(model, layer, 'lat,lon\n10,50', 'a.csv', signal())).rejects.toThrow(/No points/)
})

it('matches browser sensitivity, reference audit and ranked CSV exactly', async () => {
  const edits = { additive: true, weights: { populationDensity: 15 } }
  const input = modelInput(model, edits)
  const results = visibleRankings(computeScores(model, edits))
  const steps: number[] = []
  const analysis = await analyseModel(model, edits, results, signal(), (n, total) => steps.push(total - n), noWait)
  expect(steps.at(-1)).toBe(0)
  expect(steps.length).toBeGreaterThan(PERTURBATION_TRIALS + 3)
  const settings = { ...input.settings, sensitivity: true }
  const { weights, metrics } = input
  const rank: RankRegions = (w, method = settings) => rankForTrials({ ...input, weights: w, settings: method })
  const trials = perturbedTrialWeights(weights, metrics).map((w) => rank(w))
  const rankedRegions = rankedWithAudit(results, scoreProjectRegions({ ...input, weights: REFERENCE_PRESET.weights }))
  const scored = rankedWithConfidence(
    rankedRegions,
    stressTestRegions({ rankedRegions, trials, weights, settings, metrics, rank }),
  )
  expect(analysis!.scoredRegions).toEqual(scored)
  const web = scoredRegionsCsv(scored, {
    metrics: metrics.filter((m) => weights[m.key]),
    aggregation: settings.aggregation,
    includeScores: true,
    filenameStem: 'results',
  })
  expect(modelExport('csv', model, edits, results, inputsDate(), [], analysis).data).toBe(web)
})

it('stops a superseded sensitivity run and interrupted file import', async () => {
  const task = new AbortController()
  const calls: number[] = []
  const result = await analyseModel(
    model,
    baseEdits,
    computeScores(model),
    task.signal,
    (n) => {
      calls.push(n)
      if (n === 2) task.abort()
    },
    noWait,
  )
  expect(result).toBeUndefined()
  expect(calls).toEqual([0, 1, 2])
  expect(await importPointCounts(model, layer, 'lat,lon\n0.5,0.3', 'a.csv', task.signal)).toBeUndefined()
})

it('removes monitors from the map when the last air input is muted', () => {
  const air = modelFor('score-example-low-cost-sensor-deployment-da')!
  expect(airTermVisible(air, baseEdits)).toBe(true)
  const weights = Object.fromEntries(air.definitions.filter((m) => m.category === 'airQuality').map((m) => [m.key, 0]))
  expect(airTermVisible(air, { weights })).toBe(false)
})

it('joins the actual project polygons, changes the study and exports every captured Lab', async () => {
  const local = (path: string) =>
    JSON.parse(
      readFileSync(
        new URL(
          '../../../public' +
            path
              .replace('/data/census/', '/../vendor/bcdatamapper/datascrapers/census/output/')
              .replace('/data/walkability/', '/../vendor/bcdatamapper/datascrapers/walkability/output/'),
          import.meta.url,
        ),
        'utf8',
      ),
    )
  const source = { ...reader(signal()), json: async <T>(path: string) => local(path) as T }
  let labs = 0,
    areas = 0
  for (const { file } of local('/data/projects/index.json').projects) {
    const pkg = local('/data/projects/' + file)
    if (!pkg.lab) continue
    const book = projectBook(pkg)!
    const full = book.model!
    const style = sceneLayers(book, book.scenes[0], ['indexScore'])
    const [base] = await new SceneSources(book).load(source, style)
    const boundaries = layerBoundaries(full, base)
    expect(boundaries.length, pkg.slug).toBe(full.rows.length)
    expect(
      boundaries.every((r) => r.areaKm2 > 0),
      pkg.slug,
    ).toBe(true)
    const ids = boundaries.slice(0, Math.min(8, boundaries.length - 1)).map((r) => r.id)
    const edits = { weights: {}, study: ids }
    expect(acceptsStudy(full, edits), pkg.slug).toBe(true)
    const selected = projectStudy(full, ids)
    const scores = computeScores(selected, edits)
    expect(scores.length, pkg.slug).toBe(ids.length)
    const analysis = await analyseModel(selected, edits, scores, signal(), () => {}, noWait)
    expect(
      analysis?.scoredRegions.every((r) => Number.isFinite(r.score) && r.rankInterval[1] <= ids.length),
      pkg.slug,
    ).toBe(true)
    const output = modelExport('geojson', selected, edits, scores, inputsDate(), boundaries, analysis)
    expect(JSON.parse(output.data).features.length, pkg.slug).toBe(ids.length)
    labs++
    areas += full.rows.length
  }
  console.log({ labs, areas })
  expect(labs).toBeGreaterThan(0)
}, 30000)

it('uses the web point legends only while those features are drawn', () => {
  const food = foodRiskPoints([{ name: 'Example', latitude: 53.9, longitude: -122.7, current_hazard_rating: 'Low' }])
  for (const [file, key, legend] of [
    ['example-low-cost-sensor-deployment-da', 'air-monitors', monitorLegend],
    ['example-food-access-da', 'food-facilities', foodRiskLegend(food.counts)],
  ] as const) {
    const path = new URL('../../../public/data/projects/scorebuilder/' + file + '.json', import.meta.url)
    const book = projectBook(JSON.parse(readFileSync(path, 'utf8')))!
    const chapter = book.scenes[0]
    const [style] = sceneLayers(book, chapter, [key])
    const results = computeScores(book.model!)
    const frame = (source: GeoJSON.FeatureCollection) => projectFrame(book, chapter, [{ style, source }], results)
    expect(storySections(frame(food.collection))[0]).toMatchObject({ title: legend.title, entries: legend.entries })
    expect(storySections(frame({ type: 'FeatureCollection', features: [] }))).toEqual([])
  }
})

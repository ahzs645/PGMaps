import { readFileSync } from 'node:fs'
import { it, expect } from 'vitest'
import { exampleCatalogue } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { scoreProjectRegions } from '@/maps/scorebuilder/lib/scoreProjectRegions'
import { visibleRankings } from '@/maps/scorebuilder/lib/visibleRankings'
import { MINIMUM_DATA_COVERAGE } from '@/maps/scorebuilder/types'
import { filteredPlaces } from '@/lib/mapApps/places'
import { exampleLayer, orderProjects, projects } from '../src/maps/projects'
import { reader } from '../src/maps/source'
import { projectBook } from '../src/projects/book'
import { baseEdits, computeScores, modelFor, modelTerms, scoreMap } from '../src/projects/model'

const dir = new URL('../../../public/data/projects/', import.meta.url)
const json = (file: string) => JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
// Give each model its own comparison and deadline as the project catalogue grows.
const scoredFiles = (json('index.json').projects as { file: string }[])
  .map(({ file }) => file)
  .filter((file) => json(file).lab)
it('includes projects with web preview scores', () => {
  expect(scoredFiles.length).toBeGreaterThan(0)
})
it.each(scoredFiles)(
  'recalculates %s against the region scores captured from the web preview',
  (file) => {
    const p = json(file)
    const m = projectBook(p)!.model!
    expect(m, p.slug).toBeDefined()
    const terms = modelTerms(m, baseEdits)
    expect(terms.map((t) => t.key)).toEqual(m.factors.map((f) => f.key))
    for (const t of terms) {
      expect(t.share).toBeGreaterThanOrEqual(0)
      expect(t.share).toBeLessThanOrEqual(100)
      if (!t.effect.usesWeight) expect(t.share).toBe(0)
    }
    const result = computeScores(m)
    expect(
      result.map((s) => [s.region.id, s.score]),
      p.slug,
    ).toEqual(m.reference)
    const visible = visibleRankings(result)
    expect(visible.length, p.slug).toBeGreaterThan(0)
    expect(visible.map((r) => r.rank)).toEqual(visible.map((_, i) => i + 1))
    expect(visible.every((r) => r.dataCoverageScore >= MINIMUM_DATA_COVERAGE)).toBe(true)
    expect(visibleRankings(result, false).length).toBe(m.rows.length)
    const { rows, settings, paletteProfile, metricRanges, metricValueLists } = m
    const edits = { weights: { [m.factors[0].key]: 0 } }
    if (Object.values(m.weights).filter(Boolean).length === 1) {
      expect(() => computeScores(m, edits), p.slug).toThrow(/weight/)
    } else {
      const web = scoreProjectRegions({
        rows,
        settings,
        paletteProfile,
        metricRanges,
        metricValueLists,
        weights: { ...m.weights, ...edits.weights },
      })
      const ranking = (scores: typeof result) =>
        visibleRankings(scores).map(({ region, rank, score }) => [region.id, rank, score])
      expect(ranking(computeScores(m, edits)), p.slug).toEqual(ranking(web))
    }
    expect(
      computeScores(m).map((s) => [s.region.id, s.score]),
      p.slug,
    ).toEqual(m.reference)
  },
  30000,
)
it('updates rankings and feature details on edits, and restores the published model without mutation', () => {
  const m = modelFor('heat-shade-priority')!
  const a = computeScores(m)
  const b = computeScores(m, { weights: { shadeGap: 0, populationDensity: 95 }, additive: true })
  expect(b.map((r) => r.score)).not.toEqual(a.map((r) => r.score))
  expect(computeScores(m).map((r) => r.score)).toEqual(a.map((r) => r.score))
  expect(() => computeScores(m, { weights: Object.fromEntries(m.factors.map((f) => [f.key, 0])) })).toThrow(/weight/)
  const fc = scoreMap(
    b,
    {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [0, 0] },
          properties: { id: b[0].region.id.split(':').at(-1) },
        },
      ],
    },
    'id',
    m,
  )
  expect(Object.values(fc.readings)[0].score).toBe(b[0].score)
})

it('opens all web examples from the project catalogue and prioritizes a title over incidental matches', async () => {
  const data = await projects({ ...reader(new AbortController().signal), json: async () => json('index.json') })
  const examples = data.places.filter((p) => p.layer === exampleLayer)
  expect(examples.map((p) => p.project).sort()).toEqual(exampleCatalogue.map((item) => item.slug).sort())
  const query = 'community sensor gaps'
  const matches = orderProjects(filteredPlaces(examples, query, []), query)
  expect(matches[0].project).toBe('score-example-low-cost-sensor-deployment-da')
  expect(filteredPlaces(examples, 'air hsda', []).some((p) => p.project === 'score-example-hsda-sensor-coverage')).toBe(
    true,
  )
})

it('renders the web palette and leaves low-coverage polygons unranked', () => {
  const model = modelFor('score-example-low-cost-sensor-deployment-da')!
  const raw = computeScores(model)
  const visible = visibleRankings(raw)
  expect(visible.length).toBeLessThan(raw.length)
  const id = (row: (typeof raw)[number]) => row.region.id.split(':').at(-1)!
  const fc: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: raw.map((row) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [0, 0] },
      properties: { id: id(row) },
    })),
  }
  const painted = scoreMap(visible, fc, 'id', model)
  expect(Object.keys(painted.readings)).toHaveLength(visible.length)
  expect(painted.readings[id(visible[0])].color).toEqual(model.paletteProfile.colors[4])
  expect(painted.legend.at(-1)?.label).toBe('Unranked')
  expect(scoreMap([], fc, 'id', model).legend.map((item) => item.label)).toEqual(['Unranked'])
})

it('separates the direction and magnitude of weights in the equation editor', () => {
  const model = modelFor('score-example-low-cost-sensor-deployment-da')!
  const [published] = modelTerms(model, baseEdits)
  expect(published).toMatchObject({ weight: 15, share: 15, effect: { raises: 1, usesSign: true } })
  const edit = (weight: number) => modelTerms(model, { weights: { [published.key]: weight } })
  expect(edit(-15)[0]).toMatchObject({ share: 15, effect: { raises: -1 } })
  expect(edit(-48)[0]).toMatchObject({ share: 36, effect: { raises: -1 } })
  expect(edit(0)[0].share).toBe(0)
  expect(modelTerms(model, baseEdits)[0]).toEqual(published)
})

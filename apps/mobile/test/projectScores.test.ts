import { readFileSync } from 'node:fs'
import { it, expect } from 'vitest'
import { computeScores, modelFor, scoreMap } from '../src/projects/model'

const dir = new URL('../../../public/data/projects/', import.meta.url)
const json = (file: string) => JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
it('recalculates each project against the region scores captured from the web preview', () => {
  let models = 0,
    n = 0
  for (const { file } of json('index.json').projects) {
    const p = json(file)
    if (!p.lab) continue
    const m = modelFor(p.slug, p.lab)!
    expect(m, p.slug).toBeDefined()
    const result = computeScores(m)
    expect(
      result.map((s) => [s.region.id, s.score]),
      p.slug,
    ).toEqual(m.reference)
    n += result.length
    models++
  }
  console.log({ models, scores: n })
  expect(models).toBeGreaterThan(0)
}, 30000)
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
  )
  expect(Object.values(fc.readings)[0].score).toBe(b[0].score)
})

import { describe, expect, it } from 'vitest'
import { decodeWeightsFromParams } from '@/maps/scorebuilder/constants/params'
import { mapColours } from '@/lib/mapApps/colours'
import { labLevels, regions } from '@/lib/mapApps/boundaries'
import { resultTable } from '@/lib/mapApps/resultTable'
import { calculateLab, labDefaults, labWebLink, prepareLab } from '../src/maps/labs'
import snapshot from '../src/maps/labInputs.generated'
import { validEdits, modelTerms } from '../src/projects/model'

describe.each(labLevels)('Editable Labs on %s', (level) => {
  const features: GeoJSON.Feature[] = snapshot.data[level].density.map(([id]) => ({
    type: 'Feature',
    properties: { [regions[level].id]: id },
    geometry: { type: 'Point', coordinates: [-122.71, 53.92] },
  }))
  it('updates coverage, signed weights, additional factors and normalization without changing the input matrix', () => {
    const input = prepareLab(level, 'index', features)
    const opening = calculateLab(input)
    const edits = { weights: { parkAreaRatio: -30, parkDensity: 0, crimeDensity: 10 }, normal: 'minMax' as const }
    expect(validEdits(edits)).toBe(true)
    expect(modelTerms(input.model, edits).find((t) => t.key === 'crimeDensity')?.weight).toBe(10)
    const selected = { ...labDefaults, edits, sparse: true }
    const edited = calculateLab(input, selected)
    expect(edited.ranking).toHaveLength(features.length)
    expect(edited.places[0].geometry).toBe(features[0].geometry)
    expect(edited.ranking.map((r) => r.score)).not.toEqual(opening.ranking.map((r) => r.score))
    expect(edited.ranking.every((r) => Number.isFinite(r.score) && r.score >= 0 && r.score <= 100)).toBe(true)
    expect(calculateLab(input).ranking.map((r) => r.score)).toEqual(opening.ranking.map((r) => r.score))
    const url = new URL(labWebLink('https://example.test/score-builder?z=11', input, selected))
    expect(url.searchParams.get('norm')).toBe('minMax')
    expect(url.searchParams.get('level')).toBe(level)
    expect(decodeWeightsFromParams(url.searchParams.get('w')!)).toMatchObject(edits.weights)
    expect(url.searchParams.get('ds')).toContain('crime')
  })
  it('replaces the density values, colours, legends and units together', () => {
    const input = prepareLab(level, 'density', features)
    expect(input.density).toContain('overallDensity')
    expect(input.density).toContain('parkDensity')
    const selected = { ...labDefaults, density: 'parkDensity' as const }
    const result = calculateLab(input, selected)
    const colours = mapColours('density', result.places)
    expect(colours.title).toMatch(/park/i)
    expect(colours.unit).toBe('per km²')
    expect(result.places.map((p) => p.facts!.lab!.value).sort()).toEqual(
      input.model.rows.map((p) => p.metrics.parkDensity).sort(),
    )
    expect(labWebLink('https://example.test/density-lab', input, selected)).toContain('dm=parkDensity')
  })
  it('swaps regression axes and exports the same observations, colours and residuals shown on the map', () => {
    const input = prepareLab(level, 'correlate', features)
    const change = { ...labDefaults, x: 'parkAreaRatio' as const, y: 'parkDensity' as const }
    const pair = calculateLab(input, change)
    const other = { ...change, x: change.y, y: change.x, style: 'residual' as const }
    const result = calculateLab(input, other)
    expect(result.correlation!.stats!.pearson).toBeCloseTo(pair.correlation!.stats!.pearson, 12)
    expect(result.correlation!.stats!.spearman).toBeCloseTo(pair.correlation!.stats!.spearman, 12)
    const rows = JSON.parse(JSON.stringify(result.places))
    const colour = mapColours('correlate', rows)
    expect(colour.title).toMatch(/Residual/)
    const table = resultTable(rows, rows, colour)
    expect(table.columns.find((c) => c.id === 'lab-x')?.label).toMatch(/park density/i)
    expect(table.columns.find((c) => c.id === 'lab-y')?.label).toContain('%')
    expect(colour.keys[0].color).toBe(result.places[0].color)
    expect(table.rows[0].cells[1]).toBe(result.places[0].facts?.lab?.residual)
    const url = labWebLink('https://example.test/correlation-lab', input, other)
    expect(url).toContain('cx=parkDensity&cy=parkAreaRatio&cstyle=residual')
  })
})

it('leaves areas without residents out of a rate per resident, and keeps them in the index', () => {
  const features = snapshot.data.communityPolygon.density.map(([id]) => ({
    type: 'Feature' as const,
    properties: { [regions.communityPolygon.id]: id },
    geometry: { type: 'Point' as const, coordinates: [-122.71, 53.92] },
  }))
  const input = prepareLab('communityPolygon', 'correlate', features)
  const empty = input.model.rows.filter((row) => !row.counts.populationSum)
  expect(empty.length).toBeGreaterThan(0)
  const result = calculateLab(input, { ...labDefaults, x: 'parkAreaRatio', y: 'crimePerCapita' })
  expect(result.correlation!.stats!.n).toBe(features.length - empty.length)
  const blank = result.places.filter((place) => place.facts!.lab!.value === null)
  expect(blank).toHaveLength(empty.length)
  expect(blank.every((place) => place.color === undefined)).toBe(true)
  const index = prepareLab('communityPolygon', 'index', features)
  expect(index.model.rows.every((row) => Number.isFinite(row.metrics.crimePerCapita))).toBe(true)
})

it('does not offer a composite whose other datasets the snapshot never read', () => {
  const { available } = prepareLab('communityPolygon', 'index', [])
  expect(available).toContain('parkWalk10Access')
  expect(available).toContain('crimePerCapita')
  for (const key of ['shadeGap', 'serviceAccessComposite', 'parkTransit20Access'] as const)
    expect(available).not.toContain(key)
})

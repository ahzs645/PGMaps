import { describe, expect, it } from 'vitest'
import {
  getScorePaletteProfile,
  SCORE_BUILDER_EXAMPLES,
  SCORE_METRICS,
  SCORE_PALETTE_PROFILES,
  SCORE_PRESETS,
  ZERO_WEIGHTS,
} from '../constants'
import { createInitialScoreBuilderState } from '../hooks/scoreBuilderReducer'
import type { RegionDataCounts, ScoredBoundaryRegion, ScoreMetricWeightMap, ScoreMethodSettings } from '../types'
import {
  buildEquationModel,
  equationGroups,
  equationTerms,
  equationText,
  findEquationTerm,
  overlapFor,
  setGroupWeight,
  termShareText,
  type EquationGroup,
} from './equationModel'
import { getScoreDrivers } from './scoreDrivers'
import { scoreProjectRegions } from './scoreProjectRegions'
import { areaParts, contributionUnit, directedReading } from './termContributions'
import { buildMetricRanges, buildMetricValueLists, type RegionMetricRow } from './scoring'

const base = createInitialScoreBuilderState(new URLSearchParams()).methodSettings
const settingsOf = (own?: Partial<ScoreMethodSettings>): ScoreMethodSettings => ({
  ...base,
  bcEnviroScreenFormula: { ...base.bcEnviroScreenFormula, mode: 'reconstruction' },
  ...own,
})
const RECIPES = [...SCORE_PRESETS, ...SCORE_BUILDER_EXAMPLES].map((recipe) => ({
  key: recipe.key,
  weights: recipe.weights,
  settings: settingsOf(recipe.methodSettings),
}))
const recipe = (key: string) => RECIPES.find((entry) => entry.key === key)!
const modelOf = ({ weights, settings }: { weights: ScoreMetricWeightMap; settings: ScoreMethodSettings }) =>
  buildEquationModel({ metrics: SCORE_METRICS, weights, settings })

/** Areas with a different, repeatable value from 0 to 1 for every metric. */
function areas(count: number): RegionMetricRow[] {
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: count }, (_, index) => ({
    region: { id: `a${index}`, name: `Area ${index}`, source: 'census', level: 'da' } as RegionMetricRow['region'],
    metrics: Object.fromEntries(SCORE_METRICS.map((metric) => [metric.key, 0.01 + 0.98 * next()])),
    counts: new Proxy({} as RegionDataCounts, { get: () => 1 }),
  })) as RegionMetricRow[]
}
const ROWS = areas(40)
const RANGES = buildMetricRanges(ROWS)
const VALUES = buildMetricValueLists(ROWS)
const score = (weights: ScoreMetricWeightMap, settings: ScoreMethodSettings) =>
  scoreProjectRegions({
    rows: ROWS,
    weights,
    settings,
    metricRanges: RANGES,
    metricValueLists: VALUES,
    paletteProfile: SCORE_PALETTE_PROFILES.benefit,
  })

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
const midRank = (value: number, values: number[]) =>
  (values.filter((other) => other < value - 1e-12).length +
    values.filter((other) => Math.abs(other - value) <= 1e-12).length / 2) /
  values.length

/** Each area's score, worked out from nothing but the model's groups, shares and directions. */
function scoresFromModel(weights: ScoreMetricWeightMap, settings: ScoreMethodSettings, scored: ScoredBoundaryRegion[]) {
  const model = modelOf({ weights, settings })
  const groups = equationGroups(model)
  const read = (region: ScoredBoundaryRegion, group: EquationGroup) =>
    group.terms.reduce(
      (sum, term) => sum + term.shareOfGroup! * directedReading(term, region.normalizedMetrics[term.metric.key]),
      0,
    )
  switch (model.layout) {
    case 'sum': {
      const raw = groups.map((group) => scored.map((region) => read(region, group)))
      if (model.method !== 'climateHealthCategories')
        return scored.map((_, at) => 100 * groups.reduce((sum, group, g) => sum + group.share! * raw[g][at], 0))
      const standard = raw.map((values) => {
        const average = mean(values)
        const spread = Math.sqrt(mean(values.map((value) => (value - average) ** 2)))
        return values.map((value) => (value - average) / spread)
      })
      const sums = scored.map((_, at) => groups.reduce((sum, group, g) => sum + group.share! * standard[g][at], 0))
      return sums.map((sum) => 100 * midRank(sum, sums))
    }
    case 'ranked': {
      const ranks = groups.map((group) => {
        const values = scored.map((region) => read(region, group))
        return values.map((value) => midRank(value, values))
      })
      const sums = scored.map((_, at) => groups.reduce((sum, group, g) => sum + group.share! * ranks[g][at], 0))
      return sums.map((sum) => 100 * midRank(sum, sums))
    }
    case 'higherOf':
      return scored.map((region) => {
        const [burden, people] = model.rows
        return 100 * Math.sqrt(read(region, burden.groups[0]) * Math.max(...people.groups.map((g) => read(region, g))))
      })
    case 'product': {
      const factors = model.rows.map((row) => {
        const values = scored.map((region) => row.groups.reduce((sum, g) => sum + g.share! * read(region, g), 0))
        return values.map((value) => value / Math.max(...values))
      })
      return scored.map((_, at) => 100 * factors[0][at] * factors[1][at])
    }
    default:
      return null
  }
}

describe('buildEquationModel', () => {
  it('describes the arithmetic of every recipe: its shares and directions give the scores back', () => {
    let checked = 0
    for (const { key, weights, settings } of RECIPES) {
      const scored = score(weights, settings)
      // Terciles are not a slope, so a recipe with a flag metric cannot be recomputed from a reading.
      if (equationTerms(modelOf({ weights, settings })).some((t) => t.metric.valueBehavior === 'topTertileFlag'))
        continue
      const expected = scoresFromModel(weights, settings, scored)
      if (!expected) continue
      checked += 1
      scored.forEach((region, at) => expect(region.score, `${key} ${region.region.id}`).toBeCloseTo(expected[at], 6))
    }
    expect(checked).toBeGreaterThan(RECIPES.length - 10)
  })

  it('gives the geometric mean the same shares as exponents', () => {
    const { weights } = recipe('greenestNeighbourhoods')
    const settings = settingsOf({ aggregation: 'geometric' })
    const terms = equationTerms(modelOf({ weights, settings }))
    for (const region of score(weights, settings))
      expect(region.score / 100).toBeCloseTo(
        terms.reduce(
          (product, term) =>
            product * Math.max(0.01, directedReading(term, region.normalizedMetrics[term.metric.key])) ** term.share!,
          1,
        ),
        9,
      )
  })

  it('makes every whole add to 100%', () => {
    for (const { key, weights, settings } of RECIPES) {
      const model = modelOf({ weights, settings })
      if (model.layout === 'checklist' || model.layout === 'pair') continue
      for (const row of model.rows)
        for (const whole of new Set(row.groups.map((group) => group.shareOf))) {
          const groups = row.groups.filter((group) => group.shareOf === whole)
          expect(
            groups.reduce((sum, group) => sum + group.share!, 0),
            key,
          ).toBeCloseTo(1)
          expect(
            groups.flatMap((group) => group.terms).reduce((sum, term) => sum + term.share!, 0),
            key,
          ).toBeCloseTo(1)
        }
    }
  })

  it('weighs a climate indicator by its category, not by the flat list of weights', () => {
    const model = modelOf(recipe('climateHeatPg'))
    const heat = findEquationTerm(model, 'climateHealth.tmaxMean')!
    expect(heat.group!.label).toBe('Exposure')
    expect(heat.term.share).toBeCloseTo(0.111, 3)
    expect(heat.term.shareOfGroup).toBe(1)
    const child = findEquationTerm(model, 'climateHealth.under5')!
    expect(termShareText(child.group, child.term)).toBe('43% of sensitivity, 12% of the score')
  })

  it('changes a group weight in the settings it lives in', () => {
    const { weights, settings } = recipe('climateHeatPg')
    const [exposure] = equationGroups(modelOf({ weights, settings }))
    const next = setGroupWeight(settings, exposure.weight!, 0)
    expect(next.climateHealth.categoryWeights.exposure).toBe(0)
    const model = modelOf({ weights, settings: next })
    expect(model.problems).toEqual(['Exposure is not counted, because its own weight is 0.'])
    expect(equationGroups(model)[0].share).toBe(0)
    expect(setGroupWeight(settings, exposure.weight!, 900).climateHealth.categoryWeights.exposure).toBe(100)
  })

  it('names what a recipe leaves out and what it counts twice', () => {
    const access = modelOf(recipe('accessPg15Minute'))
    expect(access.checklist).toMatchObject({ minimumHits: 4, minimumAccess: 0.5, outOf: 5 })
    expect(access.unused.map((term) => term.metric.key).sort()).toEqual([
      'childcareDensity',
      'trailDensity',
      'transitServiceSpan',
      'walkabilityPoiDensity',
    ])
    const relief = modelOf(recipe('heatReliefPriority'))
    expect([...overlapFor(relief, 'shadeGap')!.keys].sort()).toEqual([
      'canopyProxyRatio',
      'cimdComposite',
      'coolingWalk15Access',
    ])
    expect(overlapFor(relief, 'coolingWalk15Access')!.note).toBe('Counted again inside Shade Gap.')
    expect([...overlapFor(relief, 'cimdComposite')!.keys].sort()).toEqual(['cimdSituationalVulnerability', 'shadeGap'])
    expect(overlapFor(relief, 'populationDensity')).toBeNull()
  })

  it('says when a missing part makes every area score 0', () => {
    const settings = settingsOf({ aggregation: 'cumulativeBurden' })
    const model = modelOf({ weights: { ...ZERO_WEIGHTS, populationDensity: 10 }, settings })
    expect(model.problems).toEqual(['Every area scores 0 until the recipe has a burden metric.'])
    expect(score({ ...ZERO_WEIGHTS, populationDensity: 10 }, settings).every((region) => region.score === 0)).toBe(true)
  })

  it('counts a metric of the reader’s own under cumulative burden', () => {
    const own = { ...SCORE_METRICS.find((metric) => metric.key === 'foodRiskScore')!, key: 'custom.noise' }
    const weights = { ...ZERO_WEIGHTS, 'custom.noise': 10, populationDensity: 10 }
    const rows = ROWS.map((row, at) => ({ ...row, metrics: { ...row.metrics, 'custom.noise': at } }))
    const metrics = [...SCORE_METRICS, own]
    const scored = scoreProjectRegions({
      rows,
      weights,
      settings: settingsOf({ aggregation: 'cumulativeBurden' }),
      metrics,
      metricRanges: buildMetricRanges(rows, metrics),
      metricValueLists: buildMetricValueLists(rows, metrics),
      paletteProfile: SCORE_PALETTE_PROFILES.benefit,
    })
    expect(Math.max(...scored.map((region) => region.score))).toBeGreaterThan(0)
  })

  it('is empty for an empty equation', () => {
    const model = modelOf({ weights: ZERO_WEIGHTS, settings: base })
    expect(model.rows).toEqual([])
    expect(equationText(model, base)).toContain('No active terms')
  })

  it('writes each method’s own formula', () => {
    const text = (key: string) => equationText(modelOf(recipe(key)), recipe(key).settings)
    expect(text('climateHeatPg')).toMatch(
      /^score = percentile rank of \(11% Exposure \+ 28% Sensitivity \+ 61% Adaptive/,
    )
    expect(text('heatReliefPriority')).toContain('√(burden × max(vulnerability, lack of access))')
    expect(text('accessPg15Minute')).toContain('not used: ')
    expect(text('pgSocialEnvironmentalRank')).toContain('rank of Social Vulnerability')
  })
})

describe('contributions', () => {
  it('add up to the score wherever the score is a sum of parts', () => {
    const geometric = {
      ...recipe('greenestNeighbourhoods'),
      key: 'geometric',
      settings: settingsOf({ aggregation: 'geometric' }),
    }
    for (const { key, weights, settings } of [...RECIPES, geometric]) {
      const model = modelOf({ weights, settings })
      if (contributionUnit(model) !== 'points') continue
      for (const region of score(weights, settings)) {
        const sum = Object.values(region.contributions).reduce((total, part) => total + part, 0)
        expect(sum * 100, `${key} ${region.region.id}`).toBeCloseTo(region.score, 6)
      }
    }
  })

  it('put the areas in the order of their scores where the method ranks them', () => {
    for (const { key, weights, settings } of RECIPES) {
      const model = modelOf({ weights, settings })
      if (contributionUnit(model) !== 'standing') continue
      const scored = score(weights, settings)
      const standing = scored.map((region) => Object.values(region.contributions).reduce((sum, part) => sum + part, 0))
      expect(mean(standing), key).toBeCloseTo(0, 9)
      for (let at = 1; at < scored.length; at += 1)
        if (scored[at - 1].score > scored[at].score) expect(standing[at - 1], key).toBeGreaterThan(standing[at] - 1e-9)
    }
  })

  it('gives areas tied before the ranking the same score', () => {
    const { weights, settings } = recipe('pgEnvironmentalJusticeProxy')
    const scored = score(weights, settings)
    const totals = scored.map((region) => region.moduleScores!.reduce((sum, module) => sum + module.rank, 0))
    totals.forEach((total, at) =>
      totals.forEach((other, to) => {
        if (Math.abs(total - other) < 1e-9) expect(scored[at].score).toBe(scored[to].score)
      }),
    )
  })

  it('names no driver the method leaves out', () => {
    const { weights, settings } = recipe('accessPg15Minute')
    const model = modelOf({ weights, settings })
    const counted = new Set(equationTerms(model).map((term) => term.metric.key))
    for (const region of score(weights, settings))
      for (const driver of getScoreDrivers(region, model)) expect(counted.has(driver.key)).toBe(true)
  })

  it('scores each part of an area with the method’s own groups', () => {
    const { weights, settings } = recipe('climateHeatPg')
    const parts = areaParts(modelOf({ weights, settings }), score(weights, settings)[0])
    expect(parts.map((part) => part.label)).toEqual(['Exposure', 'Sensitivity', 'Adaptive capacity'])
    expect(parts.every((part) => part.score >= 0 && part.score <= 100)).toBe(true)
  })
})

describe('recipe directions and colours', () => {
  const ideal = (weights: ScoreMetricWeightMap, sign: 1 | -1) =>
    Object.fromEntries(
      SCORE_METRICS.map((metric) => [metric.key, (weights[metric.key] ?? 0) * sign >= 0 ? 0.995 : 0.005]),
    )

  it('scores Linkages high where the built environment is good', () => {
    const { weights, settings } = recipe('hbeLinkagesIndex')
    const rows = [...ROWS]
    rows.push({ ...ROWS[0], region: { ...ROWS[0].region, id: 'best' }, metrics: ideal(weights, 1) } as RegionMetricRow)
    rows.push({
      ...ROWS[0],
      region: { ...ROWS[0].region, id: 'worst' },
      metrics: ideal(weights, -1),
    } as RegionMetricRow)
    const scored = scoreProjectRegions({
      rows,
      weights,
      settings,
      metricRanges: buildMetricRanges(rows),
      metricValueLists: buildMetricValueLists(rows),
      paletteProfile: SCORE_PALETTE_PROFILES.benefit,
    })
    expect(scored[0].region.id).toBe('best')
    expect(scored.at(-1)!.region.id).toBe('worst')
  })

  it('never paints a burden index as a benefit, or leaves its colours to the default', () => {
    const burden = new Set([
      'cumulativeBurden',
      'modulePercentileRankedSum',
      'climateHealthCategories',
      'bcEnviroScreenProduct',
    ])
    const palette = (key: string) => {
      const isPreset = SCORE_PRESETS.some((preset) => preset.key === key)
      return getScorePaletteProfile(isPreset ? key : null, isPreset ? null : key).key
    }
    for (const { key, settings } of RECIPES) {
      expect(palette(key), key).not.toBe('default')
      if (burden.has(settings.aggregation)) expect(palette(key), key).toBe('riskPressure')
    }
  })
})

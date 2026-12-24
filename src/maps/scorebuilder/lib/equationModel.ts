import {
  SCORE_ACCESS_THRESHOLD_METRICS,
  SCORE_INDEX_MODULE_LABELS,
  SCORE_METRICS,
  type BcEnviroScreenComponent,
} from '../constants'
import {
  CLIMATE_HEALTH_CATEGORIES,
  CLIMATE_HEALTH_CATEGORY_BY_METRIC,
  CLIMATE_HEALTH_CATEGORY_LABELS,
  type ClimateHealthCategory,
} from '../constants/climateHealthMetrics'
import { METRIC_PARTS } from '../constants/metricParts'
import type {
  ScoreAggregationMethod,
  ScoreIndexModule,
  ScoreMetricDefinition,
  ScoreMetricKey,
  ScoreMetricWeightMap,
  ScoreMethodSettings,
} from '../types'
import { healthyPlanPair } from './healthyPlanPair'
import { CUMULATIVE_BURDEN_GROUPS, equationTermEffect, type CumulativeBurdenGroup, type TermEffect } from './termEffect'

/**
 * The equation behind a score, in the shape its method really has. Every view of an equation (the bar
 * over the map, the phone and Build lists, the Method panel, an area's explanation, the reports and
 * PGMaps Field) reads this one model, so a share, a direction or a group is worked out here and nowhere else.
 * `equationModel.test.ts` recomputes the score of every recipe from it and compares with the scoring.
 *
 * - `sum`: one row whose groups add up to the score (weighted average, geometric mean, climate health).
 * - `product`: two rows, multiplied. Each is its own 100%, because no metric has a share of a product.
 * - `higherOf`: a row times the higher of two groups, each its own 100% (cumulative burden).
 * - `ranked`: groups count alike, and so do the metrics in a group. Weights are not read.
 * - `checklist`: metrics that pass or do not (access threshold).
 * - `pair`: two metrics that must both be in the worse half (HealthyPlan).
 */
export type EquationLayout = 'sum' | 'product' | 'higherOf' | 'ranked' | 'checklist' | 'pair'

export interface EquationTerm {
  metric: ScoreMetricDefinition
  weight: number
  effect: TermEffect
  /** Part of its group, 0 to 1; `null` where no share exists. */
  shareOfGroup: number | null
  /** Part of what the group's `shareOf` names, 0 to 1; `null` where no share exists. */
  share: number | null
}

/** Where a group's own weight is kept. */
export type GroupWeightSetting =
  | { kind: 'climateHealth'; category: ClimateHealthCategory }
  | { kind: 'bcEnviroScreen'; component: BcEnviroScreenComponent }

export interface GroupWeight {
  setting: GroupWeightSetting
  value: number
  max: number
  step: number
}

export interface EquationGroup {
  key: string
  label: string
  /** What the group's metrics do, when the label is not enough on its own. */
  description?: string
  /** The group's own weight, where the method has one to set. */
  weight: GroupWeight | null
  /** Part of what `shareOf` names, 0 to 1. */
  share: number | null
  /** What the shares are a part of: "the score", or a row or group that is its own 100%. */
  shareOf: string
  terms: EquationTerm[]
}

export interface EquationRow {
  key: string
  label: string | null
  groups: EquationGroup[]
}

/** A metric worked out from others that the same equation also weighs. */
export interface EquationOverlap {
  whole: ScoreMetricDefinition
  parts: ScoreMetricDefinition[]
}

export interface EquationModel {
  method: ScoreAggregationMethod
  layout: EquationLayout
  rows: EquationRow[]
  /** In the recipe, but the method leaves them out. */
  unused: EquationTerm[]
  overlaps: EquationOverlap[]
  /** What makes the equation say less than it seems to, in plain sentences. */
  problems: string[]
  /** Present for `checklist`. */
  checklist: { minimumHits: number; minimumAccess: number; outOf: number; allMetrics: boolean } | null
  /** A formula of the reader's own, which need not use the groups at all. */
  customFormula: string | null
}

export interface EquationInput {
  metrics: readonly ScoreMetricDefinition[]
  weights: ScoreMetricWeightMap
  settings: ScoreMethodSettings
}

export const CLIMATE_CATEGORY_MAX_WEIGHT = 100
export const ENVIRO_COMPONENT_MAX_WEIGHT = 10

export const INDEX_MODULE_ORDER: readonly ScoreIndexModule[] = [
  'socialVulnerability',
  'environmentalBurden',
  'healthVulnerability',
  'climateBurden',
  'localContext',
]

export const ENVIRO_COMPONENT_LABELS: Record<BcEnviroScreenComponent, string> = {
  exposures: 'Environmental exposures',
  environmentalEffects: 'Environmental effects',
  sensitivePopulations: 'Sensitive populations',
  socioeconomicFactors: 'Socioeconomic factors',
}

export const ENVIRO_ROWS: ReadonlyArray<{ key: string; label: string; components: BcEnviroScreenComponent[] }> = [
  { key: 'landscape', label: 'Landscape burden', components: ['exposures', 'environmentalEffects'] },
  {
    key: 'population',
    label: 'Population characteristics',
    components: ['sensitivePopulations', 'socioeconomicFactors'],
  },
]

const BURDEN_LABELS: Record<CumulativeBurdenGroup, string> = {
  burden: 'Burden',
  vulnerability: 'Vulnerability',
  adaptiveGap: 'Lack of access',
}

/** The module the ranked sum puts a metric in: the recipe's choice, or the metric's own. */
export function indexModuleOf(
  metric: Pick<ScoreMetricDefinition, 'key' | 'indexModule'>,
  settings: Pick<ScoreMethodSettings, 'metricModuleOverrides'>,
): ScoreIndexModule {
  return settings.metricModuleOverrides?.[metric.key] || metric.indexModule || 'localContext'
}

const sumOf = <T>(items: readonly T[], value: (item: T) => number) => items.reduce((sum, item) => sum + value(item), 0)

/** The terms with their part of the group; equal parts where the weights are not read. */
function withinGroup(terms: readonly EquationTerm[], groupShare: number | null, equal = false): EquationTerm[] {
  const size = (term: EquationTerm) => (equal ? 1 : Math.abs(term.weight))
  const total = sumOf(terms, size)
  return terms.map((term) => {
    const shareOfGroup = total > 0 ? size(term) / total : null
    return {
      ...term,
      shareOfGroup,
      share: shareOfGroup === null || groupShare === null ? null : shareOfGroup * groupShare,
    }
  })
}

/** Groups that carry their own weight, as parts of the whole they are averaged into. */
function weightedGroups(
  groups: ReadonlyArray<{ key: string; label: string; weight: GroupWeight; terms: EquationTerm[] }>,
  shareOf: string,
): EquationGroup[] {
  const filled = groups.filter((group) => group.terms.length > 0)
  const total = sumOf(filled, (group) => group.weight.value)
  return filled.map((group) => {
    const share = total > 0 ? group.weight.value / total : 0
    return { ...group, share, shareOf, terms: withinGroup(group.terms, share) }
  })
}

const emptyWeightProblems = (groups: readonly EquationGroup[]) =>
  groups
    .filter((group) => group.weight?.value === 0)
    .map((group) => `${group.label} is not counted, because its own weight is 0.`)

export function buildEquationModel({ metrics, weights, settings }: EquationInput): EquationModel {
  const method = settings.aggregation
  const all = metrics
    .filter((metric) => (weights[metric.key] ?? 0) !== 0)
    .map((metric): EquationTerm => {
      const weight = weights[metric.key]
      return {
        metric,
        weight,
        effect: equationTermEffect(method, metric, weight),
        shareOfGroup: null,
        share: null,
      }
    })
  const counted = all.filter((term) => term.effect.counted)
  const model: EquationModel = {
    method,
    layout: 'sum',
    rows: [],
    unused: all.filter((term) => !term.effect.counted),
    overlaps: [],
    problems: [],
    checklist: null,
    customFormula: null,
  }

  switch (method) {
    case 'additive':
    case 'geometric': {
      const total = sumOf(counted, (term) => Math.abs(term.weight))
      const group = (key: string, label: string, description: string, raises: 1 | -1): EquationGroup[] => {
        const own = counted.filter((term) => term.effect.raises === raises)
        if (!own.length) return []
        const share = sumOf(own, (term) => Math.abs(term.weight)) / total
        return [{ key, label, description, weight: null, share, shareOf: 'the score', terms: withinGroup(own, share) }]
      }
      const groups = [
        ...group('higher', 'More of these', 'Higher values raise the score', 1),
        ...group('lower', 'Less of these', 'Lower values raise the score', -1),
      ]
      if (groups.length) model.rows.push({ key: 'score', label: null, groups })
      break
    }
    case 'climateHealthCategories': {
      const groups = weightedGroups(
        CLIMATE_HEALTH_CATEGORIES.map((category) => ({
          key: category,
          label: CLIMATE_HEALTH_CATEGORY_LABELS[category],
          weight: {
            setting: { kind: 'climateHealth', category } as const,
            value: Math.max(0, settings.climateHealth.categoryWeights[category] ?? 0),
            max: CLIMATE_CATEGORY_MAX_WEIGHT,
            step: 1,
          },
          terms: counted.filter((term) => CLIMATE_HEALTH_CATEGORY_BY_METRIC.get(term.metric.key) === category),
        })),
        'the score',
      )
      if (groups.length) model.rows.push({ key: 'score', label: null, groups })
      model.problems.push(...emptyWeightProblems(groups))
      break
    }
    case 'cumulativeBurden': {
      model.layout = 'higherOf'
      const group = (key: CumulativeBurdenGroup): EquationGroup[] => {
        const own = counted.filter((term) => CUMULATIVE_BURDEN_GROUPS[term.metric.component] === key)
        if (!own.length) return []
        const label = BURDEN_LABELS[key]
        return [{ key, label, weight: null, share: 1, shareOf: label.toLowerCase(), terms: withinGroup(own, 1) }]
      }
      const burden = group('burden')
      const people = [...group('vulnerability'), ...group('adaptiveGap')]
      if (burden.length) model.rows.push({ key: 'burden', label: null, groups: burden })
      if (people.length) model.rows.push({ key: 'people', label: null, groups: people })
      if (counted.length && !burden.length)
        model.problems.push('Every area scores 0 until the recipe has a burden metric.')
      if (counted.length && !people.length)
        model.problems.push('Every area scores 0 until the recipe has a vulnerability or access metric.')
      break
    }
    case 'bcEnviroScreenProduct': {
      model.layout = 'product'
      model.customFormula =
        settings.bcEnviroScreenFormula.mode === 'custom' ? settings.bcEnviroScreenFormula.expression : null
      for (const { key, label, components } of ENVIRO_ROWS) {
        const groups = weightedGroups(
          components.map((component) => ({
            key: component,
            label: ENVIRO_COMPONENT_LABELS[component],
            weight: {
              setting: { kind: 'bcEnviroScreen', component } as const,
              value: Math.max(0, settings.bcEnviroScreenComponentWeights[component] ?? 0),
              max: ENVIRO_COMPONENT_MAX_WEIGHT,
              step: 0.25,
            },
            terms: counted.filter((term) => term.metric.bcEnviroScreenComponent === component),
          })),
          label.toLowerCase(),
        )
        if (groups.length) model.rows.push({ key, label, groups })
        else if (counted.length && model.customFormula === null)
          model.problems.push(`Every area scores 0 until the recipe has a ${label.toLowerCase()} metric.`)
        model.problems.push(...emptyWeightProblems(groups))
      }
      break
    }
    case 'modulePercentileRankedSum': {
      model.layout = 'ranked'
      const modules = INDEX_MODULE_ORDER.map((module) => ({
        module,
        terms: counted.filter((term) => indexModuleOf(term.metric, settings) === module),
      })).filter(({ terms }) => terms.length > 0)
      const share = modules.length ? 1 / modules.length : 0
      const groups = modules.map(({ module, terms }): EquationGroup => {
        const label = SCORE_INDEX_MODULE_LABELS[module]
        return { key: module, label, weight: null, share, shareOf: 'the score', terms: withinGroup(terms, share, true) }
      })
      if (groups.length) model.rows.push({ key: 'score', label: null, groups })
      break
    }
    case 'accessThreshold': {
      model.layout = 'checklist'
      // With no access metric weighted the method checks all of them.
      const allMetrics = counted.length === 0
      const terms = allMetrics
        ? SCORE_METRICS.filter((metric) =>
            (SCORE_ACCESS_THRESHOLD_METRICS as readonly string[]).includes(metric.key),
          ).map(
            (metric): EquationTerm => ({
              metric,
              weight: 0,
              effect: equationTermEffect(method, metric, 0),
              shareOfGroup: null,
              share: null,
            }),
          )
        : counted
      model.checklist = {
        minimumHits: Math.max(1, Math.min(settings.accessThreshold.minimumHits, terms.length)),
        minimumAccess: settings.accessThreshold.minimumAccess,
        outOf: terms.length,
        allMetrics,
      }
      model.rows.push({
        key: 'score',
        label: null,
        groups: [{ key: 'access', label: 'Access checks', weight: null, share: null, shareOf: 'the score', terms }],
      })
      break
    }
    case 'healthyPlanPairwisePriority': {
      model.layout = 'pair'
      const { demographicMetric, environmentMetric } = healthyPlanPair(weights, settings.healthyPlanPriority)
      const side = (key: string, label: string, metric: ScoreMetricDefinition | null, raises: 1 | -1) =>
        metric
          ? [
              {
                key,
                label,
                weight: null,
                share: null,
                shareOf: 'the score',
                terms: [
                  {
                    metric,
                    weight: weights[metric.key] ?? 0,
                    effect: {
                      counted: true,
                      usesSign: false,
                      usesWeight: false,
                      raises,
                      summary: 'one of the two metrics the priority compares; weight and sign are not used',
                      signReason: 'The pairwise priority sets the direction itself.',
                    },
                    shareOfGroup: null,
                    share: null,
                  } satisfies EquationTerm,
                ],
              } satisfies EquationGroup,
            ]
          : []
      const groups = [
        ...side('people', 'People', demographicMetric, 1),
        ...side('place', 'Place', environmentMetric, environmentMetric?.direction === 'higherIsWorse' ? 1 : -1),
      ]
      if (groups.length) model.rows.push({ key: 'score', label: null, groups })
      if (groups.length < 2)
        model.problems.push('Every area scores 0 until a vulnerability metric and an environment metric are chosen.')
      const pair = new Set(groups.flatMap((group) => group.terms.map((term) => term.metric.key)))
      model.unused = model.unused.filter((term) => !pair.has(term.metric.key))
      break
    }
  }

  model.overlaps = overlapsOf(equationTerms(model))
  return model
}

/** The terms that reach the score, in the order they are shown. */
export function equationTerms(model: EquationModel): EquationTerm[] {
  return equationGroups(model).flatMap((group) => group.terms)
}

export function equationGroups(model: EquationModel): EquationGroup[] {
  return model.rows.flatMap((row) => row.groups)
}

export function findEquationTerm(
  model: EquationModel,
  key: ScoreMetricKey,
): { term: EquationTerm; group: EquationGroup | null } | null {
  for (const group of equationGroups(model)) {
    const term = group.terms.find((entry) => entry.metric.key === key)
    if (term) return { term, group }
  }
  const unused = model.unused.find((entry) => entry.metric.key === key)
  return unused ? { term: unused, group: null } : null
}

function overlapsOf(terms: readonly EquationTerm[]): EquationOverlap[] {
  const byKey = new Map(terms.map((term) => [term.metric.key, term.metric]))
  return terms.flatMap(({ metric }) => {
    const parts = (METRIC_PARTS[metric.key] ?? []).flatMap((key) => byKey.get(key) ?? [])
    return parts.length ? [{ whole: metric, parts }] : []
  })
}

/** Every metric that counts twice with this one: its own parts, or the composites it is a part of. */
export function overlapFor(
  model: EquationModel,
  key: ScoreMetricKey,
): { keys: Set<ScoreMetricKey>; note: string } | null {
  const names = (metrics: readonly ScoreMetricDefinition[]) => {
    const labels = metrics.map((metric) => metric.label)
    return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}` : labels[0]
  }
  const parts = model.overlaps.find((overlap) => overlap.whole.key === key)?.parts ?? []
  const wholes = model.overlaps
    .filter((overlap) => overlap.parts.some((part) => part.key === key))
    .map((overlap) => overlap.whole)
  if (!parts.length && !wholes.length) return null
  return {
    keys: new Set([...parts, ...wholes].map((metric) => metric.key)),
    note: [
      parts.length ? `Worked out partly from ${names(parts)}, which this equation also counts.` : '',
      wholes.length ? `Counted again inside ${names(wholes)}.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  }
}

export function setGroupWeight(
  settings: ScoreMethodSettings,
  { setting, max }: GroupWeight,
  value: number,
): ScoreMethodSettings {
  const bounded = Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : 0
  return setting.kind === 'climateHealth'
    ? {
        ...settings,
        climateHealth: {
          ...settings.climateHealth,
          categoryWeights: { ...settings.climateHealth.categoryWeights, [setting.category]: bounded },
        },
      }
    : {
        ...settings,
        bcEnviroScreenComponentWeights: {
          ...settings.bcEnviroScreenComponentWeights,
          [setting.component]: bounded,
        },
      }
}

export function formatShare(share: number): string {
  return share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`
}

/** A term's place in words: "43% of sensitivity, 12% of the score". */
export function termShareText(group: EquationGroup | null, term: EquationTerm): string | null {
  if (!group || term.share === null || term.shareOfGroup === null) return null
  const whole = `${formatShare(term.share)} of ${group.shareOf}`
  // A direction is a way to sort a flat list, not a part with a name of its own.
  const named = group.weight !== null || (!term.effect.usesWeight && group.share !== null && group.share < 1)
  return named ? `${formatShare(term.shareOfGroup)} of ${group.label.toLowerCase()}, ${whole}` : whole
}

/** How the parts make the score, in one short phrase. */
export function equationSummary(model: EquationModel): string {
  switch (model.method) {
    case 'geometric':
      return 'weighted parts multiplied, so one very low reading pulls the whole score down'
    case 'climateHealthCategories':
      return 'groups weighted, then areas ranked'
    case 'cumulativeBurden':
      return 'burden times the higher of vulnerability and lack of access'
    case 'bcEnviroScreenProduct':
      return model.customFormula === null ? 'an area needs both parts to score high' : 'a custom formula'
    case 'modulePercentileRankedSum':
      return 'groups count the same, and so does every metric in a group; then areas are ranked'
    case 'accessThreshold': {
      const { minimumHits, outOf, minimumAccess } = model.checklist!
      return `full score at ${minimumHits} of these ${outOf}, each at ${formatShare(minimumAccess)} access or better`
    }
    case 'healthyPlanPairwisePriority':
      return 'only areas in the worse half on both get a score'
    default:
      return 'weighted average'
  }
}

const weighted = ({ metric, weight, effect }: EquationTerm) =>
  `${Math.abs(weight)}×${effect.raises === -1 ? 'low ' : ''}${metric.shortLabel}`
const average = (terms: readonly EquationTerm[]) =>
  `weighted average(${terms.length ? terms.map(weighted).join(' + ') : 'none'})`

/** The equation as one line of text, for the formula box, the reports and Field's export. */
export function equationText(model: EquationModel, settings: ScoreMethodSettings): string {
  const groups = equationGroups(model)
  const terms = equationTerms(model)
  if (model.method === 'healthyPlanPairwisePriority') {
    const name = (key: string, fallback: string) =>
      groups.find((group) => group.key === key)?.terms[0].metric.shortLabel ?? fallback
    return `priority_score = ${name('people', 'vulnerability')} decile - ${name('place', 'environment')} decile where vulnerability decile > 5 and environment benefit decile < 6`
  }
  if (!terms.length && !model.unused.length) return 'No active terms. Move any weight above or below zero.'
  const left = model.unused.length ? `; not used: ${model.unused.map((term) => term.metric.shortLabel).join(', ')}` : ''
  switch (model.method) {
    case 'modulePercentileRankedSum':
      return `score = percentile rank of (${groups
        .map((group) => `rank of ${group.label} (${group.terms.length} metrics)`)
        .join(' + ')})${left}`
    case 'bcEnviroScreenProduct':
      return model.customFormula !== null
        ? `score = clamp(${model.customFormula}, 0, 100)`
        : `score = max-scaled landscape burden × max-scaled population characteristics${left}`
    case 'accessThreshold':
      return `score = access hits >= ${(settings.accessThreshold.minimumAccess * 100).toFixed(0)}%, target ${settings.accessThreshold.minimumHits}${left}`
    case 'cumulativeBurden': {
      const part = (key: CumulativeBurdenGroup) => average(groups.find((group) => group.key === key)?.terms ?? [])
      return `score = √(burden × max(vulnerability, lack of access)); burden = ${part('burden')}; vulnerability = ${part('vulnerability')}; lack of access = ${part('adaptiveGap')}${left}; each metric's own direction applies, not its sign`
    }
    case 'climateHealthCategories': {
      const used = groups.filter((group) => (group.share ?? 0) > 0)
      return `score = percentile rank of (${used
        .map((group) => `${formatShare(group.share ?? 0)} ${group.label}`)
        .join(' + ')}), each standardized over the areas; ${used
        .map((group) => `${group.label} = ${average(group.terms)}`)
        .join('; ')}${left}`
    }
    case 'geometric':
      return `score = weighted geometric mean(${terms
        .map(({ metric, share, effect }) => {
          const exponent = (share ?? 0).toFixed(2)
          return effect.raises === -1 ? `(1 − ${metric.shortLabel})^${exponent}` : `${metric.shortLabel}^${exponent}`
        })
        .join(' × ')})`
    default:
      return `score = ${average(terms)}`
  }
}

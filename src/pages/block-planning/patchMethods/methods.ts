import { z } from 'zod'
import { order, table } from '../../forest-patches/project'

const finite = z.number().finite().nonnegative()
const age = finite.int()
const stage = z.object({
  test: z.enum(['below', 'above', 'all']),
  ha: finite,
  buffer: finite.positive(),
})
const rules = z.object({
  minAge: age,
  maxAge: age,
  inputs: z.enum(['all', 'harvest', 'no-fire']),
  method: z.enum(['touch', 'staged']),
  stages: z.array(stage),
  size: z.enum(['envelope', 'young']),
  bands: z.enum(['order', 'custom']),
  breaks: z.tuple([finite.positive(), finite.positive(), finite.positive()]),
})
export type Rules = z.infer<typeof rules>
export type Stage = z.infer<typeof stage>
const name = z.string().trim().min(1).max(80)
const scopeLabel = z.string().trim().max(160).optional()
const scopeYear = z.number().int().min(1600).max(9999).optional()
const methodScope = z
  .object({ district: scopeLabel, order: scopeLabel, plan: scopeLabel, from: scopeYear, until: scopeYear })
  .refine((s) => s.from == null || s.until == null || s.from <= s.until)
export type MethodScope = z.infer<typeof methodScope>
export const validScope = (scope: MethodScope) => methodScope.safeParse(scope).success
export function scopeDescription(scope?: MethodScope) {
  if (!scope) return ''
  const years = scope.from != null || scope.until != null ? [scope.from ?? '…', scope.until ?? '…'].join('–') : ''
  return [scope.district, scope.order, scope.plan, years].filter(Boolean).join(' · ')
}
export function scopeNotice(scope: MethodScope | undefined, district: string, year: number) {
  if (!scope) return ''
  if (!validScope(scope)) return 'Check the effective years.'
  if (scope.district && district.trim().toLowerCase() !== scope.district.trim().toLowerCase())
    return 'Check district · ' + scope.district
  if ((scope.from != null && year < scope.from) || (scope.until != null && year > scope.until))
    return 'Outside the saved years'
  return ''
}
const preset = z.object({ name, rules, basis: z.string().max(400).optional(), scope: methodScope.optional() })
export type Preset = z.infer<typeof preset>

export const matchesSource = (kind: string, r: Rules) =>
  r.inputs === 'all' || (r.inputs === 'harvest' ? kind === 'harvest' : kind !== 'fire')

export function problem(r: Rules): string | null {
  if (!rules.safeParse(r).success)
    return 'Use nonnegative whole ages, positive buffer distances and positive class breaks.'
  if (r.minAge > r.maxAge) return 'Minimum age must be at most the maximum age.'
  if (r.method === 'staged' && !r.stages.length) return 'Add a merge stage or select touching only.'
  const [a, b, c] = r.breaks
  if (r.bands === 'custom' && !(a < b && b < c)) return 'Enter three increasing class breaks.'
  return null
}

export function readPresets(value: unknown): Preset[] {
  const entries = z.array(preset).parse(value)
  if (new Set(entries.map((p) => p.name)).size !== entries.length || entries.some((p) => problem(p.rules)))
    throw Error('Invalid saved methods.')
  return entries
}

const policy = order.implementationPolicy
export const standard: Rules = {
  minAge: policy.youngForestAgeYearsInclusive[0],
  maxAge: policy.youngForestAgeYearsInclusive[1],
  inputs: 'all',
  method: 'staged',
  size: 'envelope',
  bands: 'order',
  breaks: [50, 100, 1000],
  stages: policy.patchMergeStages.map((s) => ({
    test: s.upperInitialPatchHa != null ? 'below' : 'above',
    ha: s.upperInitialPatchHa ?? s.lowerPatchHa!,
    buffer: s.bufferMetres,
  })),
}

/** The preset a test opens on: one plain joining distance, set against the order's staged ones. */
export const TEST_PRESET = 4
export const presets: (Preset & { note: string; url?: string; source?: string })[] = [
  {
    name: 'Prince George · 2005',
    rules: standard,
    note: 'Planner defaults. Include the baseline and scheduled blocks. Classify the whole merged shape and count its original young area inside the unit.',
    source: 'Implementation policy · Figure 11',
    url: order.source.url,
  },
  {
    name: 'Omineca · 2017',
    rules: { ...standard, inputs: 'harvest' },
    note: 'Harvest scenario using Appendix 4. The five joins match 2005. This preset limits inputs to harvests and uses the planner’s ages and classes.',
    source: 'Omineca guidance · Appendix 4',
    url: 'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/forest-health/bark-beetles/retentionguidance_spruce_beetle_20sept2017.pdf#page=18',
  },
  {
    name: 'Touching harvests · 0–20',
    rules: { ...standard, method: 'touch', inputs: 'harvest' },
    note: 'Joins harvests only where they touch or overlap. Holds the planner’s age window fixed to isolate the spatial method.',
    source: 'Forest Practices Board · Figure 6',
    url: 'https://www.bcfpb.ca/wp-content/uploads/2016/04/SR35-Salvage-Logging.pdf#page=25',
  },
  {
    name: 'Touching harvests · 30 years',
    rules: { ...standard, method: 'touch', inputs: 'harvest', maxAge: 29 },
    note: 'Inspired by SR/35. Uses 30 calendar years including the selected year, with Prince George classes for comparison.',
    source: 'Forest Practices Board · SR/35',
    url: 'https://www.bcfpb.ca/wp-content/uploads/2016/04/SR35-Salvage-Logging.pdf#page=24',
  },
  {
    name: 'Fixed gap · 150 m',
    rules: { ...standard, stages: [{ test: 'all', ha: 0, buffer: 75 }] },
    note: 'Experiment. Every opening can join a neighbour within 150 m regardless of its size.',
  },
]

export function bandsFor(r: Rules) {
  const [a, b, c] = r.breaks
  return [
    ...(r.bands === 'order' ? table.labels : [`<${a} ha`, `${a} to <${b} ha`, `${b} to ${c} ha`, `>${c} ha`]),
    'Unclassified',
  ]
}

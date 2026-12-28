import type { ReportDataset, ReportField, ReportRow } from '@pgmaps/geo-toolkit/visualizations'
import { table } from '../forest-patches/project'
import { archive } from './archive'
import { publishedUnit } from './observations'
import type { Plan } from './plan'
import type { PlanAnalysis } from './planAnalysis'
import { bandsFor, scopeDescription, scopeNotice, type Preset } from './patchMethods/methods'
import type { PatchMethods } from './patchMethods/usePatchMethods'
import { spatialReports } from './patchMethods/spatialReports'
import { wholeUnit } from './targetReading'
import { standReports } from './standReports'

const text = (key: string, label = key): ReportField => ({ key, label, type: 'string' })
const numeric = (key: string, label: string, unit?: string, decimals = 2): ReportField => ({
  key,
  label,
  unit,
  decimals,
  type: 'number',
  additive: false,
})
const year = numeric('Year', 'Year', undefined, 0)
const patchClass: ReportField = { ...text('Class', 'Size class'), categories: [...table.labels, 'Unclassified'] }
const patches = numeric('Patches', 'Patch count', undefined, 0)
const hectares = numeric('Area', 'Young forest', 'ha')
const share = numeric('Share', 'Share of young forest', '%', 1)
const target = numeric('Target', 'Table 7 distribution', '%', 1)
const gap = numeric('Gap', 'Difference from target', 'pp', 1)
const dimensions = [year, text('Schedule'), text('ScheduleId', 'Schedule ID')]
const schedulePivot = { rows: ['Year'], columns: ['Schedule'], measure: 'Area', aggregation: 'single' as const }

function historicalReport(): ReportDataset {
  const rows = archive.flatMap((a) => {
    const unit = publishedUnit(a.district, a.ndu)!
    return unit.observations.flatMap((o) =>
      o.shares.map((value, i) => ({
        District: a.district,
        Unit: a.ndu,
        Year: o.year,
        Class: table.labels[i],
        Published: value,
        Model: a.shares[o.year][i],
        Difference: a.shares[o.year][i] - value,
        Target: unit.target[i],
      })),
    )
  })
  return {
    id: 'history',
    label: 'Historical comparisons',
    chart: 'box',
    description:
      '2015 and 2018 · Published Forest Practices Board shares and archived PGMaps harvest-only estimates across 12 sub-units. The distribution describes differences across units, without area weighting.',
    fields: [
      text('District'),
      text('Unit', 'Sub-unit'),
      year,
      patchClass,
      numeric('Published', 'Published', '%', 1),
      numeric('Model', 'Reconstruction', '%', 1),
      numeric('Difference', 'Model minus published', 'pp', 1),
      target,
    ],
    rows,
    pivot: { rows: ['Class'], columns: ['Year'], measure: 'Difference', aggregation: 'median' },
  }
}

function periodReports(plan: Plan, result: PlanAnalysis): ReportDataset[] {
  const totals: ReportRow[] = [],
    classes: ReportRow[] = []
  const unit = wholeUnit(plan)
  const scope =
    'Prince George · 2005. Distinct young forest in the reporting extent, including unclassified hectares. Each schedule and year is a separate scenario.'
  for (const run of result.runs) {
    const name = plan.schedules.find((s) => s.id === run.schedule)?.name ?? run.schedule
    const Schedule = plan.schedules.filter((s) => s.name === name).length > 1 ? name + ' (' + run.schedule + ')' : name
    for (const period of run.periods) {
      const base = { Schedule, ScheduleId: run.schedule, Year: period.year }
      totals.push({ ...base, Area: period.totalHa, Patches: period.patches, Unclassified: period.unclassifiedHa })
      period.classes.forEach((c, i) =>
        classes.push({
          ...base,
          Class: table.labels[i],
          Area: c.ha,
          Share: c.percent,
          ...(unit && { Target: c.target, Gap: c.gapPoints }),
        }),
      )
      classes.push({
        ...base,
        Class: 'Unclassified',
        Area: period.unclassifiedHa,
        Share: period.totalHa ? (100 * period.unclassifiedHa) / period.totalHa : null,
        ...(unit && { Target: null, Gap: null }),
      })
    }
  }
  return [
    {
      id: 'schedules',
      label: 'Periods and schedules',
      description: scope,
      fields: [...dimensions, hectares, patches, numeric('Unclassified', 'Unclassified', 'ha')],
      rows: totals,
      pivot: schedulePivot,
      chart: 'lines',
    },
    {
      id: 'classes',
      label: unit ? 'Patch size and targets' : 'Patch size',
      description:
        scope +
        (unit
          ? ' Gap is measured in percentage points. Missing shares mean there is no young forest.'
          : ' These figures count only the openings loaded and this plan’s blocks, not the whole reporting unit, so they are not compared with its targets. Missing shares mean there is no young forest.'),
      // A few openings' shares are never set beside a target for the whole unit.
      fields: [...dimensions, patchClass, hectares, share, ...(unit ? [target, gap] : [])],
      rows: classes,
      pivot: { ...schedulePivot, rows: ['Schedule', 'Year'], columns: ['Class'] },
      chart: totals.length > 48 ? 'none' : 'stacked',
      stackBy: 'Class',
    },
  ]
}

function comparison(m: PatchMethods): ReportDataset[] {
  if (!m.answer) return []
  const { before, after } = m.answer
  const sides = [
    { label: m.impact ? 'Without' : 'Reference', values: before, labels: bandsFor(m.reference) },
    { label: m.impact ? 'With' : 'Test', values: after, labels: bandsFor(m.trial) },
  ]
  const describe = (p: Preset) =>
    [p.name, scopeDescription(p.scope), scopeNotice(p.scope, m.plan.area.district, m.shown.year), p.basis]
      .filter(Boolean)
      .join(' · ')
  const method = describe(m.options[m.base])
  const trial = m.draft ? 'Custom test' : describe(m.options[m.choice])
  const schedule = m.plan.schedules.find((s) => s.id === m.shown.schedule)?.name
  const description = [
    schedule,
    m.shown.year,
    method,
    m.impact ? m.block?.name : trial,
    m.stage != null ? 'Stage ' + m.stage : '',
    'Scenario comparison only. Each side uses its own eligible hectares and class labels.',
  ]
    .filter(Boolean)
    .join(' · ')
  return [
    {
      id: 'comparison',
      label: m.impact ? 'Block impact' : 'Joining distance test',
      description,
      fields: [
        { ...patchClass, categories: [...new Set(sides.flatMap((side) => side.labels.slice(0, -1))), 'Unclassified'] },
        { ...text('Scenario'), categories: sides.map((s) => s.label) },
        hectares,
        share,
        patches,
      ],
      rows: sides.flatMap(({ label, values, labels }) =>
        labels.map((Class, i) => ({
          Class,
          Scenario: label,
          Area: values.totals[i],
          Share: values.total ? (100 * values.totals[i]) / values.total : null,
          Patches: values.counts[i],
        })),
      ),
      chart: 'bars',
      pivot: { rows: ['Class'], columns: ['Scenario'], measure: 'Area', aggregation: 'single' },
    },
  ]
}

export function planningReportData(plan: Plan, result?: PlanAnalysis, methods?: PatchMethods): ReportDataset[] {
  return [
    ...(result ? periodReports(plan, result) : []),
    ...(methods ? comparison(methods) : []),
    ...standReports(plan),
    ...spatialReports(plan, methods),
    historicalReport(),
  ]
}

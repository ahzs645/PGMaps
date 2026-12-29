import type { ReportDataset, ReportField } from '@pgmaps/geo-toolkit/visualizations'
import { disturbanceKindLabels, footprintName, scheduleHarvests, type Plan } from '../plan'
import { matchesSource, presets, standard, scopeDescription, scopeNotice } from './methods'
import type { PatchMethods } from './usePatchMethods'

const numeric = (key: string, label: string, unit?: string): ReportField => ({
  key,
  label,
  type: 'number',
  additive: false,
  decimals: unit === 'ha' ? 2 : 0,
  unit,
})
const text = (key: string, label: string): ReportField => ({ key, label, type: 'string' })
const year = numeric('Year', 'Year')

/** Reuse only current worker answers. Opening Save & export must never trigger
 * geometry work. A record entering the age window is not necessarily inside the
 * reporting boundary, so eligibility counts are always labelled as records. */
export function spatialReports(
  plan: Plan,
  methods?: Pick<
    PatchMethods,
    'impact' | 'reference' | 'shown' | 'block' | 'options' | 'base' | 'annual' | 'answer' | 'edge' | 'habitat'
  >,
): ReportDataset[] {
  const rules = methods?.impact ? methods.reference : standard
  const schedule = methods?.shown.schedule ?? plan.reviewSchedule
  const scheduleName = plan.schedules.find((s) => s.id === schedule)?.name ?? schedule
  const method = methods?.impact ? methods.options[methods.base] : presets[0]
  const methodName = [
    method.name,
    scopeDescription(method.scope),
    scopeNotice(method.scope, plan.area.district, methods?.shown.year ?? plan.area.startYear),
  ]
    .filter(Boolean)
    .join(' · ')
  const scope = [scheduleName, methodName, 'ages ' + rules.minAge + '–' + rules.maxAge].join(' · ')
  const records = [
    ...plan.baseline
      .filter((d) => matchesSource(d.kind, rules))
      .map((d) => ({
        Record: d.name,
        Kind: disturbanceKindLabels[d.kind],
        Year: d.year,
        Basis: d.yearBasis,
      })),
    ...scheduleHarvests(plan, schedule).map(({ block, year }) => ({
      Record: block.name,
      Kind: 'Planned',
      Year: year,
      Basis: 'plan-entry',
    })),
  ]
  const results: ReportDataset[] = []
  if (records.length)
    results.push({
      id: 'patchEligibility',
      label: 'Opening eligibility',
      chart: 'stacked',
      description:
        scope +
        '. Counts include qualifying neighbours outside the reporting boundary. Age-out is the first ineligible year.',
      fields: [
        text('Record', 'Opening'),
        text('Kind', 'Source'),
        year,
        text('Basis', 'Date basis'),
        numeric('From', 'Eligible from'),
        numeric('Exit', 'Age-out year'),
      ],
      rows: records.map((r) => ({ ...r, From: r.Year + rules.minAge, Exit: r.Year + rules.maxAge + 1 })),
      pivot: { rows: ['Exit'], columns: ['Kind'], measure: 'Record', aggregation: 'count' },
    })
  if (!methods?.impact || !methods.block) return results
  const context = methods.block.name + ' · ' + scope
  if (methods.annual) {
    const names = new Map([
      ...plan.baseline.map((d) => ['d:' + d.id, d.name] as const),
      ...plan.blocks.map((b) => ['b:' + b.id, b.name] as const),
    ])
    const labels = (ids: string[]) => ids.map((id) => names.get(id) ?? footprintName(plan, id)).join(', ') || null
    results.push(
      {
        id: 'patchEvolution',
        label: 'Annual patch evolution',
        chart: 'lines',
        description:
          context +
          '. Reclassified hectares compare the same year with and without this block. Each year is a separate snapshot.',
        fields: [
          year,
          numeric('Changed', 'Reclassified', 'ha'),
          numeric('Added', 'Added', 'ha'),
          numeric('Young', 'Young forest', 'ha'),
          numeric('Linked', 'Young in connected patches', 'ha'),
          numeric('Patches', 'Patches'),
          text('Neighbours', 'Connected openings'),
          text('Lost', 'Lost connections'),
          text('Joined', 'New connections'),
          text('Entering', 'Newly eligible'),
          text('Leaving', 'Aged out'),
        ],
        rows: methods.annual.map((r) => ({
          Year: r.year,
          Changed: r.changed,
          Added: r.added,
          Young: r.young,
          Linked: r.linked,
          Patches: r.patches,
          Neighbours: labels(r.neighbours),
          Lost: labels(r.lost),
          Joined: labels(r.joined),
          Entering: labels(r.entering),
          Leaving: labels(r.leaving),
        })),
        pivot: { rows: ['Year'], columns: [], measure: 'Changed', aggregation: 'single' },
      },
      {
        id: 'patchCauses',
        label: 'Young forest by source',
        chart: 'stacked',
        stackBy: 'Cause',
        description:
          context +
          '. Fire and harvest overlap counts once. Other records and planned cuts each add only uncovered area, in that order.',
        fields: [year, text('Cause', 'Source'), numeric('Area', 'Young forest', 'ha')],
        rows: methods.annual.flatMap((r) =>
          Object.entries({
            'Harvest only': r.harvest,
            'Fire only': r.fire,
            'Harvest and fire': r.overlap,
            'Other records': r.other,
            'Additional planned': r.planned,
          }).map(([Cause, Area]) => ({ Year: r.year, Cause, Area })),
        ),
        pivot: { rows: ['Year'], columns: ['Cause'], measure: 'Area', aggregation: 'single' },
      },
    )
  }
  const ground = methods.answer?.ground
  if (ground) {
    const source = methods.habitat?.name ?? 'Whole study window'
    const treatment = methods.habitat?.protect ? 'Mapped areas retained inside the selected block.' : ''
    results.push({
      id: 'patchHabitat',
      label: 'Habitat and edge',
      chart: 'bars',
      description:
        context +
        ' · ' +
        methods.shown.year +
        ' · ' +
        methods.edge +
        ' m · ' +
        source +
        '. ' +
        treatment +
        ' Local geometry screen. Field verification required.',
      fields: [
        text('Scenario', 'Scenario'),
        numeric('Interior', 'Interior', 'ha'),
        numeric('Edge', 'Edge zone', 'ha'),
        numeric('Open', 'Openings', 'ha'),
        numeric('Exposed', 'Exposed boundary', 'm'),
        numeric('Pieces', 'Interior pieces'),
        numeric('Study', 'Study area', 'ha'),
      ],
      rows: (
        [
          ['Without block', ground.before],
          ['With block', ground.after],
        ] as const
      ).map(([Scenario, r]) => ({
        Scenario,
        Interior: r.ha,
        Edge: r.edgeHa,
        Open: r.openingHa,
        Exposed: r.edgeM,
        Pieces: r.pieces,
        Study: ground.studyHa,
      })),
      pivot: { rows: ['Scenario'], columns: [], measure: 'Interior', aggregation: 'single' },
    })
  }
  return results
}

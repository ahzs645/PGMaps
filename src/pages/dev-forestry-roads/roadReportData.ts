/** Tables for the report designer. Read the same records as the cost and station sheets. */
import type { ReportDataset, ReportField } from '@pgmaps/geo-toolkit/visualizations'
import { calculatedAlignment } from './analysisResult'
import { costBreakdownRows } from './costBreakdownRows'
import { projectCurrency } from './costPlaces/projectLocation'
import { materialPlanMissing } from './engineeringTypes'
import { issueLine, PLANNING_CAVEAT, type IssueStamp } from './projectIssue'
import { quantitySchedule } from './quantitySchedule'
import { orderedReportSections, reportIncludes, type ReportSectionId } from './reportContents'
import { formatStationLabel } from './roadStationing'
import type { TransportResult } from './transportPlan'
import type { Alignment, RoadAnalysis, RoadProject } from './types'

const category = (key: string, label = key): ReportField => ({ key, label, type: 'string' })
const measure = (key: string, label: string, unit?: string, additive = false, decimals = 2): ReportField => ({
  key,
  label,
  unit,
  additive,
  decimals,
  type: 'number',
})
const year = measure('Year', 'Year', undefined, false, 0)
const road = category('Road')
const km = (key: string, label: string, additive = false) => measure(key, label, 'km', additive, 3)
const m3 = (key: string, label: string) => measure(key, label, 'm³', true)

export function transportReportData(result: TransportResult, currency: string): ReportDataset[] {
  const datasets: ReportDataset[] = [
    {
      id: 'road-transport',
      label: 'Annual transport costs',
      description: [
        'Scheduled roads only. Construction at opening uses covered quantities. Maintenance starts that year. Timber freight uses entered rates.',
        ...result.notes,
      ].join(' '),
      fields: [year, road, category('Category'), measure('Amount', 'Cost', currency, true)],
      rows: result.costs,
      pivot: { rows: ['Year'], columns: ['Category'], measure: 'Amount', aggregation: 'sum' },
      chart: 'stacked',
    },
    {
      id: 'road-network',
      label: 'Network development',
      description:
        'Length of scheduled alignments in service at year end. Cumulative length assumes no closures or overlap.',
      fields: [
        year,
        km('Built', 'New length', true),
        km('Open', 'In service'),
        measure('Roads', 'Open roads', undefined, false, 0),
      ],
      rows: result.network,
      pivot: { rows: ['Year'], columns: [], measure: 'Open', aggregation: 'single' },
      chart: 'lines',
    },
  ]
  if (result.deliveries.length)
    datasets.push({
      id: 'road-deliveries',
      label: 'Mill allocations',
      description:
        'Lowest total timber freight cost for the supplied mill rates, eligible lots and shared annual capacities. No route or seasonal availability check.',
      fields: [
        year,
        road,
        category('Product'),
        category('Mill'),
        m3('Volume', 'Delivered'),
        measure('Rate', 'Rate', currency + '/m³'),
        measure('Freight', 'Freight', currency, true),
      ],
      rows: result.deliveries,
      pivot: { rows: ['Year', 'Product'], columns: ['Mill'], measure: 'Volume', aggregation: 'sum' },
      chart: 'stacked',
    })
  if (result.utilization.length)
    datasets.push({
      id: 'road-capacity',
      label: 'Mill capacity',
      description:
        'Delivered volume as a share of each mill’s annual capacity across all products. A zero-capacity mill has no utilization percentage.',
      fields: [
        year,
        category('Mill'),
        m3('Capacity', 'Capacity'),
        m3('Received', 'Received'),
        m3('Spare', 'Remaining'),
        measure('Utilization', 'Capacity used', '%'),
      ],
      rows: result.utilization,
      pivot: { rows: ['Year'], columns: ['Mill'], measure: 'Utilization', aggregation: 'single' },
      chart: 'matrix',
    })
  return datasets
}

/** Same contents and ordering as the active road's report. Summary figures always print. */
export function roadReportData(project: RoadProject, entered: Alignment, analysis: RoadAnalysis): ReportDataset[] {
  const alignment = calculatedAlignment(entered, analysis)
  const settings = project.reportSettings
  const currency = projectCurrency(project.costLocation)
  const amount = measure('Amount', 'Cost', currency, true)
  const grouped: Partial<Record<ReportSectionId, ReportDataset[]>> = {}
  const include = reportIncludes(settings?.omittedSections)
  const coverage = `${analysis.coveragePercent.toFixed(1)}% section coverage`
  const basis = analysis.curvatureCorrection?.applied ? 'Curve-corrected volumes.' : 'Volumes use average end areas.'
  if (include('engineering')) {
    const costs = costBreakdownRows({ analysis, alignment, settings: project.settings })
    grouped.engineering = [
      {
        id: 'road-costs',
        label: 'Construction cost breakdown',
        description: `${coverage}. ${basis} Includes priced construction items and contingency. Earthworks haul is separate from timber freight.`,
        fields: [
          category('Item'),
          amount,
          measure('Quantity', 'Quantity'),
          category('Unit'),
          measure('Rate', 'Unit rate'),
          category('Basis'),
        ],
        rows: [...costs.rows, ...(costs.contingency ? [costs.contingency] : [])].map((r) => ({
          Item: r.item,
          Amount: r.amountText ? null : r.amount,
          Quantity: r.quantity,
          Unit: r.unit,
          Rate: r.rate?.value ?? null,
          Basis: r.note ?? r.amountText ?? null,
        })),
        pivot: { rows: ['Item'], columns: [], measure: 'Amount', aggregation: 'sum' },
        chart: 'bars',
      },
    ]
    if (analysis.engineering?.materials.length)
      grouped.engineering.push({
        id: 'road-materials',
        label: 'Ground materials',
        description: `${coverage}. ${basis} Bank cut and compacted material are measured on different bases.`,
        fields: [
          category('Material'),
          category('Purpose'),
          m3('Cut', 'Bank cut'),
          m3('Usable', 'Usable compacted'),
          m3('Unusable', 'Unusable bank'),
          measure('Cost', 'Excavation cost', currency, true),
        ],
        rows: analysis.engineering.materials.map((m) => ({
          Material: m.name,
          Purpose: m.purpose,
          Cut: m.bankCutM3,
          Usable: m.usableCompactedM3,
          Unusable: m.unusableBankM3,
          Cost: m.excavationCost,
        })),
        pivot: { rows: ['Material'], columns: ['Purpose'], measure: 'Cut', aggregation: 'sum' },
        chart: 'stacked',
      })
  }
  if (include('quantity-schedule'))
    grouped['quantity-schedule'] = [
      {
        id: 'road-quantities',
        label: 'Construction quantities',
        description: `${coverage}. ${basis} The unit column identifies the basis for each item.`,
        fields: [category('Item'), category('Unit'), measure('Quantity', 'Quantity'), category('Basis')],
        rows: quantitySchedule(analysis, project.settings).map((q) => ({
          Item: q.item,
          Unit: q.unit,
          Quantity: q.quantity,
          Basis: q.basis,
        })),
        pivot: { rows: ['Item', 'Unit'], columns: [], measure: 'Quantity', aggregation: 'single' },
        chart: 'none',
      },
    ]
  if (include('station-schedule')) {
    // Retain each station, including gaps. Default to a readable number of distribution groups on long roads.
    const step = Math.max(100, Math.ceil(analysis.length / 2500) * 100)
    grouped['station-schedule'] = [
      {
        id: 'road-stations',
        label: 'Station schedule',
        description: `Stations grouped by ${step} m of chainage. ${basis} Interval volumes end at the named station. Incomplete intervals stay blank.`,
        fields: [
          category('Station'),
          measure('Chainage', 'Chainage', 'm'),
          measure('Reach', 'From chainage', 'm', false, 0),
          measure('Ground', 'Ground', 'm'),
          measure('Design', 'Design', 'm'),
          measure('Grade', 'Grade', '%'),
          m3('Cut', 'Interval cut'),
          m3('Fill', 'Interval fill'),
          measure('Mass', 'Cumulative mass', 'm³'),
          { key: 'Complete', type: 'boolean', label: 'Complete section' },
        ],
        rows: analysis.stations.map((s) => ({
          Station: formatStationLabel(s.chainage, analysis.stationing ?? alignment.stationing),
          Chainage: s.chainage,
          Reach: Math.floor(s.chainage / step) * step,
          Ground: s.groundElevation,
          Design: s.designElevation,
          Grade: s.gradePercent,
          Cut: s.cutVolumeM3,
          Fill: s.fillVolumeM3,
          Mass: s.massM3,
          Complete: s.complete,
        })),
        pivot: { rows: ['Reach'], columns: [], measure: 'Grade', aggregation: 'median' },
        chart: 'box',
      },
    ]
  }
  const summary: ReportDataset = {
    id: 'road-summary',
    label: 'Road totals',
    description: `Construction estimate on covered quantities. ${basis}`,
    fields: [
      road,
      km('Length', 'Length'),
      measure('Coverage', 'Coverage', '%'),
      m3('Cut', 'Cut'),
      m3('Fill', 'Fill'),
      m3('Surface', 'Surfacing'),
      amount,
    ],
    rows: [
      {
        Road: alignment.name,
        Length: analysis.length / 1000,
        Coverage: analysis.coveragePercent,
        Cut: analysis.cutVolumeM3,
        Fill: analysis.fillVolumeM3,
        Surface: analysis.surfaceVolumeM3,
        Amount: analysis.estimatedCost,
      },
    ],
    pivot: { rows: ['Road'], columns: [], measure: 'Amount', aggregation: 'single' },
    chart: 'none',
  }
  return [...orderedReportSections(settings?.sectionOrder).flatMap((id) => grouped[id] ?? []), summary]
}

export function roadReportContext(
  project: RoadProject,
  alignment: Alignment,
  analysis: RoadAnalysis,
  stamp: IssueStamp,
) {
  return [
    issueLine(stamp, project.reportSettings?.emptyFields),
    stamp.note,
    `Active road ${alignment.name} · ${analysis.coveragePercent.toFixed(1)}% section coverage · ${project.terrain.name}`,
    analysis.crossingEstimate?.complete === false ? 'Includes only priced crossings' : '',
    analysis.engineering && materialPlanMissing(analysis.engineering.haul)
      ? 'Earthworks haul, borrow and waste omitted because material allocation is unresolved'
      : '',
    projectCurrency(project.costLocation),
    PLANNING_CAVEAT,
  ]
    .filter(Boolean)
    .join(' · ')
}

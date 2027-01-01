import { csvRows } from '@pgmaps/geo-toolkit/export'
import type { BuildingSummary, BuildingUseSummary } from '@pgmaps/geo-toolkit/planning'
import type { GroundComparison } from '../ground'
import {
  ACCESS_SOURCES,
  farthestDistance,
  homeCapacity,
  recordsPerHectare,
  streetKmPerKm2,
  supportedFloorArea,
  withinRadius,
  type ScanContext,
  type AccessDistances,
} from './analysis'
import type { Study } from '../types'

type Value = number | null

function metric(label: string, unit: string, existing: Value, proposed: Value, method = '', comparable = true) {
  const change = existing == null || proposed == null || !comparable ? null : proposed - existing
  return { label, unit, existing, proposed, change, method }
}

/** The sidebar and download use the same numeric comparison, before rounding. */
export function comparisonRows(a: BuildingSummary, b: BuildingSummary) {
  const complete = !a.missingFloors && !b.missingFloors
  const floors =
    'From reported floors or rounded height estimates. Partial totals omit missing records and withhold change.'
  return [
    metric(
      'Buildings',
      'records',
      a.count,
      b.count,
      'Intersecting records. Roof candidates may be parts of a building.',
    ),
    metric(
      'Footprint',
      'm²',
      a.footprintM2,
      b.footprintM2,
      'Sum inside site. Overlapping footprints count independently.',
    ),
    metric('Coverage', 'ratio', a.coverage, b.coverage, 'Footprint sum divided by site area.'),
    metric('Floor area', 'm²', supportedFloorArea(a), supportedFloorArea(b), floors, complete),
    metric('Floor area ratio', 'ratio', a.far, b.far, 'Floor area divided by site area. ' + floors, complete),
  ]
}

export function densityRow(a: BuildingSummary, b: BuildingSummary, areaM2: number) {
  return metric(
    'Records per hectare',
    'records/ha',
    recordsPerHectare(a.count, areaM2),
    recordsPerHectare(b.count, areaM2),
  )
}

function groundRows({ existing, proposed }: GroundComparison) {
  const a = 'error' in existing ? null : existing
  const b = 'error' in proposed ? null : proposed
  const note = [
    'Ground overlays use a common scale at the site centre.',
    'error' in existing && `Existing result unavailable. ${existing.error}`,
    'error' in proposed && `Proposed result unavailable. ${proposed.error}`,
  ]
    .filter(Boolean)
    .join(' ')
  return [
    metric(
      'Net coverage',
      'ratio',
      a?.netCoverage ?? null,
      b?.netCoverage ?? null,
      `Ground under mapped footprints divided by site area. ${note}`,
    ),
    metric(
      'Ground under footprints',
      'm²',
      a?.coveredM2 ?? null,
      b?.coveredM2 ?? null,
      `Union of mapped footprints inside the site, counting overlaps once. ${note}`,
    ),
    metric(
      'Repeated footprint area',
      'm²',
      a?.repeatedM2 ?? null,
      b?.repeatedM2 ?? null,
      `Additional area counted by summing records separately. ${note}`,
    ),
    metric(
      'Outside mapped footprints',
      'm²',
      a?.uncoveredM2 ?? null,
      b?.uncoveredM2 ?? null,
      `May include roads and unrecorded buildings. ${note}`,
    ),
  ]
}

interface ReportOptions {
  study: Study
  ground: GroundComparison
  existing: BuildingSummary
  proposed: BuildingSummary
  context: ScanContext | null
  existingAccess: AccessDistances | null
  proposedAccess: AccessDistances | null
  radiusM: number
  grossM2PerHome: number | null
}

export function siteCsv({
  study,
  ground,
  existing: a,
  proposed: b,
  context,
  existingAccess,
  proposedAccess,
  radiusM,
  grossM2PerHome,
}: ReportOptions) {
  const fixed = (label: string, unit: string, value: Value, method: string) => metric(label, unit, value, value, method)
  const rows = [
    fixed('Site area', 'm²', study.areaM2, 'Both scenarios use the same boundary.'),
    fixed('Floor height', 'm', study.floorHeightM, 'Assumption for missing floors when height is available.'),
    ...comparisonRows(a, b),
    ...groundRows(ground),
    densityRow(a, b, study.areaM2),
    metric('Reported floors', 'records', a.knownFloors, b.knownFloors),
    metric('Estimated floors', 'records', a.estimatedFloors, b.estimatedFloors),
    metric('Missing floors', 'records', a.missingFloors, b.missingFloors),
    metric('Mean layers', 'floors', a.layers, b.layers, 'Footprint-weighted among records with usable floors.'),
    metric('Reported height', 'records', a.heightCount, b.heightCount),
    metric('Mean height', 'm', a.meanHeightM, b.meanHeightM, 'Supplied heights only.'),
    metric('Maximum height', 'm', a.maxHeightM, b.maxHeightM, 'Supplied heights only.'),
    metric(
      'Use mix',
      'index',
      a.mix,
      b.mix,
      'Shannon entropy of floor area normalized over known uses in each scenario.',
      false,
    ),
  ]
  const byUse = (summary: BuildingSummary) =>
    new Map(summary.byUse.map((group) => [group.use?.toLowerCase() ?? null, group]))
  const before = byUse(a)
  const after = byUse(b)
  const area = (group?: BuildingUseSummary) => (group ? supportedFloorArea(group) : 0)
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const x = before.get(key)
    const y = after.get(key)
    const name = x?.use ?? y?.use ?? 'Unspecified'
    rows.push(
      metric(
        `Buildings · ${name}`,
        'records',
        x?.count ?? 0,
        y?.count ?? 0,
        'Mixed buildings count once per use present.',
      ),
      metric(`Footprint · ${name}`, 'm²', x?.footprintM2 ?? 0, y?.footprintM2 ?? 0, 'Ground-floor use only.'),
      metric(
        `Floor area · ${name}`,
        'm²',
        area(x),
        area(y),
        'Includes assigned levels and other floors with this building use. Excludes missing floor counts.',
        !x?.missingFloors && !y?.missingFloors,
      ),
    )
  }
  if (grossM2PerHome !== null) {
    rows.push(
      fixed('Gross area per home', 'm²', grossM2PerHome, 'User assumption.'),
      metric(
        'Housing capacity',
        'homes',
        homeCapacity(a, grossM2PerHome),
        homeCapacity(b, grossM2PerHome),
        'Whole homes from Residential floor space, including assigned floors in mixed buildings. Excludes floors labelled Mixed use or unknown.',
      ),
    )
  }
  rows.push(
    fixed('Street and path length', 'm', context?.streetsM ?? null, 'OpenStreetMap network length inside the site.'),
    fixed(
      'Network density',
      'km/km²',
      streetKmPerKm2(context?.streetsM ?? null, study.areaM2),
      'Street and path length divided by site area.',
    ),
    fixed('Cycle network length', 'm', context?.cyclingM ?? null, 'Prince George inventory inside the site.'),
    fixed(
      'Park and open space',
      'm²',
      context?.parksM2 ?? null,
      'Summed Prince George polygons including undeveloped land.',
    ),
    fixed('Mapped trees', 'records', context?.trees ?? null, 'Prince George inventory points inside the site.'),
    fixed('Transit stops', 'records', context?.stops ?? null, 'Prince George inventory points inside the site.'),
    fixed(
      'Access radius',
      'm',
      radiusM,
      'Straight-line distance from the centre of each full footprint’s bounds. Includes features outside the site.',
    ),
  )
  const access = {
    stops: { label: 'transit', method: 'Nearest mapped transit stop. Service is unverified.' },
    trees: { label: 'mapped trees', method: 'Nearest municipal tree point. Tree coverage is incomplete.' },
    parks: {
      label: 'parks and open space',
      method:
        'Zero inside, otherwise distance to the nearest polygon boundary. Includes undeveloped land. Entrances and access are unverified.',
    },
  }
  for (const key of ACCESS_SOURCES) {
    const x = existingAccess?.[key],
      y = proposedAccess?.[key]
    const { label, method } = access[key]
    rows.push(
      metric(
        `Buildings near ${label}`,
        'records',
        withinRadius(x, radiusM),
        withinRadius(y, radiusM),
        `Within the access radius. ${method}`,
      ),
      metric(
        `Farthest from ${label}`,
        'm',
        farthestDistance(x)?.metres ?? null,
        farthestDistance(y)?.metres ?? null,
        `Maximum distance to the closest feature. ${method}`,
      ),
    )
  }
  return csvRows(
    [
      ['Indicator', 'Unit', 'Existing', 'Proposed', 'Change', 'Method'],
      ...rows.map(({ label, unit, existing, proposed, change, method }) => [
        label,
        unit,
        existing,
        proposed,
        change,
        method,
      ]),
    ],
    { bom: true },
  )
}

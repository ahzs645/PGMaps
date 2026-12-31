import { CLUSTER_COLORS, CLUSTER_LABELS, CLUSTER_MAP_CLASSES } from '../../maps/scorebuilder/lib/spatialPatternView'
import type { CanueVariableSelection } from '../../maps/pgdata/canueV2'
import type { CanueColorScale } from '../../maps/pgdata/canue/timelineScale'
import { WALKABILITY_SCORE_COLORS } from '../../maps/pgdata/walkabilityFactors'
import { RESIDUAL_GRADIENT } from '../../maps/scorebuilder/lib/correlationColors'
import { censusLegend, censusMissing } from './censusLegend'
import { COLOR_SCALES } from '@pgmaps/geo-toolkit/map/map-styles'
import {
  calculateCorrectedPm25,
  CORRECTION_MODEL_OPTIONS,
  DEFAULT_CORRECTION_MODEL,
} from '../../maps/airquality/lib/corrections'
import type { AirQualityCorrectionModel } from '../../maps/airquality/types'
import { getScorePaletteProfile } from '../../maps/scorebuilder/constants/palettes'
import { monitorNetworks } from './airLegend'
import { CANUE_SCALE_COLORS } from '../../maps/pgdata/canue/paint'
import { hexToRgb, rgbToHex } from '@pgmaps/geo-toolkit/scales/color'
import { openingViews, BIVARIATE_3X3_PALETTE } from './defaults'
import { getCrimeCategory, CRIME_CATEGORY_COLORS } from '../../maps/pgdata/constants'
import { getSpeciesColor } from './wildlifeLegend'
import { assessmentAt } from './assessmentHistory'
import { assessmentBand, assessmentLegend } from './assessmentLegend'
import { EV_LEVELS, evLevel } from './evLegend'
import { heatLayers } from './heatLegend'
import { remediationSite, geometrySymbol, type LegendEntry } from './legend'
import {
  DEFAULT_YEAR,
  droughtMissing,
  DROUGHT_LEVELS,
  droughtPaint,
  reportsInRange,
  droughtRangeLabel,
  selectBasinReport,
} from '../../maps/drought/constants'
import { getHazardBandIndex, hazardBands, violationBands, foodTitles } from './foodBands'
import { explorerLayers } from './explorer'
import { getViolationBucketIndex } from '../../maps/foodmap/violationBuckets'
import {
  foodRating,
  inspectionPeriod,
  foodView,
  parseInspectionDate,
  violationWindow,
  type TimelinePlace,
} from './foodView'
import type { MapAppId } from './catalogue'
import { months, type Reading } from './insights'
import type { ColorMetric } from '../../maps/bcassessment/types'
import type { Place } from './places'

/** A portable map selection. Dates are the actual report keys, never row numbers in a second series. */
export type ColourChoice =
  | {
      kind: 'canueData'
      grid?: {
        selection: CanueVariableSelection
        scale: CanueColorScale
        km: number
        months: CanueVariableSelection[]
        fixed: boolean
      }
      family: string
      year: number
      level: string
      property: string
      measure: string
      month: string | null
      label: string
      unit: string
      period: string
      values: ReadonlyMap<string, number>
      scale?: { low: number; high: number }
    }
  /** A past year is of the total assessed value: the records keep no other history. */
  | { kind: 'assessment'; year?: number; metric?: ColorMetric }
  | { kind: 'canue'; series: number; index: number; fixed?: boolean; annual?: boolean }
  | {
      kind: 'variable'
      category: string
      vector: string
      label: string
      level: string
      values: ReadonlyMap<string, Reading>
    }
  | { kind: 'census'; ages: boolean; index: number }
  | { kind: 'drought'; date: string; annual?: boolean; range?: { from: string; to: string } }
  | { kind: 'food'; index: number }
  | { kind: 'hazard' }
  | { kind: 'crime'; from: string; to: string; category: string }
  | { kind: 'correction'; model: AirQualityCorrectionModel }
  | { kind: 'air'; date: string; days?: number; readings: Record<string, Reading> }
  | { kind: 'trail'; name: string; start: number[]; lng: number; lat: number; meters: number; elevation: number }

type Key = Omit<LegendEntry, 'symbol' | 'count'>
export type LegendBin = LegendEntry & { count: number }
type Scale = {
  exact?: (p: Place) => string | undefined
  violationBands?: boolean
  title: string
  subtitle: string
  period?: string
  ends?: [string, string]
  keys: Key[]
  classify: (p: Place) => number
  reading?: (p: Place) => string
  measurementLabel?: string
  measurement?: (p: Place) => Reading | undefined
  unit?: string
}
const missing: Key = { noData: true, color: '#87939f', label: 'No reading' }
const blues = ['#c6edf1', '#76c7ce', '#249da8', '#176791', '#25366f']
const gold = ['#fff0b0', '#febc62', '#fa844c', '#c94457', '#761b56']
const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
export const ageLabels = ['0–14', '15–64', '65+']
export const censusLabels = ['Residents', 'Households', 'Dwellings']
export const inspectionLabels = ['Inspections', 'Critical', 'Other']
export function inspectionCounts(p: Place): Reading[] {
  const history = p.facts?.inspections
  const sum = (key: 'critical' | 'other') =>
    history?.length && history.every((i) => i[key] != null) ? history.reduce((n, r) => n + r[key]!, 0) : null
  return [history?.length ?? null, sum('critical'), sum('other')]
}
export function stationKey(p: Place) {
  const station = p.facts?.station
  return station ? station.network + '/' + station.id : ''
}
function numeric(
  title: string,
  subtitle: string,
  unit: string,
  cuts: number[],
  value: (p: Place) => Reading | undefined,
  colors: readonly string[] = blues,
): Scale {
  const keys = colors.map((color, i) => ({
    color,
    label: !cuts.length
      ? 'All readings'
      : i === 0
        ? '< ' + number(cuts[0])
        : i === cuts.length
          ? number(cuts[i - 1]) + '+'
          : number(cuts[i - 1]) + ' – <' + number(cuts[i]),
  }))
  const scale = unit ? [subtitle, unit].filter(Boolean).join(' · ') : subtitle
  return {
    title,
    subtitle: scale,
    period: subtitle,
    ends: cuts.length ? [keys[0].label, keys[keys.length - 1].label] : undefined,
    keys,
    classify(p) {
      const n = value(p)
      if (n == null || !Number.isFinite(n)) return -1
      const i = cuts.findIndex((v) => n < v)
      return i < 0 ? cuts.length : i
    },
    measurement: value,
    unit,
    reading(p) {
      const v = value(p)
      return v == null || !Number.isFinite(v) ? missing.label : [number(v), unit].filter(Boolean).join(' ')
    },
  }
}
// Keep the legend compact while preserving continuous and bivariate web colours on the actual shapes.
const amber = COLOR_SCALES.amber
function ranged(
  domain: Place[],
  title: string,
  subtitle: string,
  unit: string,
  value: NonNullable<Scale['measurement']>,
  colors: readonly string[] = amber,
  extent?: { min: number; max: number },
): Scale {
  const values = domain.map(value).filter((n): n is number => n != null && Number.isFinite(n))
  const lo = extent?.min ?? Math.min(...values),
    hi = extent?.max ?? Math.max(...values)
  if (!(hi > lo)) return numeric(title, subtitle, unit, [], value, [colors[Math.floor(colors.length / 2)]])
  const cuts = colors.slice(1).map((_, i) => lo + ((hi - lo) * (i + 1)) / colors.length)
  const result = numeric(title, subtitle, unit, cuts, value, colors)
  result.ends = [number(lo), number(hi)]
  return result
}
function threeStopGradient(colors: readonly [string, string, string]) {
  const stops = colors.map(hexToRgb)
  return function color(t: number) {
    const i = t < 0.5 ? 0 : 1
    const channel = (c: number) => Math.round(stops[i][c] + (stops[i + 1][c] - stops[i][c]) * (2 * t - i))
    return rgbToHex([channel(0), channel(1), channel(2)])
  }
}
/** One exposure ramp for a year and for a month, the web page's own. */
const canueRamp = threeStopGradient(CANUE_SCALE_COLORS)
function annualScale(domain: Place[], choice?: Extract<ColourChoice, { kind: 'canueData' }>): Scale {
  const value = (p: Place) => (choice ? (choice.values.get(p.facts?.geoUid ?? '') ?? null) : p.facts?.annualPm25)
  const values = domain.map(value).filter((n): n is number => n != null)
  const lo = choice?.scale?.low ?? Math.min(...values),
    hi = choice?.scale?.high ?? Math.max(...values),
    span = hi - lo
  return {
    ...ranged(
      domain,
      choice?.label ?? 'Annual mean PM2.5',
      choice?.period ?? String(openingViews.canue.year),
      choice?.unit ?? 'µg/m³',
      value,
      Array.from({ length: 5 }, (_, i) => canueRamp(i / 4)),
      { min: lo, max: hi },
    ),
    exact: (p) => {
      const n = value(p)
      return n == null ? 'transparent' : canueRamp(span ? Math.min(1, Math.max(0, (n - lo) / span)) : 0)
    },
  }
}
function labScale(kind: 'index' | 'density' | 'correlate', domain: Place[]): Scale {
  const value = (p: Place) => p.facts?.lab?.value
  const axis = domain[0]?.facts?.lab?.axis
  if (kind === 'correlate') {
    if (axis?.residual) {
      const residual = (p: Place) => p.facts?.lab?.residual
      const unit = axis.yUnit ?? ''
      const keys = RESIDUAL_GRADIENT.map((color, i) => ({
        color,
        label: ['Below expected', 'As expected', 'Above expected'][i],
      }))
      return {
        title: 'Residual · ' + axis.y,
        subtitle: ['Observed minus fitted', unit].filter(Boolean).join(' · '),
        keys,
        measurement: residual,
        unit,
        reading: (p) => {
          const v = residual(p)
          return v == null ? missing.label : [number(v), unit].filter(Boolean).join(' ')
        },
        classify: (p) => {
          const v = residual(p)
          return v == null ? -1 : Math.sign(v) + 1
        },
        exact: (p) => p.color,
      }
    }
    const first = axis?.x ?? 'population',
      second = axis?.y ?? 'crime'

    const levels = ['Low', 'Medium', 'High']
    const keys = BIVARIATE_3X3_PALETTE.flatMap((row, y) =>
      row.map((color, x) => ({ color, label: levels[x] + ' ' + first + ' · ' + levels[y] + ' ' + second })),
    )
    return {
      title: axis?.title ?? 'Population vs crime',
      subtitle: axis ? 'Low, medium and high thirds' : 'Density per km²',
      keys,
      classify: (p) => keys.findIndex((k) => k.color === p.color),
      reading: (p) => {
        const x = value(p),
          y = p.facts?.lab?.y
        if (x == null || y == null) return missing.label
        if (!axis) return number(x) + ' people · ' + number(y) + ' crimes per km²'
        return [first, number(x), axis.unit, '·', second, number(y), axis.yUnit].filter(Boolean).join(' ')
      },
    }
  }
  const scale =
    kind === 'density'
      ? ranged(domain, axis?.title ?? 'Monitor density', '', axis?.unit ?? 'per 1,000 km²', value)
      : ranged(
          domain,
          axis?.title ?? openingViews.labs.index,
          'Index score',
          '',
          value,
          getScorePaletteProfile(null, openingViews.labs.recipe).colors,
        )
  return { ...scale, exact: (p) => p.color }
}
export function defaultChoice(id: MapAppId, places: Place[]): ColourChoice | undefined {
  if (id === 'air') return { kind: 'correction', model: DEFAULT_CORRECTION_MODEL }
  if (id === 'canue')
    return { kind: 'canue', series: 0, index: 0, annual: places.some((p) => p.facts?.annualPm25 !== undefined) }
  if (id === 'census')
    return { kind: 'census', ages: false, index: places.some((p) => (p.facts?.census?.length ?? 0) >= 4) ? 3 : 0 }
  if (id === 'drought') {
    let latest = ''
    let preferred = ''
    for (const place of places)
      for (const [date] of place.facts?.drought ?? []) {
        if (date > latest) latest = date
        if (date.startsWith(DEFAULT_YEAR + '-') && date > preferred) preferred = date
      }
    if (latest) return { kind: 'drought', date: preferred || latest, annual: true }
  }
}
// The reference month comes from the whole feed, even after a search. Older
// downloads without dated inspections can still display current hazard ratings.
export function foodPeriod(domain: TimelinePlace[]) {
  const view = domain[0]?.inspectionPeriod
  if (view) return { start: view.start, end: view.end }
  let latest: Date | undefined
  for (const p of domain)
    for (const item of p.facts?.inspections ?? []) {
      const date = parseInspectionDate(item.date)
      if (date && Number.isFinite(date.getTime()) && (!latest || date > latest)) latest = date
    }
  if (!latest) return
  const { start, end } = violationWindow(latest, foodView.months)
  if (!start) return
  return { start, end }
}

export function foodStats(place: Place, period: { start: Date; end: Date }) {
  let total = 0,
    inspectionCount = 0,
    critical: number | null = 0
  let last: Date | undefined
  for (const inspection of place.facts?.inspections ?? []) {
    const date = parseInspectionDate(inspection.date)
    if (!date || !(date >= period.start && date <= period.end)) continue
    inspectionCount++
    total += inspection.findings.length
    critical = critical === null || inspection.critical === null ? null : critical + inspection.critical
    if (!last || date > last) last = date
  }
  return { total, inspectionCount, critical, last }
}

function violations(domain: Place[], mode: 'light' | 'dark'): Scale | undefined {
  const period = foodPeriod(domain)
  if (!period) return
  const { start, end } = period
  const stamp = (d: Date) => months[d.getMonth()] + ' ' + d.getFullYear()
  return {
    violationBands: true,
    title: foodTitles.violations,
    subtitle: stamp(start) + ' – ' + stamp(end),
    keys: violationBands(mode),
    classify(place) {
      return getViolationBucketIndex(foodStats(place, period))
    },
  }
}

function scaleFor(
  id: MapAppId,
  places: Place[],
  choice: ColourChoice | undefined,
  domain: Place[],
  mode: 'light' | 'dark',
): Scale {
  if (choice?.kind === 'canueData' && id === 'canue' && domain[0]?.facts?.boundary === choice.level)
    return annualScale(domain, choice)
  if (choice?.kind === 'canue' && id === 'canue') {
    if (choice.annual) return annualScale(domain)
    const { series, index } = choice
    const measure = domain.find((p) => p.facts?.air)?.facts?.air?.[series]
    if (measure) {
      // Within one month the city often falls inside a single fixed concentration band.
      // Compute city-wide breaks before search so filtering does not change the colours.
      const rounded = (v: Reading | undefined) => (v == null ? null : Number(v.toFixed(2)))
      const value = (p: Place) => rounded(p.facts?.air?.[series]?.values[index])
      const readings = domain
        .flatMap((p) => (choice.fixed ? (p.facts?.air?.[series]?.values.map(rounded) ?? []) : [value(p)]))
        .filter((v): v is number => v != null && Number.isFinite(v))
        .sort((a, b) => a - b)
      const cuts = [
        ...new Set(
          [1, 2, 3, 4].map((i) => readings[Math.floor((readings.length * i) / 5)]).filter((v) => v > readings[0]),
        ),
      ].filter((v) => v > readings[0] && v <= readings[readings.length - 1])
      const palette = cuts.length
        ? Array.from({ length: cuts.length + 1 }, (_, i) => canueRamp(i / cuts.length))
        : [canueRamp(0.5)]
      return numeric(measure.label, months[index] + ' 2023', measure.unit, cuts, value, palette)
    }
  }
  if (id === 'census' && (choice?.kind === 'variable' || choice?.kind === 'census')) {
    const variable = choice.kind === 'variable'
    const density = !variable && !choice.ages && choice.index === 3
    const title = variable
      ? choice.label
      : density
        ? 'Population density'
        : choice.ages
          ? 'Ages ' + ageLabels[choice.index]
          : censusLabels[choice.index]
    const unit = density ? 'people/km²' : ''
    const measurement = (p: Place) =>
      variable
        ? p.facts?.boundary === choice.level && p.facts.geoUid
          ? (choice.values.get(p.facts.geoUid) ?? null)
          : null
        : (choice.ages ? p.facts?.ages : p.facts?.census)?.[choice.index]
    const key = censusLegend(domain.map(measurement), variable ? choice.values.values() : undefined)
    return {
      title,
      subtitle: key.bands.length ? ['2021 Census', unit].filter(Boolean).join(' · ') : censusMissing.label,
      period: '2021 Census',
      measurement,
      unit,
      keys: key.bands.length ? key.bands : [censusMissing],
      ends: key.ends,
      classify: (p) => (key.bands.length ? key.index(measurement(p)) : 0),
      reading: (p) => {
        const n = measurement(p)
        return n == null || !Number.isFinite(n) ? missing.label : [number(n), unit].filter(Boolean).join(' · ')
      },
    }
  }
  if (choice?.kind === 'drought' && id === 'drought') {
    const year = choice.date.slice(0, 4)
    const levels = new Map(
      places.map((p) => {
        const series = p.facts?.drought ?? []
        const report =
          choice.annual || choice.range
            ? selectBasinReport(
                choice.range
                  ? reportsInRange(series, choice.range)
                  : series.filter(([date]) => date.startsWith(year + '-')),
                (r) => r[1],
                ([date, , end]) => Date.parse(end || date),
              )
            : series.find(([date]) => date === choice.date)
        return [p, report?.[1]]
      }),
    )
    const keys: Key[] = DROUGHT_LEVELS.map(({ level, color, label }) => ({
      label: 'Level ' + level,
      color,
      detail: label === 'Level ' + level ? undefined : label,
    }))
    const noLevel = keys.push({ ...droughtMissing.noLevel, noData: true }) - 1
    const noReport = keys.push({ ...droughtMissing.noReport, noData: true }) - 1
    return {
      title: 'Drought level',
      measurement: (p) => levels.get(p),
      subtitle: choice.range
        ? droughtRangeLabel(choice.range) + ' · Highest level'
        : choice.annual
          ? year + ' · Highest level'
          : choice.date,
      ends: ['0', '5'],
      keys,
      classify: (p) => {
        const value = levels.get(p)
        return value === undefined ? noReport : (value ?? noLevel)
      },
    }
  }
  if (choice?.kind === 'air' && id === 'air') {
    return numeric('PM2.5', choice.date + ' UTC', 'µg/m³', [5, 10, 15, 25], (p) => choice.readings[stationKey(p)], gold)
  }
  if (id === 'air') {
    const networks = monitorNetworks(domain.map((p) => p.facts?.station?.network || p.layer))
    const indices = new Map(networks.map(({ network }, i) => [network, i]))
    const model = choice?.kind === 'correction' ? choice.model : undefined
    const label = CORRECTION_MODEL_OPTIONS.find((option) => option.value === model)?.label
    function measurement(p: Place) {
      const station = p.facts?.station
      if (!model || !station) return station?.pm25
      return calculateCorrectedPm25({ pm25Recent: station.pm25, metadata: { humidity: station.humidity } }, model)
        .correctedPm25
    }
    return {
      title: 'Monitoring networks',
      measurementLabel: label ? 'PM2.5 · ' + label : 'PM2.5',
      subtitle: label ?? 'Air quality',
      measurement,
      unit: 'µg/m³',
      keys: networks.map(({ network: label, color }) => ({ label, color })),
      classify: (p) => indices.get(p.facts?.station?.network || p.layer) ?? -1,
      reading: (p) => {
        const n = measurement(p)
        return n == null ? missing.label : [label, number(n) + ' µg/m³'].filter(Boolean).join(' · ')
      },
    }
  }
  const lab = domain[0]?.facts?.lab
  if (lab?.cluster) {
    const classes = CLUSTER_MAP_CLASSES.filter(
      (key) => key !== 'none' || domain.some((p) => p.facts?.lab?.cluster?.classification === 'none'),
    )
    const metric = labScale(lab.kind, domain)
    return {
      title: 'Clusters · ' + lab.cluster.variable,
      subtitle: 'PGMaps-derived local Moran · ' + (lab.cluster.fdr ? '5% FDR' : 'p ≤ 0.05'),
      keys: classes.map((c) => ({ color: CLUSTER_COLORS[c], label: CLUSTER_LABELS[c] })),
      classify: (p) => classes.indexOf(p.facts?.lab?.cluster?.classification ?? 'none'),
      measurement: metric.measurement,
      measurementLabel: metric.title,
      unit: metric.unit,
      reading: (p) => CLUSTER_LABELS[p.facts?.lab?.cluster?.classification ?? 'none'],
    }
  }
  if (lab) return labScale(lab.kind, domain)
  if (id === 'food' || (id === 'explorer' && choice?.kind === 'food')) {
    if (choice?.kind === 'food')
      return numeric(
        ['Inspections', 'Critical violations', 'Other violations'][choice.index],
        'All recorded visits',
        '',
        [1, 3, 6, 10],
        (p) => inspectionCounts(p)[choice.index],
        gold,
      )
    if (!choice) {
      const window = violations(domain, mode)
      if (window) return window
    }
    const shown = inspectionPeriod(domain[0])
    return {
      title: foodTitles.hazard,
      subtitle: shown ? 'Through ' + shown.label : 'Food inspections',
      keys: hazardBands(mode),
      classify: (p) => getHazardBandIndex(foodRating(p)),
    }
  }
  if (choice?.kind === 'trail' && (id === 'parks' || id === 'explorer')) {
    return {
      title: choice.name,
      subtitle: number(Math.round(choice.meters)) + ' m along trail · ' + number(choice.elevation) + ' m elevation',
      keys: [
        { label: 'Selected trail', color: '#e16b16' },
        { label: 'Other trails', color: '#087468' },
        { label: 'Other places', color: '#57718a' },
      ],
      classify: (p) =>
        p.layer === 'Trails'
          ? p.title === choice.name &&
            p.geometry?.type === 'LineString' &&
            p.geometry.coordinates[0]?.every((v, i) => v === choice.start[i])
            ? 0
            : 1
          : 2,
    }
  }
  if (id === 'assessment' && places.some((p) => p.facts?.assessed !== undefined)) {
    const metric = (choice?.kind === 'assessment' && choice.metric) || 'totalAssessed'
    const year = choice?.kind === 'assessment' && metric === 'totalAssessed' ? choice.year : undefined
    const { title, bands: assessmentBands } = assessmentLegend(metric)
    const value = (p: Place) => {
      const facts = p.facts
      if (metric === 'totalLand') return facts?.parcel?.land
      if (metric === 'totalBuilding') return facts?.parcel?.building
      if (metric === 'yearBuilt') return facts?.yearBuilt
      return year === undefined ? facts?.assessed : (assessmentAt(facts?.assessmentHistory, year) ?? facts?.assessed)
    }
    const built = metric === 'yearBuilt'
    return {
      period: year === undefined ? undefined : String(year),
      title: year === undefined ? title : title + ' · ' + year,
      subtitle: built ? 'Assessment parcels' : 'Assessment parcels · CAD',
      ends: [assessmentBands[0].label, assessmentBands[assessmentBands.length - 1].label],
      keys: assessmentBands,
      classify: (p) => assessmentBand(value(p), metric),
      measurement: value,
      reading: (p) => {
        const amount = value(p)
        const current = year !== undefined && assessmentAt(p.facts?.assessmentHistory, year) === undefined
        if (amount == null) return missing.label
        return built ? String(amount) : '$' + number(amount) + (current ? ' · current value' : '')
      },
      unit: built ? '' : 'CAD',
    }
  }
  if (id === 'crime') {
    if (choice?.kind === 'crime')
      return {
        title: choice.category || 'Reports',
        subtitle: choice.from === choice.to ? choice.from : choice.from + ' – ' + choice.to,
        keys: [
          { label: 'In selected period', color: '#bb3d40' },
          { label: 'Other reports', color: '#72849b' },
        ],
        classify: (p) =>
          p.facts?.day &&
          p.facts.day >= choice.from &&
          p.facts.day <= choice.to &&
          (!choice.category || p.title === choice.category)
            ? 0
            : 1,
      }
    const types = Object.keys(CRIME_CATEGORY_COLORS) as (keyof typeof CRIME_CATEGORY_COLORS)[]
    return {
      title: 'Crime reports',
      subtitle: 'Incident category',
      keys: types.map((label) => ({ label, color: CRIME_CATEGORY_COLORS[label] })),
      classify: (p) => types.indexOf(getCrimeCategory(p.title)),
    }
  }
  if (id === 'remediation')
    return { title: remediationSite.label, subtitle: '', keys: [remediationSite], classify: () => 0 }
  if (id === 'wars') {
    const counts = new Map<string, number>()
    for (const p of places) counts.set(p.title, (counts.get(p.title) ?? 0) + 1)
    const species = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
    const indices = new Map(species.map((name, i) => [name, i]))
    return {
      title: 'Wildlife collisions',
      subtitle: 'Reports by species',
      keys: species.map((label) => ({ label, color: getSpeciesColor(label) })),
      classify: (p) => indices.get(p.title) ?? -1,
    }
  }
  if (id === 'ev') {
    return {
      title: 'Charging levels',
      subtitle: 'Station inventory',
      keys: EV_LEVELS,
      classify: (p) => evLevel(p.facts?.charger?.fast, p.facts?.charger?.level2),
    }
  }
  const community = places.find((p) => p.facts?.community)?.facts?.community
  if (community && id === 'walkability') {
    const score = (p: Place) => p.facts?.community?.value
    const colors = threeStopGradient(WALKABILITY_SCORE_COLORS)
    const scores = domain.map(score).filter((v): v is number => v != null && Number.isFinite(v))
    const min = Math.min(...scores),
      span = Math.max(...scores) - min || 1
    return {
      ...ranged(
        domain,
        community.label,
        'Communities',
        '',
        score,
        Array.from({ length: 5 }, (_, i) => colors(i / 4)),
      ),
      exact: (p) => {
        const value = score(p)
        return value == null ? undefined : colors((value - min) / span)
      },
    }
  }
  if (community) return numeric(community.label, 'Communities', '', community.cuts, (p) => p.facts?.community?.value)
  const titles: Partial<Record<MapAppId, string>> = {
    parks: 'Parks & Trails',
    transit: 'Transit layers',
    network: 'ISED site operators',
    openLitterMap: 'Litter categories',
    water: places.some((p) => p.facts?.water?.kinds) ? 'Notices by type' : 'Facilities by hazard',
    flood: 'Station return periods',
    monitoring: 'Kind of site',
    bcer: 'Well orientation',
  }
  const title = titles[id]
  if (title && places.some((p) => p.legendLabel)) {
    const category = (p: Place) => p.legendLabel || p.layer
    const categories = new Map<string, Place>()
    for (const place of places) if (!categories.has(category(place))) categories.set(category(place), place)
    const ordered = [...categories.entries()].sort(
      ([, a], [, b]) => (a.legendOrder ?? Number.MAX_SAFE_INTEGER) - (b.legendOrder ?? Number.MAX_SAFE_INTEGER),
    )
    const positions = new Map(ordered.map(([label], index) => [label, index]))
    return {
      title,
      subtitle: '',
      keys: ordered.map(([label, p]) => ({
        label,
        color: p.color ?? missing.color,
        ...(id === 'transit' || id === 'parks' ? { group: p.layer } : {}),
      })),
      classify: (p) => positions.get(category(p)) ?? -1,
    }
  }
  if (id === 'heatShade') {
    const classes: Record<string, (typeof heatLayers)[number]> = {
      Trees: heatLayers[0],
      Forest: heatLayers[1],
      Facilities: heatLayers[2],
    }
    const names = [...new Set(places.map((p) => p.layer))]
    return {
      title: 'Heat & Shade',
      subtitle: 'Trees, forests and facilities',
      keys: names.map((name) => ({ ...(classes[name] ?? { label: name, color: missing.color }), layer: name })),
      classify: (p) => names.indexOf(p.layer),
    }
  }
  const layers = [...new Set(places.map((p) => p.layer))]
  // Layer identity and fallback colours survive hiding a preceding layer.
  const order = domain === places ? layers : [...new Set(domain.map((p) => p.layer))]
  const colors = ['#245fb0', '#09816f', '#ba551c', '#7446a6', '#b3395d', '#857120']
  return {
    title: layers.length === 1 ? layers[0] : 'Map layers',
    subtitle: '',
    keys: layers.map((label) => ({
      label,
      layer: label,
      color:
        (id === 'explorer' ? Object.values(explorerLayers).find((d) => d.layer === label)?.color : undefined) ??
        places.find((p) => p.layer === label)?.color ??
        colors[Math.max(0, order.indexOf(label)) % colors.length],
    })),
    classify: (p) => layers.indexOf(p.layer),
  }
}

// MapLibre Android reads the first item of a `match` label list as a string, so a list of row
// numbers is rejected there and the layer keeps its last colour. Text labels work on every client.
type RowLabel = ['to-string', ['get', 'row']]
const rowLabel: RowLabel = ['to-string', ['get', 'row']]

/** The same classification supplies the feature colours, scale, counts and record readout.
 * Each slider step only changes paint. Point charts switch out of cluster mode on first selection. */
export function mapColours(
  id: MapAppId,
  places: Place[],
  choice?: ColourChoice,
  domain: Place[] = places,
  dark = false,
) {
  const scale = scaleFor(id, places, choice, domain, dark ? 'dark' : 'light')
  const bins: LegendBin[] = scale.keys.map((k) => ({ ...k, count: 0 }))
  const missingBin = id === 'census' ? censusMissing : missing
  const indices: number[][] = bins.map(() => [])
  const keys = places.map((p, row) => {
    let i = scale.classify(p)
    if (!scale.keys[i]) {
      i = scale.keys.length
      if (!bins[i]) {
        bins.push({ ...missingBin, count: 0 })
        indices.push([])
      }
    }
    indices[i].push(row)
    const symbol = geometrySymbol(p.geometry?.type)
    if (!bins[i].count) bins[i].symbol = symbol
    else if (bins[i].symbol !== symbol) bins[i].symbol = undefined
    bins[i].count++
    const exact = scale.exact?.(p)
    return exact ? { ...bins[i], color: exact } : bins[i]
  })
  // Use a solid paint for one class, and the largest class as fallback for the other rows.
  const byColor = new Map<string, number[]>()
  keys.forEach(({ color }, i) => {
    const rows = byColor.get(color)
    if (rows) rows.push(i)
    else byColor.set(color, [i])
  })
  const groups = Array.from(byColor, ([color, rows]) => ({ color, rows }))
  const largest = groups.reduce((a, b) => (b.rows.length > a.rows.length ? b : a), {
    color: missing.color,
    rows: [] as number[],
  })
  const fallback = largest.color
  const cases = groups.filter((g) => g !== largest)
  const [first, ...rest] = cases
  const paint: string | ['match', RowLabel, string[], string, ...(string[] | string)[], string] = first
    ? [
        'match',
        rowLabel,
        first.rows.map(String),
        first.color,
        ...rest.flatMap(({ rows, color }) => [rows.map(String), color]),
        fallback,
      ]
    : fallback
  const unreported = id === 'drought' ? indices.flatMap((rows, i) => (bins[i].noData ? rows : [])) : []
  const basinLine: string | ['match', RowLabel, string[], string, string] = unreported.length
    ? ['match', rowLabel, unreported.map(String), droughtPaint.noLevelLine, droughtPaint.lineColor]
    : droughtPaint.lineColor
  return {
    basinLine,
    bands: scale.violationBands ? keys.map((key) => bins.indexOf(key)) : undefined,
    measurement: scale.measurement,
    measurementLabel: scale.measurementLabel ?? scale.title,
    unit: scale.unit,
    title: scale.title,
    subtitle: scale.subtitle,
    period: scale.period ?? scale.subtitle,
    ends: scale.ends,
    bins,
    keys,
    paint,
    describe: (p: Place) => scale.reading?.(p) ?? scale.keys[scale.classify(p)]?.label ?? missing.label,
  }
}
export type MapColours = ReturnType<typeof mapColours>

import { DEFAULT_YEAR, DROUGHT_LEVELS, droughtPaint, selectBasinReport } from '../../maps/drought/constants'
import { getHazardBandIndex, HAZARD_RATINGS } from './foodBands'
import { explorerLayers } from './explorer'
import { getViolationBucketIndex, VIOLATION_BUCKET_STYLES } from '../../maps/foodmap/violationBuckets'
import { foodView, parseInspectionDate, violationWindow } from './foodView'
import { HAZARD_HEX_COLORS } from '../../maps/foodmap/hazard'
import type { MapAppId } from './catalogue'
import { months, type Reading } from './insights'
import type { Place } from './places'

/** A portable map selection. Dates are the actual report keys, never row numbers in a second series. */
export type ColourChoice =
  | { kind: 'canue'; series: number; index: number; fixed?: boolean }
  | { kind: 'census'; ages: boolean; index: number }
  | { kind: 'drought'; date: string; annual?: boolean }
  | { kind: 'food'; index: number }
  | { kind: 'hazard' }
  | { kind: 'crime'; from: string; to: string; category: string }
  | { kind: 'air'; date: string; days?: number; readings: Record<string, Reading> }
  | { kind: 'trail'; name: string; start: number[]; lng: number; lat: number; meters: number; elevation: number }

type Key = { label: string; color: string; noData?: boolean }
export type LegendBin = Key & { count: number }
type Scale = {
  violationBands?: boolean
  title: string
  subtitle: string
  period?: string
  ends?: [string, string]
  keys: Key[]
  classify: (p: Place) => number
  reading?: (p: Place) => string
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
  colors = blues,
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
export function defaultChoice(id: MapAppId, places: Place[]): ColourChoice | undefined {
  if (id === 'canue') return { kind: 'canue', series: 0, index: 0 }
  if (id === 'census') return { kind: 'census', ages: false, index: 0 }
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
export function foodPeriod(domain: Place[]) {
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
    title: 'Violations',
    subtitle: stamp(start) + ' – ' + stamp(end),
    keys: VIOLATION_BUCKET_STYLES.map(({ label, markerColor }) => ({ label, color: markerColor[mode] })),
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
  if (choice?.kind === 'canue' && id === 'canue') {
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
        ? Array.from({ length: cuts.length + 1 }, (_, i) => gold[Math.round((i * 4) / cuts.length)])
        : [gold[2]]
      return numeric(measure.label, months[index] + ' 2023', measure.unit, cuts, value, palette)
    }
  }
  if (choice?.kind === 'census' && id === 'census') {
    const { ages, index } = choice
    const title = ages ? 'Ages ' + ageLabels[index] : censusLabels[index]
    const cuts = ages
      ? index === 1
        ? [150, 250, 350, 500]
        : [30, 60, 90, 120]
      : index === 0
        ? [250, 400, 550, 750]
        : [100, 150, 225, 300]
    return numeric(title, '2021 Census', '', cuts, (p) => (ages ? p.facts?.ages : p.facts?.census)?.[index])
  }
  if (choice?.kind === 'drought' && id === 'drought') {
    const year = choice.date.slice(0, 4)
    const levels = new Map(
      places.map((p) => {
        const series = p.facts?.drought ?? []
        const report = choice.annual
          ? selectBasinReport(
              series.filter(([date]) => date.startsWith(year + '-')),
              (r) => r[1],
            )
          : series.find(([date]) => date === choice.date)
        return [p, report?.[1]]
      }),
    )
    const keys: Key[] = DROUGHT_LEVELS.map(({ level, color }) => ({ label: 'Level ' + level, color }))
    const noLevel = keys.push({ label: 'No numeric level', noData: true, color: droughtPaint.noLevelColor }) - 1
    const noReport = keys.push({ label: 'No report', noData: true, color: droughtPaint.noReportColor }) - 1
    return {
      title: 'Drought level',
      measurement: (p) => levels.get(p),
      subtitle: choice.annual ? year + ' · Highest level' : choice.date,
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
  if (id === 'air')
    return numeric('PM2.5', 'Station snapshots', 'µg/m³', [5, 10, 15, 25], (p) => p.facts?.station?.pm25, gold)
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
    return {
      title: 'Hazard rating',
      subtitle: 'Food inspections',
      keys: HAZARD_RATINGS.map((label) => ({ label, color: HAZARD_HEX_COLORS[mode][label] })),
      classify: (p) => getHazardBandIndex(p.dining?.rating ?? 'Unknown'),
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
    return {
      title: 'Crime reports',
      subtitle: 'Date recorded',
      keys: [{ label: 'Reported incident', color: '#8453a6' }],
      classify: () => 0,
    }
  }
  if (id === 'ev') {
    return {
      title: 'Charging levels',
      subtitle: 'Station inventory',
      keys: [
        { label: 'DC fast and Level 2', color: '#732f98' },
        { label: 'DC fast', color: '#d46516' },
        { label: 'Level 2', color: '#06786b' },
        { label: 'Unspecified', color: missing.color },
      ],
      classify: (p) => {
        const c = p.facts?.charger
        return (c?.fast ?? 0) > 0 ? ((c?.level2 ?? 0) > 0 ? 0 : 1) : (c?.level2 ?? 0) > 0 ? 2 : 3
      },
    }
  }
  const community = places.find((p) => p.facts?.community)?.facts?.community
  if (community) return numeric(community.label, 'Communities', '', community.cuts, (p) => p.facts?.community?.value)
  const layers = [...new Set(places.map((p) => p.layer))]
  const colors = ['#245fb0', '#09816f', '#ba551c', '#7446a6', '#b3395d', '#857120']
  return {
    title: layers.length === 1 ? layers[0] : 'Map layers',
    subtitle: '',
    keys: layers.map((label, i) => ({
      label,
      color:
        (id === 'explorer' ? Object.values(explorerLayers).find((d) => d.layer === label)?.color : undefined) ??
        places.find((p) => p.layer === label)?.color ??
        colors[i % colors.length],
    })),
    classify: (p) => layers.indexOf(p.layer),
  }
}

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
  const indices: number[][] = bins.map(() => [])
  const keys = places.map((p, row) => {
    let i = scale.classify(p)
    if (!scale.keys[i]) {
      i = scale.keys.length
      if (!bins[i]) {
        bins.push({ ...missing, count: 0 })
        indices.push([])
      }
    }
    indices[i].push(row)
    bins[i].count++
    return bins[i]
  })
  // Use a solid paint for one class, and the largest class as fallback for the other rows.
  const largest = indices.reduce((a, b, i) => (b.length > indices[a].length ? i : a), 0)
  const fallback = bins[largest]?.color ?? missing.color
  const cases = indices.flatMap((rows, i) => (i === largest || !rows.length ? [] : [{ rows, color: bins[i].color }]))
  const [first, ...rest] = cases
  const paint: string | ['match', ['get', 'row'], number[], string, ...(number[] | string)[], string] = first
    ? ['match', ['get', 'row'], first.rows, first.color, ...rest.flatMap(({ rows, color }) => [rows, color]), fallback]
    : fallback
  const unreported = id === 'drought' ? indices.flatMap((rows, i) => (bins[i].noData ? rows : [])) : []
  const basinLine: string | ['match', ['get', 'row'], number[], string, string] = unreported.length
    ? ['match', ['get', 'row'], unreported, droughtPaint.noLevelLine, droughtPaint.lineColor]
    : droughtPaint.lineColor
  return {
    basinLine,
    bands: scale.violationBands ? keys.map((key) => bins.indexOf(key)) : undefined,
    measurement: scale.measurement,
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

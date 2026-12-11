import { HAZARD_HEX_COLORS } from '../../maps/foodmap/hazard'
import type { MapAppId } from './catalogue'
import { months, type Reading } from './insights'
import type { Place } from './places'

/** A portable map selection. Dates are the actual report keys, never row numbers in a second series. */
export type ColourChoice =
  | { kind: 'canue'; series: number; index: number; fixed?: boolean }
  | { kind: 'census'; ages: boolean; index: number }
  | { kind: 'drought'; date: string }
  | { kind: 'food'; index: number }
  | { kind: 'crime'; from: string; to: string; category: string }
  | { kind: 'air'; date: string; days?: number; readings: Record<string, Reading> }
  | { kind: 'trail'; name: string; start: number[]; lng: number; lat: number; meters: number; elevation: number }

export type LegendBin = { label: string; color: string; count: number }
type Key = { label: string; color: string }
type Scale = {
  title: string
  subtitle: string
  period?: string
  ends?: [string, string]
  keys: Key[]
  classify: (p: Place) => number
  reading?: (p: Place) => string
}
const missing: Key = { color: '#87939f', label: 'No reading' }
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
    const date = places.reduce(
      (latest, p) =>
        p.facts?.drought?.reduce((d, [stamp, v]) => (v != null && stamp > d ? stamp : d), latest) ?? latest,
      '',
    )
    if (date) return { kind: 'drought', date }
  }
}
function scaleFor(id: MapAppId, places: Place[], choice: ColourChoice | undefined, domain: Place[]): Scale {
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
    const keys = ['#78b6dc', '#a6d99c', '#f8d675', '#fa9c4c', '#d74a42', '#822454'].map((color, i) => ({
      label: 'Level ' + i,
      color,
    }))
    return {
      title: 'Drought level',
      subtitle: choice.date,
      ends: ['0', '5'],
      keys,
      classify: (p) => p.facts?.drought?.find(([date]) => date === choice.date)?.[1] ?? -1,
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
    const ratings = ['Low', 'Moderate', 'High', 'Unknown'] as const
    return {
      title: 'Hazard rating',
      subtitle: 'Food inspections',
      keys: ratings.map((label) => ({ label, color: HAZARD_HEX_COLORS.light[label] })),
      classify: (p) => ratings.indexOf(p.dining?.rating ?? 'Unknown'),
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
      color: places.find((p) => p.layer === label)?.color ?? colors[i % colors.length],
    })),
    classify: (p) => layers.indexOf(p.layer),
  }
}

/** The same classification supplies the feature colours, scale, counts and record readout.
 * Each slider step only changes paint. Point charts switch out of cluster mode on first selection. */
export function mapColours(id: MapAppId, places: Place[], choice?: ColourChoice, domain: Place[] = places) {
  const scale = scaleFor(id, places, choice, domain)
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
  return {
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

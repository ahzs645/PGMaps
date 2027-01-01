import type { Reader } from './source'
import type { Place } from '@/lib/mapApps/places'
import { readCanueGrid, writeCanueGrid } from '@/maps/pgdata/canue/grid'
import { CANUE_SCALE_COLORS } from '@/maps/pgdata/canue/paint'
import { canueAggregate, type AreaLevel } from '@/lib/mapApps/boundaries'
import type { ColourChoice } from '@/lib/mapApps/colours'
import { reading } from '@/lib/mapApps/insights'
import {
  CANUE_V2_CATALOG_URL,
  listCanueV2Selections,
  type CanueV2Catalog,
  type CanueVariableSelection,
} from '@/maps/pgdata/canueV2'
import { getCanueV2MeasureKey, getCanueV2MonthKey, getCanueV2SelectionDate } from '@/maps/pgdata/canue/variables'
import { getCanueV2GridVariableLabel, getCanueV2VariableLabel } from '@/maps/pgdata/canue/names'
import { CANUE_MONTH_BY_KEY } from '@/maps/pgdata/canue/constants'
import {
  resolveGridTimelineScale,
  resolvePeriodScale,
  resolveBoundaryTimelineScale,
  collectTimelineValues,
} from '@/maps/pgdata/canue/timelineScale'

export type Aggregate = {
  level: string
  year: number
  family: string
  rows: { boundaryId: string; values: Record<string, number>; counts?: Record<string, number> }[]
}
export type CanueChoice = Extract<ColourChoice, { kind: 'canueData' }>

export function canuePeriod(
  file: Aggregate | undefined,
  level: AreaLevel,
  selection: CanueVariableSelection,
  periods: CanueVariableSelection[],
  fixed: boolean,
  gridKm?: number,
): CanueChoice | undefined {
  const { family, year, property } = selection
  const matched = level === file?.level && year === file.year && family === file.family
  const values = new Map<string, number>()
  for (const row of matched ? file.rows : []) {
    const value = reading(row.values[property])
    if (value !== null) values.set(String(row.boundaryId), value)
  }
  if (!values.size && !gridKm) return
  const month = getCanueV2MonthKey(selection.variable)
  const unit = ['aqfpm_01', 'aqfpm_avf', 'aqsmk_01'].includes(selection.dataset)
    ? 'µg/m³'
    : ['aqozn_8h', 'aqozn_mn'].includes(selection.dataset)
      ? 'ppb'
      : ''
  const dataset = getCanueV2GridVariableLabel(selection, null)
  const variable = getCanueV2VariableLabel(selection)
  const label = dataset === variable ? dataset : dataset + ' · ' + variable
  const period = [month && CANUE_MONTH_BY_KEY.get(month)?.label, year].filter(Boolean).join(' ')
  const scale =
    matched && fixed && month
      ? resolveBoundaryTimelineScale(collectTimelineValues(periods, () => file.rows))
      : undefined
  return {
    kind: 'canueData',
    grid: gridKm
      ? {
          km: gridKm,
          selection,
          months: [...periods].sort(
            (a, b) => getCanueV2SelectionDate(a).getTime() - getCanueV2SelectionDate(b).getTime(),
          ),
          fixed,
          scale:
            (fixed && month ? resolveGridTimelineScale(periods) : null) ??
            resolvePeriodScale(selection.min, selection.max),
        }
      : undefined,
    family,
    year,
    property,
    measure: getCanueV2MeasureKey(selection),
    month,
    level,
    label,
    unit,
    period,
    values,
    scale: scale ?? undefined,
  }
}

export function canueParams(choice: CanueChoice) {
  const params = new URLSearchParams({
    boundary: choice.level,
    family: choice.family,
    gridYear: String(choice.year),
    measure: choice.measure,
    property: choice.property,
  })
  writeCanueGrid(params, !!choice.grid)
  if (choice.month) {
    params.set('gridMonth', choice.month)
    params.set('cadence', 'monthly')
  }
  return params
}

export type GridChoice = CanueChoice & { grid: NonNullable<CanueChoice['grid']> }
const number = (n: number) => n.toLocaleString(undefined, { maximumSignificantDigits: 5 })

export function gridLegend(choice: GridChoice) {
  const { low, high, clippedHigh, clippedLow } = choice.grid.scale
  const labels = [
    (clippedLow ? '≤ ' : '') + number(low),
    number((low + high) / 2),
    (clippedHigh ? '≥ ' : '') + number(high),
  ]
  const subtitle = [choice.period, choice.unit, choice.grid.km + ' km cells'].filter(Boolean).join(' · ')
  return {
    title: choice.label,
    subtitle,
    ends: undefined,
    bins: CANUE_SCALE_COLORS.map((color, i) => ({ color, label: labels[i], symbol: 'area' as const, noData: false })),
  }
}

export function gridCell(choice: GridChoice, feature: GeoJSON.Feature): Place {
  const { selection, km, months } = choice.grid
  const format = (p: CanueVariableSelection) => {
    const value = reading(feature.properties?.[p.property])
    return value === null ? 'No reading' : [number(value), choice.unit].filter(Boolean).join(' ')
  }
  return {
    title: choice.label,
    layer: 'CANUE · ' + km + ' km grid cell · ' + choice.period,
    geometry: feature.geometry ?? undefined,
    detail: (months.length ? months : [selection]).map((p) => {
      const key = getCanueV2MonthKey(p.variable)
      return [key && CANUE_MONTH_BY_KEY.get(key)?.label, p.year].filter(Boolean).join(' ') + ' · ' + format(p)
    }),
  }
}

// Resolve the public property from the current catalogue, never a URL in the incoming link.
export async function linkedCanue(r: Reader, params: URLSearchParams, level: AreaLevel) {
  const catalog = await r.json<CanueV2Catalog>(CANUE_V2_CATALOG_URL)
  const year = Number(params.get('gridYear'))
  const entries = listCanueV2Selections(catalog).filter((s) => s.family === params.get('family') && s.year === year)
  const selected = entries.find((s) => s.property === params.get('property'))
  if (!selected) return
  const grid = readCanueGrid(params)
  const periods = getCanueV2MonthKey(selected.variable)
    ? entries.filter((s) => getCanueV2MeasureKey(s) === getCanueV2MeasureKey(selected))
    : []
  const file = await r.json<Aggregate>(canueAggregate(level, selected)).catch(() => undefined)
  return canuePeriod(file, level, selected, periods, false, grid ? catalog.gridKm : undefined)
}

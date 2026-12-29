import {
  BCER_DATA_BASE,
  readWellDetail,
  formatCell,
  formatValue,
  GAS_ANALYSIS_LABELS,
  GAS_UNIT_LABELS,
  gasRecord,
  humanizeKey,
  LIQUID_UNIT_LABELS,
  liquidUnit,
  monthlyDaily,
  monthlyGas,
  yearlyDaily,
  yearlyGas,
  oil,
  condensate,
  timeline,
} from '@/lib/bcer/data'
import type { BcerGasUnit, BcerRecord, BcerWellDetail } from '@/lib/bcer/types'

import { point, type Place } from '@/lib/mapApps/places'
import { BCER_ORIENTATION_BUCKETS } from '@/lib/mapApps/wellLegend'
import {
  allWells,
  matchesBcerWell,
  toFeature,
  wellAreas,
  wellDetails,
  type BcerFilters,
  type BcerWellRecord,
} from '@/maps/pgdata/bcerData'
import type { Reader } from './source'

/** Keep searchable details in the saved map, and only the compact filter
 * values for analysis. The map source receives just the numeric weight. */
export function wellPlace(row: BcerWellRecord): Place | undefined {
  const geometry = point(row.surfLon, row.surfLat)
  if (!geometry) return
  const { properties } = toFeature(row)
  const { name, operator, area, orientation, gas5Yr, waNum, weight } = properties
  const legendOrder = BCER_ORIENTATION_BUCKETS.findIndex((item) => item.id === orientation)
  const { label: legendLabel, color } = BCER_ORIENTATION_BUCKETS[legendOrder]
  return {
    title: name,
    layer: 'Wells',
    geometry,
    legendOrder,
    legendLabel,
    color,
    detail: [operator, ...wellDetails(properties).map((row) => row.label + ' · ' + row.value)],
    facts: { well: { area, orientation, gas5Yr, waNum, weight } },
  }
}

export function wellChoices(places: Place[]) {
  const areas: string[] = []
  for (const p of places) {
    // Old downloads hold only free text, and cannot answer a gas filter.
    if (!p.facts?.well) return
    areas.push(p.facts.well.area)
  }
  if (!areas.length) return
  return wellAreas(areas)
}

export function wellView(places: Place[], areas: ReturnType<typeof wellChoices>, selection: BcerFilters) {
  if (!areas) return
  const filters = areas.some((a) => a.value === selection.area) ? selection : { ...selection, area: allWells.area }
  const applied =
    filters.area !== allWells.area ||
    filters.production !== allWells.production ||
    filters.orientation !== allWells.orientation
  const filtered = applied ? places.filter((p) => p.facts?.well && matchesBcerWell(p.facts.well, filters)) : places
  return { filtered, areas, filters, applied }
}

export function applyWellWeights(collection: GeoJSON.FeatureCollection, rows: readonly Place[]) {
  for (const feature of collection.features) {
    const props = feature.properties
    if (props) props.weight = rows[props.row]?.facts?.well?.weight ?? 0
  }
}

export async function readWell(reader: Pick<Reader, 'json' | 'signal'>, waNum: number) {
  return readWellDetail(waNum, async <T>(path: string) => {
    if (reader.signal.aborted) throw Error('Cancelled')
    return reader.json<T>(BCER_DATA_BASE + '/' + path + '.json.gz')
  })
}

const records = {
  timeline: 'Timeline',
  fiscalYearSeries: 'Fiscal years',
  calendarYearSeries: 'Calendar years',
  productionSeries: 'Monthly production',
  gasAnalysis: 'Gas samples',
  fracSummary: 'Fractures',
  fracDescriptions: 'Completions',
  drillingEvents: 'Drilling',
  directionalSurvey: 'Directional survey',
  casings: 'Casing',
  payZones: 'Pay zones',
  abandonment: 'Abandonment',
}
export type RecordTab = keyof typeof records
export const recordTabs = Object.keys(records) as RecordTab[]
export const recordTitles = Object.values(records)

function recordText(record: BcerRecord) {
  return (
    Object.entries(record)
      .filter(([, value]) => value != null && value !== '')
      .map(([key, value]) => (GAS_ANALYSIS_LABELS[key] ?? humanizeKey(key)) + ' · ' + formatCell(key, value))
      .join('\n') || 'No reported values'
  )
}

/** Lazily format only the visible page. Long direction surveys and production
 * histories can hold hundreds of entries for a single well. */
export function recordPage(detail: BcerWellDetail, tab: RecordTab, unit: BcerGasUnit, limit: number) {
  const gas = GAS_UNIT_LABELS[unit]
  const liquid = LIQUID_UNIT_LABELS[liquidUnit(unit)]
  const production = (label: string, value: number | null, average: number | null) =>
    [label, 'Gas (' + gas + ') · ' + formatValue(value), 'Daily average (' + gas + ') · ' + formatValue(average)].join(
      '\n',
    )
  function page<T>(source: T[], format: (row: T) => string, newest = false) {
    const rows = newest ? source.slice(-limit).reverse() : source.slice(0, limit)
    return { total: source.length, text: rows.map(format) }
  }
  switch (tab) {
    case 'timeline':
      return page(
        timeline(detail),
        (event) => [event.date, event.event, event.detail].filter(Boolean).join(' · '),
        true,
      )
    case 'productionSeries':
      return page(detail[tab], (p) => production(p.periodLabel, monthlyGas(p, unit), monthlyDaily(p, unit)), true)
    case 'calendarYearSeries':
      return page(detail[tab], (p) => production(p.calendarYear, yearlyGas(p, unit), yearlyDaily(p, unit)), true)
    case 'fiscalYearSeries':
      return page(
        detail[tab],
        (p) =>
          [
            production(p.fiscalYear, yearlyGas(p, unit), yearlyDaily(p, unit)),
            'Oil · ' + formatValue(oil(p, unit)) + ' ' + liquid,
            'Condensate · ' + formatValue(condensate(p, unit)) + ' ' + liquid,
          ].join('\n'),
        true,
      )
    case 'gasAnalysis':
      return page(detail[tab], (sample) => recordText(gasRecord(sample)))
    default:
      return page(detail[tab], recordText)
  }
}

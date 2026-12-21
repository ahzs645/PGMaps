/** One parser for the public PGMaps extracts. The map loads all rows for its
 * timeline. Field can select a single facility before expanding its samples. */
import { INTERIOR_HEALTH } from './noticeMerge'
import { withUniqueNoticeIds, latestScrapedAt } from './noticeKinds'
import {
  formatUnknown,
  parseSampleLocation,
  collectRows,
  findArray,
  firstString,
  getNoticeDetail,
  getNoticeDetailsUrl,
  getNoticeSourceDetail,
  isRecord,
  normalizeNotice,
  normalizeSample,
  noticeSourceNames,
} from './utils'
import type { WaterSampleRow, WaterNoticeRow } from './types'

export const WATER_ROOT = '/data/water'
export const waterFiles = {
  facilities: 'drinking_water_facilities.json',
  bacteriological: 'bacteriological_samples.json',
  chemical: 'chemical_samples.json',
  combined: 'combined_water_notices.json',
  active: 'active_water_notices.json',
  interior: 'interior_health_advisories.json',
}

export function waterSamples(
  data: unknown,
  kind: WaterSampleRow['kind'],
  include?: (row: Record<string, unknown>) => boolean,
): WaterSampleRow[] {
  const rows: WaterSampleRow[] = []
  const facilities = findArray(data, ['facilities', 'records', 'rows'])
  const nested = kind === 'bacteriological' ? 'samples' : 'chemical_result_packages'
  if (!facilities.some((facility) => Array.isArray(facility[nested]))) {
    return collectRows(data, kind === 'chemical' ? ['result'] : ['sample', 'result'])
      .filter((row) => !include || include(row))
      .map((row, i) => normalizeSample(row, i, kind))
  }
  facilities.forEach((facility, i) => {
    if (include && !include(facility)) return
    const facilityId = firstString(
      facility,
      ['facilityId', 'facility_id', 'details_url', 'id'],
      kind + '-facility-' + i,
    )
    const facilityName = firstString(facility, ['facilityName', 'facility_name', 'name'])
    const list = facility[nested]
    if (!Array.isArray(list)) return
    list.filter(isRecord).forEach((item, packageIndex) => {
      if (kind === 'bacteriological') {
        rows.push(normalizeSample({ ...item, facilityId, facilityName }, rows.length, kind))
        return
      }
      const date = firstString(item, ['date'])
      if (!Array.isArray(item.results)) return
      item.results.filter(isRecord).forEach((result, resultIndex) => {
        const sampleId = facilityId + '-' + packageIndex + '-' + resultIndex
        rows.push(normalizeSample({ ...result, facilityId, facilityName, date, sampleId }, rows.length, kind))
      })
    })
  })
  return rows
}

export function waterSampleDetails(sample: WaterSampleRow) {
  const isBacteriological = sample.kind === 'bacteriological'
  const result = sample.result || formatUnknown(sample.source.value)
  const parsedLocation = isBacteriological ? parseSampleLocation(sample.source.location) : null
  const details = isBacteriological
    ? [
        parsedLocation
          ? ['Sample point', parsedLocation.samplePoint]
          : ['Location', formatUnknown(sample.source.location)],
        parsedLocation?.context ? ['Location context', parsedLocation.context] : null,
        ['Total coliform', formatUnknown(sample.source.total_coliform)],
        ['E. coli', formatUnknown(sample.source.e_coli)],
        ['Fecal coliform', formatUnknown(sample.source.fecal_coliform)],
      ].filter((entry): entry is [string, string] => Boolean(entry && entry[1] && entry[1] !== 'None listed'))
    : []

  return { result, details }
}

export function waterNotices(data: unknown) {
  return withUniqueNoticeIds(
    findArray(data, ['notices', 'activeNotices', 'records', 'rows']).map(normalizeNotice),
    (notice) => getNoticeDetailsUrl(notice.source),
  )
}

export function waterNoticeDates(activeNotices: readonly WaterNoticeRow[]) {
  const stamps = new Map<string, unknown[]>()
  for (const notice of activeNotices) {
    const sources = Array.isArray(notice.source.sources) ? notice.source.sources.filter(isRecord) : []
    for (const source of sources) {
      const name = typeof source.source === 'string' ? source.source : ''
      if (!name || !isRecord(source.raw)) continue
      const group = stamps.get(name) ?? []
      group.push(source.raw.scraped_at)
      stamps.set(name, group)
    }
  }
  const dates: Array<{ source: string; date: Date }> = []
  for (const [source, values] of stamps) {
    const date = latestScrapedAt(values)
    if (date) dates.push({ source, date })
  }
  return dates.sort((left, right) => left.date.getTime() - right.date.getTime())
}
export function waterNoticeDetails(notice: WaterNoticeRow) {
  const underlyingProblems = getNoticeDetail(notice, 'underlying_problems')
  const stepsTaken = getNoticeDetail(notice, 'steps_taken_to_remedy')
  const correctiveActions = getNoticeDetail(notice, 'corrective_actions_remaining')
  const interiorHealthReason = getNoticeSourceDetail(notice, INTERIOR_HEALTH, 'details')
  const waterTodayDetails = interiorHealthReason
    ? getNoticeSourceDetail(notice, 'WaterToday', 'details')
    : getNoticeDetail(notice, 'details') || getNoticeDetail(notice, 'map_details')
  const population = typeof notice.source.population === 'number' ? notice.source.population : null
  const detailsUrl = getNoticeDetailsUrl(notice.source)
  const sourceNames = noticeSourceNames(notice.source)

  return {
    underlyingProblems,
    stepsTaken,
    correctiveActions,
    interiorHealthReason,
    waterTodayDetails,
    population,
    detailsUrl,
    sourceNames,
  }
}

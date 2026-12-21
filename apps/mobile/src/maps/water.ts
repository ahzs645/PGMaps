import { formatDate } from '@/lib/format'
import { point, type Place } from '@/lib/mapApps/places'
import { WATER_HAZARD_DOT_COLORS } from '@/lib/mapApps/waterLegend'
import type { ToolData } from '@/lib/mapApps/insights'
import { interiorHealthNotices, mergeInteriorHealthNotices } from '@/maps/pgdata/water/noticeMerge'
import { latestScrapedAt } from '@/maps/pgdata/water/noticeKinds'
import {
  WATER_ROOT,
  waterFiles,
  waterNotices,
  waterNoticeDates,
  waterNoticeDetails,
  waterSampleDetails,
  waterSamples,
} from '@/maps/pgdata/water/records'
import type { WaterNoticeRow, WaterSampleRow } from '@/maps/pgdata/water/types'
import { findArray, firstString, isRecord, normalizeFacility } from '@/maps/pgdata/water/utils'
import type { Reader } from './source'

type Site = NonNullable<ToolData['water']>
export type RecordKind = 'notices' | WaterSampleRow['kind']
export type WaterRequest = { site: Site; kind: RecordKind }

const path = (file: string) => WATER_ROOT + '/' + file
const byDate = (a: { date: Date | null }, b: { date: Date | null }) =>
  (b.date?.getTime() ?? -Infinity) - (a.date?.getTime() ?? -Infinity)
const nameKey = (name: string, city: string) => JSON.stringify([name.toLowerCase(), city.toLowerCase()])

/** Store only the identity of each system with the offline point. The two sample
 * extracts use different URLs from the facility register for the same system. */
export async function waterMap(r: Pick<Reader, 'json'>) {
  const rows = findArray(await r.json(path(waterFiles.facilities)), ['facilities', 'records', 'rows'])
  const facilities = rows.map(normalizeFacility).filter((f) => f !== null)
  const counts = new Map<string, number>()
  for (const f of facilities) {
    const key = nameKey(f.name, f.community)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const places: Place[] = []
  for (const f of facilities) {
    const geometry = point(f.longitude, f.latitude)
    if (!geometry) continue
    const rating = f.hazardRating
    const order = Object.keys(WATER_HAZARD_DOT_COLORS).indexOf(rating)
    const inspection = firstString(f.source, ['last_inspection'])
    places.push({
      title: f.name,
      layer: 'Water systems',
      legendLabel: rating,
      color: WATER_HAZARD_DOT_COLORS[rating] ?? WATER_HAZARD_DOT_COLORS.Unknown,
      legendOrder: order < 0 ? undefined : order,
      geometry,
      detail: [
        f.community,
        f.type,
        'Facility rating · ' + rating,
        inspection ? 'Last inspection · ' + inspection : '',
      ].filter(Boolean),
      facts: {
        water: { id: f.id, name: f.name, city: f.community, unique: counts.get(nameKey(f.name, f.community)) === 1 },
      },
    })
  }
  return {
    places,
    note: 'Facility locations only. Confirm the serving system and check current notices with the issuer.',
  }
}

function sampleMatches(row: Record<string, unknown>, site: Site) {
  const id = firstString(row, [
    'facilityId',
    'facility_id',
    'pwsid',
    'waterSystemNumber',
    'water_system_number',
    'systemId',
    'system_id',
  ])
  if (id) return site.id === id
  if (site.id === row.details_url || site.id === row.id) return true
  const name = firstString(row, ['facilityName', 'facility_name', 'name'])
  const city = firstString(row, ['community', 'city', 'locality'])
  return site.unique && !!city && nameKey(name, city) === nameKey(site.name, site.city)
}

function noticeMatches(notice: WaterNoticeRow, site: Site) {
  if (notice.facilityId) return notice.facilityId === site.id
  // The combined file lists HealthSpace IDs inside its source rows.
  const sources = Array.isArray(notice.source.sources) ? notice.source.sources.filter(isRecord) : []
  const health = sources.find((s) => s.source === 'HealthSpace')
  if (health) {
    const url = firstString(health, ['source_id', 'details_url'])
    if (url) return site.id === url
  }
  return (
    site.unique &&
    !!notice.locationSummary &&
    nameKey(notice.facilityName, notice.locationSummary) === nameKey(site.name, site.city)
  )
}

async function readNotices(r: Pick<Reader, 'json' | 'signal'>, site: Site) {
  const [combined, interior] = await Promise.allSettled([
    r.json(path(waterFiles.combined)),
    r.json(path(waterFiles.interior)),
  ])
  if (r.signal.aborted) throw Error('Cancelled')
  let base = combined.status === 'fulfilled' ? waterNotices(combined.value) : []
  const backup = !base.length
  const extra = interior.status === 'fulfilled' ? interior.value : null
  const hasInterior = isRecord(extra) && Array.isArray(extra.advisories)
  if (backup) {
    try {
      base = waterNotices(await r.json(path(waterFiles.active)))
    } catch (error) {
      if (!hasInterior || r.signal.aborted) throw error
    }
  }
  const all = mergeInteriorHealthNotices(base, interiorHealthNotices(extra)).notices
  const partial = backup || !hasInterior
  const rows = all.filter((n) => noticeMatches(n, site)).sort(byDate)
  const covered = rows.length ? rows : all
  const dates = waterNoticeDates(covered).map((d) => d.source + ' · ' + formatDate(d.date))
  if (backup) {
    const at = latestScrapedAt(covered.map((n) => n.source.scraped_at))
    if (at) dates.push('HealthSpace · ' + formatDate(at))
  }
  return { kind: 'notices' as const, rows, partial, dates }
}

/** Request only the selected extract. Do not retain all of BC's raw samples. */
export async function readWaterRecords(r: Pick<Reader, 'json' | 'signal'>, { site, kind }: WaterRequest) {
  if (kind === 'notices') return readNotices(r, site)
  const payload = await r.json(path(waterFiles[kind]))
  if (r.signal.aborted) throw Error('Cancelled')
  const stamps: unknown[] = []
  const rows = waterSamples(payload, kind, (row) => {
    if (!sampleMatches(row, site)) return false
    stamps.push(row.scraped_at)
    return true
  }).sort(byDate)
  const date = latestScrapedAt(stamps)
  return { kind, rows, dates: date ? ['HealthSpace · ' + formatDate(date)] : [] }
}

export function sampleText(sample: WaterSampleRow) {
  const { result, details } = waterSampleDetails(sample)
  if (sample.kind === 'chemical') return [(sample.parameter || 'Chemical') + ' · ' + result]
  return [...details.map(([key, value]) => key + ' · ' + value), sample.result].filter(Boolean)
}

export function noticeText(notice: WaterNoticeRow) {
  const d = waterNoticeDetails(notice)
  return [
    d.sourceNames.join(' + ') || notice.primarySource,
    d.interiorHealthReason,
    d.underlyingProblems,
    d.stepsTaken && 'Steps taken · ' + d.stepsTaken,
    d.correctiveActions && 'Actions remaining · ' + d.correctiveActions,
    !d.underlyingProblems && d.waterTodayDetails,
  ].filter(Boolean)
}

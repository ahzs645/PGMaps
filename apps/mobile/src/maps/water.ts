import { formatDate } from '@/lib/format'
import { point, type Place } from '@/lib/mapApps/places'
import { WATER_HAZARD_DOT_COLORS } from '@/lib/mapApps/waterLegend'
import type { ToolData } from '@/lib/mapApps/insights'
import { interiorHealthNotices, mergeInteriorHealthNotices } from '@/maps/pgdata/water/noticeMerge'
import {
  latestScrapedAt,
  mostSevereNoticeKind,
  noticeKindColor,
  noticeKindLabel,
  WATER_NOTICE_KINDS,
  type WaterNoticeKind,
} from '@/maps/pgdata/water/noticeKinds'
import { misplacedFacility } from '@/maps/pgdata/water/areas'
import { NOTICE_WEIGHT } from '@/maps/pgdata/water/density'
import { withFacilityNotices } from '@/maps/pgdata/water/facilityNotices'
import {
  WATER_ROOT,
  waterFiles,
  waterNotices,
  waterNoticeDates,
  waterNoticeDetails,
  waterSampleDetails,
  waterSamples,
} from '@/maps/pgdata/water/records'
import type { WaterFacility, WaterNoticeRow, WaterSampleRow } from '@/maps/pgdata/water/types'
import { findArray, firstString, isRecord, normalizeFacility } from '@/maps/pgdata/water/utils'
import { countTimeline, dayOf, inSpan, timelineRange, type Span } from '@/lib/mapApps/mapTimelines'
import type { Reader } from './source'

type Site = NonNullable<ToolData['water']>
export type RecordKind = 'notices' | WaterSampleRow['kind']
export type WaterRequest = { site: Site; kind: RecordKind }

const path = (file: string) => WATER_ROOT + '/' + file
const byDate = (a: { date: Date | null }, b: { date: Date | null }) =>
  (b.date?.getTime() ?? -Infinity) - (a.date?.getTime() ?? -Infinity)
const nameKey = (name: string, city: string) => JSON.stringify([name.toLowerCase(), city.toLowerCase()])

type Json = Pick<Reader, 'json'>
async function readFacilities(r: Json) {
  const rows = findArray(await r.json(path(waterFiles.facilities)), ['facilities', 'records', 'rows'])
  const facilities = rows.map(normalizeFacility).filter((f) => f !== null)
  const counts = new Map<string, number>()
  for (const f of facilities) {
    const key = nameKey(f.name, f.community)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const site = (f: WaterFacility): Site => ({
    id: f.id,
    name: f.name,
    city: f.community,
    unique: counts.get(nameKey(f.name, f.community)) === 1,
    type: f.type || 'Unknown',
    ...(misplacedFacility(f.source) ? { misplaced: true } : {}),
  })
  return { facilities, site }
}

/** Store only the identity of each system with the offline point. The two sample
 * extracts use different URLs from the facility register for the same system. */
export async function waterMap(r: Json) {
  const { facilities, site } = await readFacilities(r)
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
      facts: { water: site(f) },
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

/** Every active notice, each once, and whether a source was missing. */
async function activeNotices(r: Pick<Reader, 'json' | 'signal'>) {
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
  return { all, backup, partial: backup || !hasInterior }
}

function noticeDates(rows: readonly WaterNoticeRow[], backup: boolean) {
  const dates = waterNoticeDates(rows).map((d) => d.source + ' · ' + formatDate(d.date))
  if (backup) {
    const at = latestScrapedAt(rows.map((n) => n.source.scraped_at))
    if (at) dates.push('HealthSpace · ' + formatDate(at))
  }
  return dates
}

async function readNotices(r: Pick<Reader, 'json' | 'signal'>, site: Site) {
  const { all, backup, partial } = await activeNotices(r)
  const rows = all.filter((n) => noticeMatches(n, site)).sort(byDate)
  return { kind: 'notices' as const, rows, partial, dates: noticeDates(rows.length ? rows : all, backup) }
}

export type NoticeSite = { facility: WaterFacility; site: Site; notices: WaterNoticeRow[] }
/** The web's Notices view: each facility with an active notice, and each located notice on its own. */
export async function readNoticeSites(r: Pick<Reader, 'json' | 'signal'>) {
  const [{ facilities, site }, { all, backup, partial }] = await Promise.all([readFacilities(r), activeNotices(r)])
  const byId = new Map(all.map((notice) => [notice.id, notice]))
  const sites: NoticeSite[] = withFacilityNotices(facilities, all).flatMap((facility) => {
    const notices = (facility.noticeIds ?? []).flatMap((id) => byId.get(id) ?? []).sort(byDate)
    return notices.length ? [{ facility, site: site(facility), notices }] : []
  })
  return { sites, partial, dates: noticeDates(all, backup) }
}

/** One point per place, in the colour of its most severe notice among the kinds shown. */
export function noticePlaces(sites: readonly NoticeSite[], hidden: readonly WaterNoticeKind[] = []): Place[] {
  return sites.flatMap(({ facility, site, notices }): Place[] => {
    const geometry = point(facility.longitude, facility.latitude)
    const shown = notices.filter(({ kind }) => !hidden.includes(kind))
    const kinds = shown.map(({ kind }) => kind)
    const worst = mostSevereNoticeKind(kinds)
    if (!geometry || !worst) return []
    return [
      {
        title: facility.name,
        layer: 'Water notices',
        legendLabel: noticeKindLabel(worst),
        legendOrder: WATER_NOTICE_KINDS.findIndex(({ kind }) => kind === worst),
        color: noticeKindColor(worst),
        geometry,
        detail: [
          facility.community,
          ...shown.map((notice) => notice.type + (notice.date ? ' · Started ' + formatDate(notice.date) : '')),
          // A notice no facility matches has no record to open, so its own text goes here.
          ...(facility.noticeOnly ? shown.flatMap(noticeText) : []),
        ].filter((line): line is string => !!line),
        facts: { water: { ...site, kinds } },
      },
    ]
  })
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

/** The day of every sample in the province, by facility. The rows themselves are let go: each file holds
 * tens of thousands. A sample belongs to the facility it names by id, or else by name, as on the web. */
export async function readSampleDays(r: Pick<Reader, 'json' | 'signal'>, places: readonly Place[]) {
  const sites = places.flatMap((p) => p.facts?.water ?? [])
  const byId = new Set(sites.map((site) => site.id))
  const byName = new Map(sites.map((site) => [site.name.toLowerCase(), site.id]))
  const facilities = new Map<string, string[]>()
  const days: string[] = []
  // The calendar day of a `Date` is as slow to ask for on iOS as the date is to make.
  const read = new Map<number, string>()
  for (const kind of ['bacteriological', 'chemical'] as const) {
    const payload = await r.json(path(waterFiles[kind]))
    if (r.signal.aborted) throw Error('Cancelled')
    for (const sample of waterSamples(payload, kind)) {
      if (!sample.date) continue
      const time = sample.date.getTime()
      let day = read.get(time)
      if (!day) read.set(time, (day = dayOf(sample.date)))
      days.push(day)
      const id = byId.has(sample.facilityId) ? sample.facilityId : byName.get(sample.facilityName.toLowerCase())
      if (!id) continue
      const known = facilities.get(id)
      if (known) known.push(day)
      else facilities.set(id, [day])
    }
  }
  const counts = countTimeline('month', days, (day) => day)
  return { facilities, counts, range: timelineRange(days), days }
}
export type SampleDays = Awaited<ReturnType<typeof readSampleDays>>
/** Facilities with a sample in the window. */
export const sampledIn = (places: Place[], { facilities }: SampleDays, span: Span) =>
  places.filter((p) => facilities.get(p.facts?.water?.id ?? '')?.some((day) => inSpan(day, span)))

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

export function applyWaterWeights(data: GeoJSON.FeatureCollection, places: readonly Place[]) {
  for (const f of data.features)
    if (f.properties)
      f.properties.weight = Math.max(1, (places[f.properties.row]?.facts?.water?.kinds?.length ?? 0) * NOTICE_WEIGHT)
}

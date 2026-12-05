/**
 * Interior Health's advisories, joined to the HealthSpace and WaterToday notices.
 *
 * Interior Health lists every system it regulates with its current advisory
 * (bcdatamapper's `interior_health_advisories.json`). WaterToday lists many of the
 * same advisories under a community name ("LYTTON (1)") with its own date, so a
 * pair is joined only on clear evidence, and each notice joins at most one other:
 *
 * - same kind, a start date within a day, a word of the system's name in common,
 *   and within `SAME_DATE_MAX_KM`; or
 * - every distinctive word of Interior Health's system name in WaterToday's name or
 *   the start of its details, within `SAME_NAME_MAX_KM`.
 *
 * A joined notice takes Interior Health's type and date, since the health authority
 * issues it, and keeps WaterToday as a second source. Anything else stays its own
 * notice: a WaterToday notice Interior Health does not list may be a First Nations
 * system, which Interior Health does not regulate, so it is never dropped.
 *
 * Kept free of DOM and network access.
 */
import { noticeKindOf } from './noticeKinds'
import type { WaterNoticeRow } from './types'

export const INTERIOR_HEALTH = 'Interior Health'
export const INTERIOR_HEALTH_MAP_URL = 'https://drinkingwaterforeveryone.ca/advisorymap/'
export const SAME_DATE_MAX_KM = 15
export const SAME_NAME_MAX_KM = 5
const SAME_DATE_TOLERANCE_DAYS = 1
const DETAILS_NAME_CHARS = 80

/** Words that name the kind of system or place rather than this one. */
const GENERIC_WORDS = new Set(
  (
    'water waters system systems ws waterworks works the of and at utility utilities district improvement id ' +
    'irrigation co ltd inc society association users user community mobile home park pk prov provincial rv ' +
    'resort campground camp main supply service services city village town regional'
  ).split(' '),
)

/** Landform words: two systems sharing only "creek" are not the same system. */
const LANDFORM_WORDS = new Set(
  (
    'creek lake lakes bay river mountain mount mt falls valley spring springs point hill hills ridge island beach ' +
    'north south east west upper lower estates landing flats cove'
  ).split(' '),
)

export interface InteriorHealthAdvisory {
  site_id: string
  advisory_id?: string
  nexus_number?: string
  name: string
  notice_type: string
  reason?: string
  start_date_iso?: string
  occurred_at?: string
  modified_at?: string
  region?: string
  zone?: string
  community?: string
  city?: string
  population?: number | null
  latitude: number
  longitude: number
}

export interface InteriorHealthFile {
  source?: string
  map_url?: string
  scraped_at?: string
  system_count?: number
  advisory_count?: number
  advisories?: unknown[]
}

export interface NoticeMergeResult {
  notices: WaterNoticeRow[]
  /** Interior Health advisories joined to a notice already listed. */
  joined: number
  /** Interior Health advisories no other source lists. */
  added: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value.trim() : ''
}

function readAdvisory(value: unknown): InteriorHealthAdvisory | null {
  if (!isRecord(value)) return null
  const latitude = value.latitude
  const longitude = value.longitude
  const siteId = readString(value, 'site_id')
  if (!siteId || typeof latitude !== 'number' || typeof longitude !== 'number') return null
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180)
    return null
  return {
    site_id: siteId,
    advisory_id: readString(value, 'advisory_id'),
    nexus_number: readString(value, 'nexus_number'),
    name: readString(value, 'name'),
    notice_type: readString(value, 'notice_type'),
    reason: readString(value, 'reason'),
    start_date_iso: readString(value, 'start_date_iso'),
    occurred_at: readString(value, 'occurred_at'),
    modified_at: readString(value, 'modified_at'),
    region: readString(value, 'region'),
    zone: readString(value, 'zone'),
    community: readString(value, 'community'),
    city: readString(value, 'city'),
    population: typeof value.population === 'number' ? value.population : null,
    latitude,
    longitude,
  }
}

function dateFromIso(iso: string | undefined): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null
  const date = new Date(`${iso.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

/** One notice row per advisory in Interior Health's file, in the shape the combined notices use. */
export function interiorHealthNotices(file: unknown): WaterNoticeRow[] {
  if (!isRecord(file) || !Array.isArray(file.advisories)) return []
  const scrapedAt = readString(file, 'scraped_at')
  const mapUrl = readString(file, 'map_url') || INTERIOR_HEALTH_MAP_URL
  const rows: WaterNoticeRow[] = []
  for (const value of file.advisories) {
    const advisory = readAdvisory(value)
    if (!advisory) continue
    const type = advisory.notice_type || 'Active notice'
    const locationSummary = advisory.community || advisory.city || ''
    const sourceEntry = {
      source: INTERIOR_HEALTH,
      source_id: advisory.site_id,
      name: advisory.name,
      notice_type: type,
      status: 'Active',
      start_date_iso: advisory.start_date_iso ?? '',
      latitude: advisory.latitude,
      longitude: advisory.longitude,
      details_url: mapUrl,
      details: advisory.reason ?? '',
      raw: { ...advisory, scraped_at: scrapedAt },
    }
    rows.push({
      id: `interior-health:${advisory.site_id}`,
      facilityId: '',
      facilityName: advisory.name,
      type,
      kind: noticeKindOf(type),
      status: 'Active',
      date: dateFromIso(advisory.start_date_iso),
      latitude: advisory.latitude,
      longitude: advisory.longitude,
      locationSummary,
      primarySource: INTERIOR_HEALTH,
      mergeBucket: 'interior_health_only',
      sourceCount: 1,
      source: {
        id: `interior-health:${advisory.site_id}`,
        record_type: 'interior_health_notice',
        primary_source: INTERIOR_HEALTH,
        merge_bucket: 'interior_health_only',
        name: advisory.name,
        notice_type: type,
        status: 'Active',
        start_date_iso: advisory.start_date_iso ?? '',
        latitude: advisory.latitude,
        longitude: advisory.longitude,
        location_summary: locationSummary,
        details_url: mapUrl,
        details: advisory.reason ?? '',
        population: advisory.population,
        source_count: 1,
        sources: [sourceEntry],
      },
    })
  }
  return rows
}

export function distinctiveWords(text: string): Set<string> {
  const words = new Set<string>()
  for (const word of text
    .toLowerCase()
    .replace(/['’]/g, '')
    .match(/[a-z0-9]+/g) ?? []) {
    if (word.length > 1 && !GENERIC_WORDS.has(word)) words.add(word)
  }
  return words
}

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180
  const dLat = (bLat - aLat) * rad
  const dLon = (bLon - aLon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

function sources(notice: WaterNoticeRow): Record<string, unknown>[] {
  return Array.isArray(notice.source.sources) ? notice.source.sources.filter(isRecord) : []
}

/**
 * The text that names a WaterToday notice's system. WaterToday's name is the
 * community ("LYTTON (1)", "WILLIAMS LAKE"), which would join any system there;
 * its details start with the system ("RUSSET BLUFF WS – WQA issued…"). The name
 * is read only when there are no details.
 */
export function waterTodayNameText(notice: WaterNoticeRow): string {
  const entry = sources(notice).find((source) => source.source === 'WaterToday')
  const details = entry && typeof entry.details === 'string' ? entry.details.trim() : ''
  return details ? details.slice(0, DETAILS_NAME_CHARS) : notice.facilityName
}

function daysApart(a: Date | null, b: Date | null): number {
  if (!a || !b) return Number.POSITIVE_INFINITY
  return Math.abs(a.getTime() - b.getTime()) / 86_400_000
}

interface Candidate {
  advisory: number
  notice: number
  by: 'date' | 'name'
  distanceKm: number
  score: number
}

interface Side {
  row: WaterNoticeRow
  /** Words naming the system. */
  words: Set<string>
  /** Words of the notice's own name, for WaterToday its community. */
  place: Set<string>
}

/**
 * Whether the advisory's system is named in the notice. A one-word name that is
 * also the notice's community ("Kootenay Water Users" in "KOOTENAY BAY WS") names
 * the place as much as the system, so it does not count.
 */
function namesSystem(ours: Side, theirs: Side): boolean {
  if (ours.words.size === 0) return false
  for (const word of ours.words) if (!theirs.words.has(word)) return false
  if (ours.words.size > 1) return true
  const [word] = ours.words
  return !theirs.place.has(word)
}

function candidate(ours: Side, theirs: Side): Omit<Candidate, 'advisory' | 'notice'> | null {
  const advisory = ours.row
  const notice = theirs.row
  if (advisory.latitude == null || advisory.longitude == null) return null
  if (notice.latitude == null || notice.longitude == null) return null
  // HealthSpace is Northern Health's list; only WaterToday overlaps Interior Health's.
  if (!sources(notice).some((source) => source.source === 'WaterToday')) return null
  if (sources(notice).some((source) => source.source === INTERIOR_HEALTH)) return null
  const km = distanceKm(advisory.latitude, advisory.longitude, notice.latitude, notice.longitude)
  if (km > SAME_DATE_MAX_KM) return null

  const named = namesSystem(ours, theirs)
  // A date shared by chance pairs two systems in the same area, so the notice must
  // also share a word with the system's name ("NEW DENVER" and "Village of New Denver").
  const sharesWord = [...ours.words].some(
    (word) => !LANDFORM_WORDS.has(word) && (theirs.words.has(word) || theirs.place.has(word)),
  )
  const sameDate =
    sharesWord && advisory.kind === notice.kind && daysApart(advisory.date, notice.date) <= SAME_DATE_TOLERANCE_DAYS

  if (sameDate) return { by: 'date', distanceKm: km, score: 3 + (named ? 1 : 0) - km / SAME_DATE_MAX_KM }
  if (named && km <= SAME_NAME_MAX_KM)
    return { by: 'name', distanceKm: km, score: 1 + (advisory.kind === notice.kind ? 1 : 0) - km / SAME_NAME_MAX_KM }
  return null
}

function joinedRow(advisory: WaterNoticeRow, notice: WaterNoticeRow, pair: Candidate): WaterNoticeRow {
  const mergeBucket = pair.by === 'date' ? 'same_notice' : 'same_system'
  const merged = [...sources(advisory), ...sources(notice)]
  return {
    ...advisory,
    mergeBucket,
    sourceCount: Math.max(1, advisory.sourceCount) + Math.max(1, notice.sourceCount),
    source: {
      ...advisory.source,
      record_type: 'combined_notice',
      merge_bucket: mergeBucket,
      match: {
        by: pair.by,
        distance_km: Math.round(pair.distanceKm * 100) / 100,
        joined_id: notice.id,
        same_type: advisory.kind === notice.kind,
      },
      source_count: merged.length,
      sources: merged,
    },
  }
}

/**
 * The notices with Interior Health's advisories joined in. Pairs are taken best
 * first, so each advisory and each notice is used once.
 */
export function mergeInteriorHealthNotices(notices: WaterNoticeRow[], advisories: WaterNoticeRow[]): NoticeMergeResult {
  if (advisories.length === 0) return { notices, joined: 0, added: 0 }
  const ours = advisories.map((row) => ({ row, words: distinctiveWords(row.facilityName), place: new Set<string>() }))
  const theirs = notices.map((row) => ({
    row,
    words: distinctiveWords(waterTodayNameText(row)),
    place: distinctiveWords(row.facilityName),
  }))
  const pairs: Candidate[] = []
  ours.forEach((advisory, a) => {
    theirs.forEach((notice, n) => {
      const found = candidate(advisory, notice)
      if (found) pairs.push({ advisory: a, notice: n, ...found })
    })
  })
  pairs.sort((left, right) => right.score - left.score || left.distanceKm - right.distanceKm)

  const advisoryJoin = new Map<number, Candidate>()
  const takenNotices = new Set<number>()
  for (const pair of pairs) {
    if (advisoryJoin.has(pair.advisory) || takenNotices.has(pair.notice)) continue
    advisoryJoin.set(pair.advisory, pair)
    takenNotices.add(pair.notice)
  }

  const merged: WaterNoticeRow[] = advisories.map((advisory, a) => {
    const pair = advisoryJoin.get(a)
    return pair ? joinedRow(advisory, notices[pair.notice], pair) : advisory
  })
  notices.forEach((notice, n) => {
    if (!takenNotices.has(n)) merged.push(notice)
  })
  return { notices: merged, joined: advisoryJoin.size, added: advisories.length - advisoryJoin.size }
}

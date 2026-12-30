/** The City of Prince George's building permits: its open-data table, read by issue date. */
import { normalizeStreet } from '@/lib/geo/civicAddress'
import { object } from '@/lib/jsonGuards'
import { pgDay } from '@/lib/pgTime'
import type { FetchFn } from '@/lib/state/services'
import { feedFeatures, feedJson, isFinite } from './feedJson'
import { CITY_PERMITS_LAYER } from './services'

export const PERMIT_DAYS = 90
const DAY = 86_400_000

/** The City supplies a text date like "Nov  3 2026 12:00AM". Treat it as a local day, never an instant. */
function issueDate(value: unknown) {
  if (typeof value !== 'string') return null
  const match = /^([a-z]{3})\s+(\d{1,2})\s+(\d{4})(?:\s+\d{1,2}:\d{2}\s*[AP]M)?$/i.exec(value.trim())
  if (!match) return null
  const month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(match[1].toLowerCase())
  const date = new Date(Date.UTC(Number(match[3]), month, Number(match[2])))
  if (month < 0 || date.getUTCMonth() !== month || date.getUTCDate() !== Number(match[2])) return null
  return date.toISOString().slice(0, 10)
}

/** Calendar dates, including today. A folder identifies a permit even when the City repeats an address. */
export interface PermitRecord {
  address: string
  day: string
  kind: string
  value: number | null
  file: string
}

const SUMMARY_PAGE_SIZE = 2000
const LOCATION_BATCH_SIZE = 100
type EligiblePermit = Pick<PermitRecord, 'day' | 'file' | 'value'> & { id: number }

async function permitPage(fetch: FetchFn, signal: AbortSignal, query: URLSearchParams) {
  signal.throwIfAborted()
  const { data, modified } = await feedJson(fetch, signal, `${CITY_PERMITS_LAYER}/query?${query}`)
  signal.throwIfAborted()
  const rows = feedFeatures(data)
  const more = data.exceededTransferLimit ?? false
  if (typeof more !== 'boolean' || (more && !rows.length)) throw Error('The City returned an incomplete page.')
  return { rows, modified, more }
}

/** Recheck file and issue day in case a City layer refresh reassigned an object ID.
 * A missing civic label is legitimate. A missing or changed permit invalidates the lookup. */
async function locatePermits(fetch: FetchFn, signal: AbortSignal, eligible: EligiblePermit[]) {
  const records = new Map<number, PermitRecord>()
  for (let i = 0; i < eligible.length; i += LOCATION_BATCH_SIZE) {
    const batch = eligible.slice(i, i + LOCATION_BATCH_SIZE)
    const pending = new Map(batch.map((entry) => [entry.id, entry]))
    // After a transfer limit, request only the outstanding IDs. ArcGIS can return them in any order.
    for (let page = 0; page < 4; page++) {
      const query = new URLSearchParams({
        objectIds: [...pending.keys()].join(','),
        outFields: 'ESRI_OID,FolderNumber,DateIssued,Address,StreetName,Type',
        returnGeometry: 'false',
        f: 'json',
      })
      const { rows, more } = await permitPage(fetch, signal, query)
      for (const row of rows) {
        const { ESRI_OID: id, FolderNumber, DateIssued, Address, StreetName, Type } = object(row.attributes, 'Permit')
        const entry = isFinite(id) && pending.get(id)
        if (
          !entry ||
          typeof FolderNumber !== 'string' ||
          FolderNumber.trim() !== entry.file ||
          issueDate(DateIssued) !== entry.day
        )
          throw Error('The City permit list changed during the address lookup.')
        pending.delete(entry.id)
        const street = typeof StreetName === 'string' ? normalizeStreet(StreetName) : ''
        if (!isFinite(Address) || !Number.isSafeInteger(Address) || Address <= 0 || !street) continue
        records.set(entry.id, {
          address: Address + ' ' + street,
          day: entry.day,
          kind: typeof Type === 'string' ? Type.trim() : '',
          file: entry.file,
          value: entry.value,
        })
      }
      if (!more) break
      if (!pending.size) throw Error('The City returned an unexpected transfer limit.')
    }
    if (pending.size) throw Error('The City returned an incomplete permit address lookup.')
  }
  return eligible.flatMap(({ id }) => records.get(id) ?? [])
}

/** The City's text issue dates require local filtering. Only request street details
 * for eligible, distinct files after the user turns on the map layer. */
export async function permitReport(fetch: FetchFn, signal: AbortSignal, now: number, locations: boolean) {
  const eligible: EligiblePermit[] = []
  const end = pgDay(now)
  const start = new Date(Date.parse(end) - (PERMIT_DAYS - 1) * DAY).toISOString().slice(0, 10)
  const years = new Set([start.slice(0, 4), end.slice(0, 4)])
  const query = new URLSearchParams({
    where: [...years].map((year) => `DateIssued LIKE '%${year}%'`).join(' OR '),
    outFields: 'ESRI_OID,FolderNumber,DateIssued,Value',
    returnGeometry: 'false',
    orderByFields: 'ESRI_OID',
    resultRecordCount: String(SUMMARY_PAGE_SIZE),
    f: 'json',
  })
  const objectIds = new Set<number>()
  const issued = new Set<string>()
  let latest: string | null = null
  let total = 0
  let priced = 0
  let partial = false
  for (let page = 0; page < 4; page++) {
    query.set('resultOffset', String(objectIds.size))
    const { rows, modified, more } = await permitPage(fetch, signal, query)
    if (rows.length > SUMMARY_PAGE_SIZE) throw Error('The City returned too many permits in one page.')
    for (const row of rows) {
      const { ESRI_OID: id, FolderNumber, DateIssued, Value } = object(row.attributes, 'Permit')
      if (!isFinite(id) || !Number.isSafeInteger(id) || id < 0 || objectIds.has(id))
        throw Error('The City returned an invalid page of permits.')
      objectIds.add(id)
      const folder = typeof FolderNumber === 'string' ? FolderNumber.trim() : ''
      const day = issueDate(DateIssued)
      if (!day || !folder) {
        partial = true
        continue
      }
      if (day < start || day > end || issued.has(folder)) continue
      issued.add(folder)
      const value = isFinite(Value) && Value >= 0 ? Value : null
      if (locations) eligible.push({ id, file: folder, day, value })
      if (!latest || day > latest) latest = day
      if (value !== null) {
        total += value
        priced++
      }
    }
    if (!more)
      return {
        records: locations ? await locatePermits(fetch, signal, eligible) : [],
        summary: { kind: 'permits' as const, count: issued.size, total, priced, start, end, latest, partial, modified },
      }
  }
  throw Error('Too many City permit pages to report a total.')
}

export type PermitSummary = Awaited<ReturnType<typeof permitReport>>['summary']

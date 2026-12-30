import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { parseCivicAddress } from '@/lib/geo/civicAddress'
import { permitReport, type PermitRecord } from '@/lib/feeds/cityPermits'
import { pgDay } from '@/lib/pgTime'
import { notAsked, readFailure, readFamily, type ReadFailure } from '@/lib/state/reads'
import { lastRead } from '@/lib/state/results'
import { Fetch } from '@/lib/state/services'
import type { CompletionRecord } from '../completions'
import type { CityData } from '../sceneData'
import { cityReadingTime, observationFetch } from './liveReadings'

export type Report = Awaited<ReturnType<typeof permitReport>>
interface AddressStem {
  index: number
  height: number
}
interface IssuedSite extends AddressStem {
  kind: 'issued'
  files: PermitRecord[]
}
interface CompletedSite extends AddressStem {
  kind: 'completed'
  files: CompletionRecord[]
  through: number
}
export type PermitSite = IssuedSite | CompletedSite
export const COMPLETION_COLOUR = '#ff91b8'

const civicOrder = new Intl.Collator('en-CA', { numeric: true })
function byAddress<T extends AddressStem>(data: Pick<CityData, 'addresses'>, sites: T[]) {
  return sites.sort(
    (a, b) => civicOrder.compare(data.addresses[a.index].name, data.addresses[b.index].name) || a.index - b.index,
  )
}

/** A plotted position is an address label, never an inferred building, suite, applicant or project footprint.
 * Multiple files go on the same marker. Its stem encodes their combined reported value on a square-root scale. */
export function permitSites(data: Pick<CityData, 'addresses'>, records: readonly PermitRecord[]): IssuedSite[] {
  if (!records.length) return []
  const labels = new Map<string, number>()
  data.addresses.forEach(({ name }, index) => {
    const key = parseCivicAddress(name)
    if (!key || key.unit) return
    const label = key.number + ' ' + key.street
    labels.set(label, labels.has(label) ? -1 : index)
  })
  const sites = new Map<number, PermitRecord[]>()
  for (const file of records) {
    const i = labels.get(file.address)
    if (i === undefined || i < 0) continue
    const list = sites.get(i) ?? []
    list.push(file)
    sites.set(i, list)
  }
  return byAddress(
    data,
    Array.from(sites, ([index, files]): IssuedSite => {
      const value = files.reduce((sum, entry) => sum + (entry.value ?? 0), 0)
      files.sort((a, b) => b.day.localeCompare(a.day) || civicOrder.compare(a.file, b.file))
      return { kind: 'issued', index, files, height: 12 + Math.min(98, Math.sqrt(value / 1000) * 1.8) }
    }),
  )
}

/** The validated extract is already joined to this edition's civic labels. Identical
 * year/category pairs are separate permits. Use a constant linear scale over time. */
export function completionSites(data: Pick<CityData, 'addresses' | 'completions'>, through: number): CompletedSite[] {
  const sites = new Map<number, CompletionRecord[]>()
  for (const file of data.completions?.records ?? []) {
    if (file.year > through) continue
    const files = sites.get(file.index) ?? []
    files.push(file)
    sites.set(file.index, files)
  }
  return byAddress(
    data,
    Array.from(sites, ([index, files]): CompletedSite => {
      files.sort((a, b) => b.year - a.year || civicOrder.compare(a.type, b.type))
      return { kind: 'completed', index, files, through, height: 16 * files.length }
    }),
  )
}

// Key the optional location request to a successful hourly refresh of the summary.
export const emptyLocations = notAsked<Report, ReadFailure>('corridor:no-permit-labels')
const requestedLocations = readFamily('corridor:permit-labels', (_checked: number) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    const now = yield* Clock.currentTimeMillis
    return yield* Effect.tryPromise({
      try: (signal) => permitReport(observationFetch(fetch), signal, now, true),
      catch: readFailure,
    }).pipe(Effect.timeout('25 seconds'), Effect.mapError(readFailure))
  }),
)

// The legend promises the last 90 local days. If today's summary fails, useRead
// can still hold yesterday's successful map. Expire that window without running
// another address query on each clock tick. Retry still targets the request.
export const permitLocations = Atom.family((checked: number) =>
  Atom.transform(requestedLocations(checked), (get, request): AsyncResult.AsyncResult<Report, ReadFailure> => {
    const result = get(request)
    const now = lastRead(get(cityReadingTime)).data
    const { data, loading } = lastRead(result)
    if (!data || now === undefined || data.summary.end >= pgDay(now)) return result
    return loading
      ? AsyncResult.initial(true)
      : AsyncResult.fail(readFailure(Error('The previous permit window has expired.')))
  }),
)

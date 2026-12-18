import * as Effect from 'effect/Effect'
import * as Clock from 'effect/Clock'
import { Atom } from 'effect/reactivity'
import { csvParse } from 'd3'
import { toolRuntime } from '@/lib/state/runtime'
import { readFamily } from '@/lib/state/reads'
import { DataFiles, Fetch } from '@/lib/state/services'
import { HISTORY_ID, historySource, readSource, STREAMS, type SourceRow } from '../source'
import {
  AQHI_COLUMNS,
  AQHI_HISTORY_COLUMNS,
  STATION_COLUMNS,
  STATION_HISTORY_COLUMNS,
  toArea,
  toHistory,
  toStation,
  type AqhiArea,
  type History,
  type Station,
} from '../records'

/** The scraper's copy of the station CSV, shown with its age when the live parser cannot be reached. */
export const STATION_SNAPSHOT = '/data/bc/bc_air_monitoring_stations.csv'

const failure = (error: unknown) => (error instanceof Error ? error : Error(String(error)))

export interface Loaded<T> {
  items: T[]
  /** When this page read them. */
  loaded: Date
  via: 'live' | 'snapshot'
  /** Why the live read failed, when the snapshot is showing. */
  liveError?: string
}

export const stationsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const live = yield* Effect.tryPromise({
        try: (signal) => readSource(STREAMS.stations, STATION_COLUMNS, fetch, signal),
        catch: failure,
      }).pipe(Effect.timeout('30 seconds'), Effect.result)
      const now = new Date(yield* Clock.currentTimeMillis)
      if (live._tag === 'Success' && live.success.length) {
        return { items: stations(live.success), loaded: now, via: 'live' } satisfies Loaded<Station>
      }
      const liveError = live._tag === 'Failure' ? messageOf(live.failure) : 'The live feed returned no stations.'
      const text = yield* Effect.tryPromise({
        try: async (signal) => {
          const response = await fetch(files.url(STATION_SNAPSHOT), { signal })
          if (!response.ok) throw new Error(`The station snapshot answered ${response.status}.`)
          return response.text()
        },
        catch: () => new Error(`${liveError} The bundled snapshot could not be read either.`),
      })
      const rows = csvParse(text.replace(/^\uFEFF/, '')) as unknown as SourceRow[]
      return { items: stations(rows), loaded: now, via: 'snapshot', liveError } satisfies Loaded<Station>
    }),
  )
  .pipe(Atom.withLabel('gov-air:stations'))

export const areasAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const rows = yield* Effect.tryPromise({
        try: (signal) => readSource(STREAMS.aqhi, AQHI_COLUMNS, fetch, signal),
        catch: failure,
      }).pipe(Effect.timeout('30 seconds'))
      const items = rows.flatMap((row) => toArea(row) ?? [])
      return { items, loaded: new Date(yield* Clock.currentTimeMillis), via: 'live' } satisfies Loaded<AqhiArea>
    }),
  )
  .pipe(Atom.withLabel('gov-air:aqhi'))

/** One station's or AQHI area's hourly history, read when it is first shown. */
export const historyAtom = readFamily('gov-air:history', (id: string) =>
  Effect.gen(function* () {
    if (!HISTORY_ID.test(id)) return yield* Effect.fail(new Error(`${id} is not a station or AQHI area ID.`))
    const { fetch } = yield* Fetch
    const area = id.startsWith('AQHI-')
    const rows = yield* Effect.tryPromise({
      try: (signal) =>
        readSource(historySource(id), area ? AQHI_HISTORY_COLUMNS : STATION_HISTORY_COLUMNS, fetch, signal),
      catch: failure,
    }).pipe(Effect.timeout('45 seconds'))
    return toHistory(id, rows) satisfies History
  }),
)

function stations(rows: SourceRow[]): Station[] {
  const seen = new Set<string>()
  return rows.flatMap((row) => {
    const station = toStation(row)
    if (!station || seen.has(station.id)) return []
    seen.add(station.id)
    return [station]
  })
}

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && '_tag' in error && error._tag === 'TimeoutError')
    return 'The live feed did not answer within 30 seconds.'
  return error instanceof Error ? error.message : String(error)
}

/** The four CAAQS 2022–2024 station layers, published beside the station CSV. */
export const CAAQS_POLLUTANTS = ['pm25', 'ozone', 'no2', 'so2'] as const
export type CaaqsPollutant = (typeof CAAQS_POLLUTANTS)[number]
export interface CaaqsStation {
  name: string
  airZone: string
  level: string
  details: string
}
export interface Caaqs {
  /** By pollutant, then by the station's exact published name. */
  stations: Record<CaaqsPollutant, Map<string, CaaqsStation>>
  updated: string
}
type CaaqsFile = GeoJSON.FeatureCollection<
  GeoJSON.Geometry,
  { name: string; air_zone: string; management_level: string; details: string }
> & { metadata?: { updated?: string } }

export const caaqsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      const read = (pollutant: CaaqsPollutant) =>
        Effect.tryPromise({
          try: (signal) => files.json<CaaqsFile>(`/data/bc/${pollutant}-caaqs-2022-2024-stations.geojson`, signal),
          catch: failure,
        })
      const loaded = yield* Effect.forEach(CAAQS_POLLUTANTS, read, { concurrency: 'unbounded' })
      const stations = {} as Caaqs['stations']
      CAAQS_POLLUTANTS.forEach((pollutant, i) => {
        stations[pollutant] = new Map(
          loaded[i].features.map(({ properties: p }) => [
            p.name,
            { name: p.name, airZone: p.air_zone, level: p.management_level, details: p.details },
          ]),
        )
      })
      return { stations, updated: loaded[0].metadata?.updated ?? '' } satisfies Caaqs
    }),
  )
  .pipe(Atom.withLabel('gov-air:caaqs'))

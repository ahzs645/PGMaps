import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { Fetch } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { readFailure } from '@/lib/state/reads'
import { localDay } from '@/lib/state/clock'
import { workerCall, noWorker, type WorkerStarter } from '@/lib/state/worker'
import url from '../basins.json?url'
import type { Basin, Transfer } from '../model'
import { orders } from '@/lib/legal/watershedOrders'
import { aggregateBoundaries, matchBoundary, type BoundaryFeature } from '../boundaries'

export const choiceAtom = Atom.make(0).pipe(Atom.keepAlive)
export const transferAtom = Atom.make<Transfer | null>(null).pipe(Atom.keepAlive, Atom.withLabel('eca:transfer'))
export const settingsAtom = Atom.make({ years: 40, fire: 100, proposal: 0, target: null as number | null }).pipe(
  Atom.keepAlive,
)
export const examplesAtom = toolRuntime.atom(
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(url, { signal })
        if (!response.ok) throw Error('Could not load watershed examples.')
        return (await response.json()) as Basin[]
      },
      catch: readFailure,
    })
  }),
)

export function bounds(shape: Transfer['geometry']): [number, number, number, number] {
  const box: [number, number, number, number] = [180, 90, -180, -90]
  for (const ring of shape.type === 'Polygon' ? shape.coordinates : shape.coordinates.flat())
    for (const [x, y] of ring) {
      box[0] = Math.min(box[0], x)
      box[1] = Math.min(box[1], y)
      box[2] = Math.max(box[2], x)
      box[3] = Math.max(box[3], y)
    }
  return box
}
const layers = [
  ['Fisheries sensitive', 'WHSE_WILDLIFE_MANAGEMENT.WCP_FISH_SENSITIVE_WS_POLY', 'GEOMETRY'],
  ['Community', 'WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW', 'SHAPE'],
  ['Named basin', 'WHSE_BASEMAPPING.FWA_NAMED_WATERSHEDS_POLY', 'GEOMETRY'],
] as const

export const nearbyAtom = toolRuntime.fn((input: Transfer) =>
  Effect.gen(function* () {
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: async (signal) => {
        async function query(layer: string, filter: string) {
          const params = new URLSearchParams({
            service: 'WFS',
            version: '2.0.0',
            request: 'GetFeature',
            typeNames: 'pub:' + layer,
            outputFormat: 'application/json',
            srsName: 'EPSG:4326',
            count: '100',
            CQL_FILTER: filter,
          })
          const r = await fetch('https://openmaps.gov.bc.ca/geo/pub/wfs?' + params, { signal })
          if (!r.ok) throw Error('DataBC unavailable')
          const data = (await r.json()) as {
            numberMatched: number
            features: BoundaryFeature[]
          }
          if (data.numberMatched !== data.features.length || data.features.length >= 100)
            throw Error('Search too broad')
          return data.features
        }
        const results = await Promise.allSettled(
          layers.map(async ([label, layer, field]) => {
            const features = await query(
              layer,
              `BBOX(${field},${bounds(input.geometry).join(',')},'EPSG:4326')` +
                (label === 'Named basin' ? ' AND STREAM_ORDER <= 5' : ''),
            )
            return features.flatMap((f) => matchBoundary(input.geometry, label, f))
          }),
        )
        const matches = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
        const missing: string[] = results.flatMap((r, i) => (r.status === 'rejected' ? [layers[i][0]] : []))
        const touched = orders.filter(
          (o) => o.count && (o.whole || o.group) && matches.some((m) => m.ref?.startsWith(o.id + '-')),
        )
        const groups = await Promise.allSettled(
          touched.map(async (o) => {
            const parts = await query(layers[0][1], `FSW_TAG='f-7-${o.id}'`)
            return aggregateBoundaries(input.geometry, o, parts)
          }),
        )
        groups.forEach((result, i) => {
          if (result.status === 'fulfilled') matches.push(...result.value)
          else missing.push(touched[i].name + ' combined boundaries')
        })
        return { matches, missing }
      },
      catch: readFailure,
    })
  }),
)

export const showMapAtom = Atom.make(false).pipe(Atom.keepAlive)
export const workerAtom = Atom.make<WorkerStarter>(noWorker('watershed history')).pipe(Atom.keepAlive)
export const historyAtom = toolRuntime.fn((request: Pick<Basin, 'geometry' | 'name' | 'ref'>, get) =>
  Effect.gen(function* () {
    const readOn = yield* localDay
    const reply = yield* workerCall<{ basin: Basin } | { error: string }>(get(workerAtom).start, { request, readOn })
    if ('error' in reply) return yield* Effect.fail(readFailure(Error(reply.error)))
    return reply.basin
  }),
)

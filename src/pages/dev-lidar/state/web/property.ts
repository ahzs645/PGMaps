import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import { LocalFiles, FileReadFailure, type LocalFile } from '@/lib/state/services'
import { WorkerFailure, workerCall, type WorkerStarter } from '@/lib/state/worker'
import { parcelFilter, parcelLayer, parcelColumns } from '../../inventory/property/province'
import { wfsRead } from '@/lib/forestry/wfsReads'
import { parseInventoryPolygon } from '../../inventory/geometry'
import { frame, projected, type XY } from '../../inventory/property/grid'
import type { Reply, Request } from '../../inventory/property/sources'

export const propertyWorkerAtom = Atom.make<WorkerStarter>({
  start: () => new Worker(new URL('../../inventory/property/run.worker.ts', import.meta.url), { type: 'module' }),
}).pipe(Atom.keepAlive, Atom.withLabel('lidar:property-worker'))

export const inventoryRunAtom = toolRuntime
  .fn((ask: Request, get) =>
    Effect.gen(function* () {
      const reply = yield* workerCall<Reply>(get(propertyWorkerAtom).start, ask)
      if ('error' in reply) return yield* Effect.fail(new WorkerFailure({ message: reply.error }))
      return reply.inventory
    }),
  )
  .pipe(Atom.withLabel('lidar:property-run'))

async function parcel([lon, lat]: XY, signal: AbortSignal) {
  const { features } = await wfsRead({
    fetch,
    signal,
    layer: parcelLayer,
    filter: parcelFilter([lon, lat]),
    sortBy: 'PARCEL_FABRIC_POLY_ID',
    propertyName: parcelColumns,
    cap: 10,
  })
  if (features.length !== 1)
    throw Error(
      features.length
        ? 'Multiple parcels here. Draw or import the desired property.'
        : 'No parcel here. Try another point or import a boundary.',
    )
  return JSON.stringify(features[0].geometry)
}
export const boundaryAtom = toolRuntime
  .fn((ask: { point: XY } | { file: LocalFile }) =>
    Effect.gen(function* () {
      if ('file' in ask && ask.file.size > 2_000_000)
        return yield* Effect.fail(new FileReadFailure({ message: 'Use a boundary file smaller than 2 MB.' }))
      const reader = yield* LocalFiles
      const text =
        'file' in ask
          ? new TextDecoder().decode(yield* reader.bytes(ask.file))
          : yield* Effect.tryPromise({
              try: (signal) => parcel(ask.point, signal),
              catch: (e) =>
                new FileReadFailure({
                  message:
                    e instanceof TypeError ? 'ParcelMap BC is unavailable. Draw or import the boundary.' : String(e),
                }),
            })
      return yield* Effect.try({
        try: () => {
          const shape = projected(parseInventoryPolygon(text))
          frame(shape)
          return shape
        },
        catch: (e) => new FileReadFailure({ message: e instanceof Error ? e.message : 'Check the property boundary.' }),
      })
    }),
  )
  .pipe(Atom.withLabel('lidar:property-boundary'))

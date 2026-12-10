/**
 * Review's ICESat-2 ground check as atoms (`docs/state-atoms.md`): the checks made this session, by
 * terrain and road (`icesat2Key`), and the check itself, a function atom per key that reads ground
 * photons from SlideRule, puts them on EGM2008 and compares them with the terrain (`icesat2Check`).
 * Never in the project file: the photons are read again on request, and a check belongs to the
 * terrain it was made on. Portable: the network and the GeoTIFF reader are services.
 *
 * Both live in the web app's registry (`canopy/icesat2Store.ts`), so a check lasts the visit and keeps
 * running while its section is folded or the designer is left, as the module's map and the section's
 * promise did; Cancel interrupts it, which aborts its reads and forgets it.
 */
import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { EGM2008_URL, geoidAt, readGeoid, type GeoidTiff } from '@/lib/forestry/canopy/geoid'
import { fetchGroundPhotons, granuleDate } from '@/lib/forestry/canopy/sliderule'
import { Fetch, GeoTiff } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { icesat2Check, type Icesat2CheckResult } from '../canopy/icesat2Check'
import { isoDate } from '../projectIssue'
import type { TerrainMetadata } from '../types'

export type Icesat2Run =
  | { status: 'running'; startedAt: number; bytes: number; stage: string }
  | { status: 'done'; result: Icesat2CheckResult }
  | { status: 'error'; message: string }

export const icesat2Key = (
  terrain: Pick<TerrainMetadata, 'kind' | 'name' | 'resolutionM' | 'sha256'>,
  alignmentId: string,
) => `${terrain.kind}:${terrain.sha256 ?? terrain.name}:${terrain.resolutionM}|${alignmentId}`

/** The check made (or running) for a terrain and road, or null. */
export const icesat2RunAtom = Atom.family((key: string) =>
  Atom.make<Icesat2Run | null>(null).pipe(Atom.keepAlive, Atom.withLabel(`road-design:icesat2-run:${key}`)),
)

/** What the check compares: the road's box and the terrain as the section saw it when clicked. */
export interface Icesat2Ask {
  box: [number, number, number, number]
  /** The project terrain's elevation (its loaded source). */
  elevationAt: (lon: number, lat: number) => number
  terrainName: string
  terrainDatum: string
}

const message = (error: unknown) => (error instanceof Error ? error.message : 'The ICESat-2 check failed.')

/**
 * Runs the check for one key, writing each stage to `icesat2RunAtom(key)` and then its result or why
 * it failed. Interrupted (Cancel), it forgets the run, as an aborted check did.
 */
export const icesat2CheckAtom = Atom.family((key: string) =>
  toolRuntime
    .fn((ask: Icesat2Ask, get) => {
      const run = icesat2RunAtom(key)
      return Effect.gen(function* () {
        const { fetch } = yield* Fetch
        const geotiff = yield* (yield* GeoTiff).open
        const startedAt = yield* Clock.currentTimeMillis
        let stage = 'Listing ICESat-2 passes (NASA CMR)'
        get.set(run, { status: 'running', startedAt, bytes: 0, stage })
        const result = yield* Effect.tryPromise({
          try: async (signal) => {
            const show = (bytes: number) => {
              if (!signal.aborted) get.set(run, { status: 'running', startedAt, bytes, stage })
            }
            const reply = await fetchGroundPhotons(ask.box, fetch as Parameters<typeof fetchGroundPhotons>[1], {
              signal,
              onStage: (next) => {
                stage = next
                show(0)
              },
              onProgress: show,
            })
            stage = 'Reading the EGM2008 geoid'
            show(0)
            const geoid = await readGeoid(
              ask.box,
              (await geotiff.fromUrl(EGM2008_URL, {
                allowFullFile: false,
                credentials: 'omit',
              })) as unknown as GeoidTiff,
            )
            return { reply, geoid }
          },
          catch: message,
        })
        const finishedAt = yield* Clock.currentTimeMillis
        const checked = icesat2Check({
          photons: result.reply.photons,
          allDates: result.reply.allDates,
          unreadDates: result.reply.granulesFailed.flatMap((g) => granuleDate(g) ?? []),
          passesAsked: result.reply.granulesRead,
          geoidAt: (lon, lat) => geoidAt(result.geoid, lon, lat),
          elevationAt: ask.elevationAt,
          terrainName: ask.terrainName,
          terrainDatum: ask.terrainDatum,
          box: ask.box,
          checkedOn: isoDate(new Date(finishedAt)),
          seconds: (finishedAt - startedAt) / 1000,
        })
        get.set(run, { status: 'done', result: checked })
        return checked
      }).pipe(
        Effect.catch((failure: unknown) =>
          Effect.sync(() => {
            get.set(run, { status: 'error', message: typeof failure === 'string' ? failure : message(failure) })
            return null
          }),
        ),
        Effect.onInterrupt(() => Effect.sync(() => get.set(run, null))),
      )
    })
    .pipe(Atom.keepAlive, Atom.withLabel(`road-design:icesat2-check:${key}`)),
)

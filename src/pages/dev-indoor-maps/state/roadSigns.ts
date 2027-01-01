/** SignForge's catalogue of British Columbia's road signs, read when somebody asks for it. */
import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { toolRuntime } from '@/lib/state/runtime'
import type { RoadSignAsk } from '../signs/roadSigns'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The road signs could not be read.'))

export const roadSignsAtom = toolRuntime
  .atom(Effect.tryPromise({ try: () => import('signforge/bc'), catch: failed }))
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:road-signs'))
/** One sign's artwork. Those of a section come together, so the next of it is there at once. */
export const roadSignArtAtom = Atom.family((id: string) =>
  toolRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const { openSign } = yield* get.result(roadSignsAtom)
        const record = openSign(id)
        if (!record) return yield* Effect.fail(new Error(`There is no road sign ${id}.`))
        yield* Effect.tryPromise({ try: async () => record.load?.(), catch: failed })
        return record
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:road-sign ' + id)),
)
/** The shapes of a sign, for a design. */
export const takeRoadSignAtom = toolRuntime
  .fn((ask: RoadSignAsk) =>
    Effect.tryPromise({
      try: async () => (await import('../signs/roadSigns')).roadSignDesign(ask),
      catch: failed,
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:take-road-sign'))

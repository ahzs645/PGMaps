import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { gunzipSync } from 'fflate'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import { earlier, later } from '../study'
import { decodeScene, subdivision, type Request } from '../analysis'

export const folder = '/data/sentinel-lab'
export const requestAtom = Atom.make<Request>({ side: 'east', metric: 'dNBR', method: 'lite25' }).pipe(
  Atom.keepAlive,
  Atom.withLabel('sentinel-lab:request'),
)

async function images(raw: Record<string, string>) {
  const pairs = await Promise.all(
    [earlier.value, later.value]
      .flatMap((key) => [key + 'native', key + 'model'])
      .map(async (key) => {
        const img = new Image()
        if (!raw[key]?.startsWith('data:image/webp;base64,')) throw Error('Missing scene image')
        img.src = raw[key]
        await img.decode()
        return [key, img] as const
      }),
  )
  return Object.fromEntries(pairs)
}

// Cache successful scene reads only within this page. A failed or superseded choice is retryable.
const scenesAtom = Atom.make(
  () => new Map<string, { scene: ReturnType<typeof decodeScene>; pictures: Awaited<ReturnType<typeof images>> }>(),
).pipe(Atom.keepAlive, Atom.withLabel('sentinel-lab:scenes'))
export const studyAtom = toolRuntime
  .atom((get) => {
    const request = get(requestAtom),
      cache = get(scenesAtom)
    const { side, metric, method } = request
    return Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal) => {
          const [source, packed] = await Promise.all([
            cache.get(side) ??
              files
                .json<Record<string, string>>(folder + '/' + side + '.json.gz', signal)
                .then(async (raw) => ({ scene: decodeScene(raw), pictures: await images(raw) })),
            files.bytes(folder + '/' + side + '-' + metric + method + '.f32.gz', signal),
          ])
          signal.throwIfAborted()
          const bytes = packed[0] === 31 && packed[1] === 139 ? gunzipSync(packed) : packed
          if (bytes.byteLength !== (200 * subdivision(method)) ** 2 * 4) throw Error('Unexpected grid dimensions')
          cache.set(side, source)
          return {
            ...request,
            ...source,
            candidate: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4),
          }
        },
        catch: () => new Error('This comparison could not be read. Try again or choose another method.'),
      })
    })
  })
  .pipe(Atom.withLabel('sentinel-lab:study'))

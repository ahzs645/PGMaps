import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { LocalFiles, type LocalFile } from '@/lib/state/services'
import { toolRuntime } from '@/lib/state/runtime'
import { capabilityAtom, refusing } from '@/lib/state/capability'
import { readFailure } from '@/lib/state/reads'
import { afterQuiet } from '@/lib/state/quiet'
import { frameReaderAtom, type FrameRead } from './frames'
import { importLinks, type FrameLink } from '../matching/links'
import type { FrameCamera } from '../matching/camera'

export type Stills = { src: string; times: number[]; estimates?: FrameCamera[] }
type LibraryReader = { open: (buffer: ArrayBuffer) => Promise<Stills>; bundled: () => Stills | null }
export const stillsReaderAtom = capabilityAtom<LibraryReader>('michael:still-sources', {
  open: refusing('No frame reader available.'),
  bundled: () => null,
})
export const bundledAtom = Atom.make((get) => get(stillsReaderAtom).bundled()).pipe(
  Atom.keepAlive,
  Atom.withLabel('michael:built-in-stills'),
)
export const addedAtom = Atom.make<Stills | null>(null).pipe(Atom.keepAlive, Atom.withLabel('michael:added-stills'))
export const personalAtom = Atom.make<readonly FrameLink[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel('michael:frame-links'),
)

export const readLinkFileAtom = toolRuntime
  .fn((file: LocalFile, get) => {
    const { decode } = get(frameReaderAtom)
    return Effect.gen(function* () {
      if (file.size > 8e6) return yield* Effect.fail(readFailure(Error('Choose a frame links file smaller than 8 MB.')))
      const fs = yield* LocalFiles
      const bytes = yield* fs.bytes(file)
      return yield* Effect.try({ try: () => importLinks(decode(bytes)), catch: readFailure })
    })
  })
  .pipe(Atom.keepAlive, Atom.withLabel('michael:read-links'))
export const openStillsAtom = toolRuntime
  .fn((file: LocalFile, get) => {
    const { open } = get(stillsReaderAtom)
    return Effect.gen(function* () {
      if (file.size > 96e6)
        return yield* Effect.fail(readFailure(Error('Choose the matched stills archive under 96 MB.')))
      const fs = yield* LocalFiles
      const data = yield* fs.bytes(file)
      return yield* Effect.tryPromise({ try: () => open(data), catch: readFailure })
    })
  })
  .pipe(Atom.keepAlive, Atom.withLabel('michael:open-stills'))

// Only a handful of small thumbnails are read at a time. Cancelling a
// selection releases its decoders and never affects the playing element.
export const stripAtom = toolRuntime
  .fn((requests: FrameRead[], get) => {
    const { read } = get(frameReaderAtom)
    return afterQuiet(
      100,
      Effect.forEach(
        requests,
        (request) =>
          Effect.tryPromise({ try: (signal) => read(request, signal), catch: readFailure }).pipe(
            Effect.map((pixels) => ({ request, pixels })),
            Effect.catch(() => Effect.succeed(null)),
          ),
        { concurrency: 2 },
      ),
    )
  })
  .pipe(Atom.keepAlive, Atom.withLabel('michael:frame-strip'))

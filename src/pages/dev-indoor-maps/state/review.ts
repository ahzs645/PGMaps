import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import { gunzipSync } from 'fflate'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'
import type { Floor } from '../campus'
import { readDecisions, readReview, type Decisions } from '../floorReview'
import { readDetails } from '../roomAreas'
import { flatFaces, readLabels, tileBase, type WallLabel, type WallShape } from '../wallLabels'
import savedLabels from '../wall-labels.json'
import { campusAtom, detailUrls, floorAtom } from './web'

export const reviewFileAtom = Atom.family((queue: 'vestibules' | 'surfaces' | 'floor') =>
  toolRuntime
    .atom(
      Effect.gen(function* () {
        const files = yield* DataFiles
        return yield* Effect.tryPromise({
          try: async (signal) => {
            if (!import.meta.env.DEV) throw new Error('Local review only.')
            const bytes = await files.bytes(
              queue === 'surfaces'
                ? '/__indoor/surface-review.bin'
                : queue === 'vestibules'
                  ? '/__indoor/vestibule-review.bin'
                  : '/__indoor/floor-review.bin',
              signal,
            )
            return readReview(JSON.parse(new TextDecoder().decode(gunzipSync(bytes))))
          },
          catch: () => new Error('Open the local review server with the latest floor scan.'),
        })
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:' + queue + '-review')),
)

// An answer belongs to the exact source and geometry inspected on this device.
export const decisionsAtom = Atom.family((revision: string) => {
  const key = 'pgmaps-indoor-decisions-' + revision
  return Atom.writable(
    (): { values: Decisions; saved: boolean } => {
      try {
        return { values: readDecisions(localStorage.getItem(key)), saved: true }
      } catch {
        return { values: {}, saved: false }
      }
    },
    (ctx, values: Decisions) => {
      let saved = true
      try {
        localStorage.setItem(key, JSON.stringify(values))
      } catch {
        saved = false
      }
      ctx.setSelf({ values, saved })
    },
  ).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:decisions'))
})

/** A floor from above with and without its plain walls, and the shapes wall_posts.py changed. */
export const wallFloorAtom = Atom.family((floor: Floor) =>
  toolRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const files = yield* DataFiles
        const [drawing, { manifest }] = yield* Effect.all([get.result(floorAtom(floor)), get.result(campusAtom)])
        return yield* Effect.tryPromise({
          try: async (signal) => {
            if (!import.meta.env.DEV) throw new Error('Local review only.')
            const { default: shapesUrl } = await import('../wall-posts.json?url')
            const [bytes, shapes] = await Promise.all([
              files.bytes(detailUrls['../floor-details-' + floor + '.bin'], signal),
              files.json<WallShape[]>(shapesUrl, signal),
            ])
            const expected = manifest.floors?.find((f) => f.id === floor)?.sha256 ?? ''
            const original = readDetails(bytes, expected, [], { posts: true })
            return {
              shapes: shapes.filter((s) => s.floor === floor),
              map: flatFaces(drawing, drawing.details, tileBase[floor]),
              original: flatFaces(drawing, original, tileBase[floor]),
            }
          },
          catch: (error) => (error instanceof Error ? error : new Error('Could not open this floor.')),
        })
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:walls-' + floor)),
)

const wallKey = 'pgmaps-indoor-decisions-walls'
/** Answers not yet exported stay in this browser, over those saved with the map. */
export const wallLabelsAtom = Atom.writable(
  (): { labels: WallLabel[]; saved: boolean } => {
    const kept = readLabels(savedLabels)
    try {
      const own = localStorage.getItem(wallKey)
      return { labels: own ? readLabels(JSON.parse(own)) : kept, saved: true }
    } catch {
      return { labels: kept, saved: false }
    }
  },
  (ctx, labels: WallLabel[]) => {
    let saved = true
    try {
      localStorage.setItem(wallKey, JSON.stringify(labels))
    } catch {
      saved = false
    }
    ctx.setSelf({ labels, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:wall-labels'))

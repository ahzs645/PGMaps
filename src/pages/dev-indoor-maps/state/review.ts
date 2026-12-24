import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { gunzipSync } from 'fflate'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import {
  problems,
  rebuildDirectory,
  type Problem,
  type Reviewed,
} from '../../../../scripts/indoor-maps/directory/build.mjs'
import organizationsUrl from '../../../../scripts/indoor-maps/directory/organizations.json?url'
import type { Floor } from '../campus'
import directoryUrl from '../campus-directory.json?url'
import { readDecisions, readReview, type Decisions } from '../floorReview'
import { officeDirectory, type OfficePacket } from '../offices'
import type { TablePlan } from '../officeTable'
import {
  change,
  changeCount,
  emptyDraft,
  onto,
  readDraft,
  redo,
  reviewedWith,
  startHistory,
  undo,
  type Desk,
  type Draft,
  type History,
} from '../organizationDraft'
import { readDetails } from '../roomAreas'
import { flatFaces, readLabels, tileBase, type WallLabel, type WallShape } from '../wallLabels'
import savedLabels from '../wall-labels.json'
import { campusAtom, detailUrls, floorAtom, officesAtom } from './web'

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

type OrganizationsFile = { hash: string; reviewed: Reviewed; packet: OfficePacket }
const failed = (error: unknown) => (error instanceof Error ? error : new Error('The offices could not be opened.'))
const readOrganizationsAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal): Promise<OrganizationsFile> => {
          const [bytes, packet] = await Promise.all([
            files.bytes(organizationsUrl, signal),
            files.json<OfficePacket>(directoryUrl, signal),
          ])
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
          return {
            hash: Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join(''),
            reviewed: JSON.parse(new TextDecoder().decode(bytes)) as Reviewed,
            packet,
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:organizations-read'))
/** The file as this page last saved it. */
const savedOrganizationsAtom = Atom.make<OrganizationsFile | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:organizations-saved'),
)

const organizationsKey = 'pgmaps-indoor-organizations'
/** The changes as this browser keeps them, which may have been made to an older file. */
const keptChangesAtom = Atom.writable(
  (): { history?: History; saved: boolean } => {
    try {
      const draft = readDraft(localStorage.getItem(organizationsKey))
      return { history: draft && startHistory(draft), saved: true }
    } catch {
      return { saved: false }
    }
  },
  (ctx, history: History) => {
    let saved = true
    try {
      if (changeCount(history.now)) localStorage.setItem(organizationsKey, JSON.stringify(history.now))
      else localStorage.removeItem(organizationsKey)
    } catch {
      saved = false
    }
    ctx.setSelf({ history, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:organization-changes'))

export type OrganizationEdit =
  | 'undo'
  | 'redo'
  /** Ends a run of typing, so the next is a step of its own. */
  | 'settle'
  /** `field` names what is being typed in. */
  | { edit: (desk: Desk) => Draft; field?: string }

/** The reviewed offices with this browser's changes. */
export const organizationsAtom = Atom.writable(
  (get): AsyncResult.AsyncResult<Desk & { hash: string; history: History; kept: boolean }, Error> => {
    const saved = get(savedOrganizationsAtom)
    const { history, saved: kept } = get(keptChangesAtom)
    return AsyncResult.map(
      saved ? AsyncResult.success<OrganizationsFile, Error>(saved) : get(readOrganizationsAtom),
      ({ hash, reviewed: file, packet }) => {
        const draft = history ? onto(history.now, hash, file) : emptyDraft(hash)
        // Steps made to an older file cannot be taken on this one.
        return { hash, file, packet, draft, kept, history: draft === history?.now ? history : startHistory(draft) }
      },
    )
  },
  (ctx, act: OrganizationEdit) => {
    const result = ctx.get(organizationsAtom)
    if (!AsyncResult.isSuccess(result)) return
    const { history } = result.value
    if (act === 'undo' || act === 'redo')
      return ctx.set(keptChangesAtom, act === 'undo' ? undo(history) : redo(history))
    if (act === 'settle') {
      if (history.field) ctx.set(keptChangesAtom, { ...history, field: undefined })
      return
    }
    const next = act.edit(result.value)
    if (next !== history.now) ctx.set(keptChangesAtom, change(history, next, act.field))
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:organizations'))

/** The logos a group can have. A `-mark` file only goes with one. */
export const logoNames = Object.keys(
  import.meta.glob('../logos/*.{svg,webp}', { eager: true, query: '?url&no-inline', import: 'default' }),
)
  .map((path) => path.replace(/^.*\/|\.\w+$/g, ''))
  .filter((name) => !name.endsWith('-mark'))
/** What the page shows with the changes in it, and what is wrong with them. */
export const organizationPreviewAtom = Atom.make((get) =>
  AsyncResult.map(
    AsyncResult.all([get(campusAtom), get(organizationsAtom)]),
    ([campus, { file, packet, draft, hash }]) => {
      const reviewed = reviewedWith(file, draft)
      const built: OfficePacket = rebuildDirectory({ packet, base: file, reviewed })
      const offices = officeDirectory(built, campus)
      const wrong: Problem[] = problems(reviewed, {
        rooms: (room) => !!offices.placeOf(room),
        logos: logoNames,
        packet: built,
      })
      return { hash, reviewed, packet: built, offices, wrong }
    },
  ),
).pipe(Atom.withLabel('indoor-maps:organization-preview'))

/** A spreadsheet read but not yet taken. The person looks at what it would change first. */
export const officeTableAtom = Atom.make<TablePlan | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:office-table'),
)

/** Writes the project's own files. Only the local dev server can. */
export const saveOrganizationsAtom = toolRuntime
  .fn(({ hash, reviewed }: { hash: string; reviewed: Reviewed }, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const saved = yield* Effect.tryPromise({
        try: async (signal): Promise<OrganizationsFile | undefined> => {
          if (!import.meta.env.DEV) throw Error('Only the local dev server can save to the project.')
          const reply = await fetch(files.url('/__dev_indoor_directory'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, reviewed }),
            signal,
          })
          if (reply.status === 409) return undefined
          const answer = (await reply.json().catch(() => ({}))) as {
            hash?: string
            packet?: OfficePacket
            problems?: Problem[]
            error?: string
          }
          if (!reply.ok || !answer.hash || !answer.packet)
            throw Error(
              answer.problems?.map((p) => p.message).join(' ') || answer.error || 'The project was not saved.',
            )
          return { hash: answer.hash, reviewed, packet: answer.packet }
        },
        catch: failed,
      })
      get.set(savedOrganizationsAtom, saved)
      if (!saved) {
        get.refresh(readOrganizationsAtom)
        return 'stale' as const
      }
      get.refresh(officesAtom)
      return 'saved' as const
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:save-organizations'))

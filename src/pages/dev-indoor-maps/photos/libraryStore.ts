/**
 * The photo library as this browser keeps it: the records, each photo's small picture, and the photo's own file.
 * Nothing is uploaded. The owner's copy is the file saved from the page.
 */
import * as Effect from 'effect/Effect'
import { indexedDbStore } from '@/lib/state/web/indexedDbStore'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import type { LibraryPhoto } from './library'
import type { Thing } from './things'

/** `siteStorage.ts` lists it for the storage dialog. */
export const PHOTO_LIBRARY_DATABASE = 'pgmaps-campus-photo-library-v1'
const STORES = ['records', 'pictures', 'files'] as const
const RECORDS = 'photos'
/** Beside the photos' records, so a library kept before there were things needs no new version of the database. */
const THINGS = 'things'
const TOGETHER = 100

const kept = indexedDbStore()
const open = (store: (typeof STORES)[number]) =>
  kept.open({ database: PHOTO_LIBRARY_DATABASE, version: 1, store, stores: [...STORES] })
const run = Effect.runPromise

export const loadRecords = async () => (await run(open('records').get<LibraryPhoto[]>(RECORDS))) ?? []
export const loadThings = async () => (await run(open('records').get<Thing[]>(THINGS))) ?? []
export const hasPicture = async (id: string) => !!(await run(open('pictures').get<Blob>(id)))
/** The small pictures, some at a time, so the map and the list are there first and fill in. */
export async function loadPictures(ids: readonly string[], show: (some: [string, Blob][]) => void) {
  for (let i = 0; i < ids.length; i += TOGETHER) {
    const some = await Promise.all(
      ids.slice(i, i + TOGETHER).map(async (id) => [id, await run(open('pictures').get<Blob>(id))] as const),
    )
    show(some.flatMap(([id, picture]): [string, Blob][] => (picture ? [[id, picture]] : [])))
  }
}
/** One write after another, so the last change is the one that is kept. */
let last: Promise<unknown> = Promise.resolve()
function inOrder(work: () => Promise<void>): Promise<void> {
  const next = last.then(work, work)
  last = next.catch(() => undefined)
  return next
}
export const keepRecords = (photos: readonly LibraryPhoto[]) => {
  keepStoragePersistent()
  return inOrder(() => run(open('records').set(RECORDS, photos)))
}
export const keepThings = (things: readonly Thing[]) => inOrder(() => run(open('records').set(THINGS, things)))
/** A photo's small picture, and its own file or a smaller copy where there is room for one. */
export const keepPhotoFile = (id: string, picture: Blob, file?: File) =>
  inOrder(async () => {
    if (file) await run(open('files').set(id, file))
    await run(open('pictures').set(id, picture))
  })
export const photoFile = (id: string) => run(open('files').get<File>(id))
export const removePhotoFiles = (ids: readonly string[]) =>
  inOrder(async () => {
    for (const id of ids) for (const store of ['files', 'pictures'] as const) await run(open(store).remove(id))
  })

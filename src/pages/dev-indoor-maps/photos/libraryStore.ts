/**
 * The photo library as this browser keeps it: the records, each photo's small picture, and the photo's own file.
 * Nothing is uploaded. The owner's copy is the file saved from the page.
 */
import * as Effect from 'effect/Effect'
import { indexedDbStore } from '@/lib/state/web/indexedDbStore'
import type { LibraryPhoto } from './library'

/** `siteStorage.ts` lists it for the storage dialog. */
export const PHOTO_LIBRARY_DATABASE = 'pgmaps-campus-photo-library-v1'
const STORES = ['records', 'pictures', 'files'] as const
const RECORDS = 'photos'

const kept = indexedDbStore()
const open = (store: (typeof STORES)[number]) =>
  kept.open({ database: PHOTO_LIBRARY_DATABASE, version: 1, store, stores: [...STORES] })
const run = Effect.runPromise

export async function loadLibrary(): Promise<{ photos: LibraryPhoto[]; pictures: Map<string, Blob> }> {
  const photos = (await run(open('records').get<LibraryPhoto[]>(RECORDS))) ?? []
  const pictures = await Promise.all(
    photos.map(async ({ id }) => [id, await run(open('pictures').get<Blob>(id))] as const),
  )
  return { photos, pictures: new Map(pictures.flatMap(([id, picture]) => (picture ? [[id, picture] as const] : []))) }
}
/** One write after another, so the last change is the one that is kept. */
let last: Promise<unknown> = Promise.resolve()
function inOrder(work: () => Promise<void>): Promise<void> {
  const next = last.then(work, work)
  last = next.catch(() => undefined)
  return next
}
export const keepRecords = (photos: readonly LibraryPhoto[]) => inOrder(() => run(open('records').set(RECORDS, photos)))
export const keepPhotoFile = (id: string, file: File, picture: Blob) =>
  inOrder(async () => {
    await run(open('files').set(id, file))
    await run(open('pictures').set(id, picture))
  })
export const photoFile = (id: string) => run(open('files').get<File>(id))
export const removePhotoFiles = (ids: readonly string[]) =>
  inOrder(async () => {
    for (const id of ids) for (const store of ['files', 'pictures'] as const) await run(open(store).remove(id))
  })

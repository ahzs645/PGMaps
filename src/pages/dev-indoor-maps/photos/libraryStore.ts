/**
 * Where the photo library is kept: the records, each photo's small picture, and the photo's own file. In this browser,
 * with nothing uploaded, unless the page came from a photo server (`photoServer.ts`), which then keeps it all.
 */
import * as Effect from 'effect/Effect'
import { indexedDbStore } from '@/lib/state/web/indexedDbStore'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import type { LibraryPhoto } from './library'
import { server } from './photoServer'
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

export const loadRecords = async () =>
  server ? server.loadRecords() : ((await run(open('records').get<LibraryPhoto[]>(RECORDS))) ?? [])
export const loadThings = async () =>
  server ? server.loadThings() : ((await run(open('records').get<Thing[]>(THINGS))) ?? [])
const picture = (id: string) => (server ? server.picture(id) : run(open('pictures').get<Blob>(id)))
export const hasPicture = async (id: string) => (server ? server.hasPicture(id) : !!(await picture(id)))
/** The small pictures, some at a time, so the map and the list are there first and fill in. */
export async function loadPictures(ids: readonly string[], show: (some: [string, Blob][]) => void) {
  for (let i = 0; i < ids.length; i += TOGETHER) {
    const some = await Promise.all(ids.slice(i, i + TOGETHER).map(async (id) => [id, await picture(id)] as const))
    show(some.flatMap(([id, found]): [string, Blob][] => (found ? [[id, found]] : [])))
  }
}
/** One write after another, so the last change is the one that is kept. */
let last: Promise<unknown> = Promise.resolve()
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work, work)
  last = next.catch(() => undefined)
  return next
}
/** Tells the photos that another device changed as well, as the server has them now. */
export const keepRecords = (photos: readonly LibraryPhoto[]): Promise<readonly LibraryPhoto[] | undefined | void> => {
  if (server) return inOrder(() => server!.keepRecords(photos))
  keepStoragePersistent()
  return inOrder(() => run(open('records').set(RECORDS, photos)))
}
export const keepThings = (things: readonly Thing[]): Promise<readonly Thing[] | undefined | void> =>
  inOrder<readonly Thing[] | undefined | void>(() =>
    server ? server.keepThings(things) : run(open('records').set(THINGS, things)),
  )
/** What other devices changed since, worked into the photos that are here. Nothing without a server or without news. */
export const recordNews = (here: () => readonly LibraryPhoto[]) =>
  server ? inOrder(() => server!.news(here)) : Promise.resolve(undefined)
/** A photo's small picture, and its own file or a smaller copy where there is room for one. */
export const keepPhotoFile = (id: string, picture: Blob, file?: File) =>
  inOrder(async () => {
    if (server) return void (await server.keepFile(id, picture, file))
    if (file) await run(open('files').set(id, file))
    await run(open('pictures').set(id, picture))
  })
export const photoFile = (id: string) => (server ? server.file(id) : run(open('files').get<File>(id)))
export const removePhotoFiles = (ids: readonly string[]) =>
  inOrder(async () => {
    if (server) for (const id of ids) await server.remove(id)
    else for (const id of ids) for (const store of ['files', 'pictures'] as const) await run(open(store).remove(id))
  })

/** The photo library on the page: read from this browser, changed there, and kept as it changes. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { downloadBlob, downloadText, zipBlob } from '@/lib/download'
import type { GroundHeight } from '../campusGround'
import { readIntoLibrary } from './importFiles'
import { libraryFile, libraryTable, type LibraryPhoto } from './library'
import {
  keepPhotoFile,
  keepRecords,
  keepThings,
  loadPictures,
  loadRecords,
  loadThings,
  photoFile,
  removePhotoFiles,
} from './libraryStore'
import { server } from './photoServer'
import { mergedThings, thingRow, thingsGeoJson, thingsTable, withPhotos, type Thing } from './things'

/** Long enough that a drag is one write. */
const QUIET_MS = 500
/** While photos are read, how often the page shows them and keeps their records. */
const SHOW_MS = 1200
const NOT_KEPT = server
  ? 'The photo server did not keep the last changes. Save the library before you close this tab.'
  : 'This browser could not keep the library. Save it before you close this tab.'
const NOT_REACHED =
  'The photo server could not be reached. Check that this device is on its network, and that the browser may reach devices on your local network. Then reload the page.'
export const LIBRARY_NAME = 'campus-photos'
const THINGS_NAME = 'campus-to-do'

/** What is being done with how many photos. */
interface Progress {
  doing: 'Reading' | 'Saving'
  done: number
  of: number
}
/** Tells of progress a few times a second: the page draws every photo again each time. */
function told(show: (now: Progress) => void) {
  let at = 0
  return (now: Progress) => {
    if (now.done && performance.now() - at < 250) return
    at = performance.now()
    show(now)
  }
}

/**
 * A list that is kept in this browser. `now` is the list itself, which a long import and a person's change can both add
 * to; the page shows it at once, or a little later when a change says it can wait.
 */
function useKeptList<T>(keep: (list: readonly T[]) => Promise<void>, failed: () => void) {
  const now = useRef<readonly T[]>(undefined)
  const [shown, setShown] = useState<readonly T[]>()
  const unkept = useRef(false)
  const showing = useRef<number>(undefined)
  const keeping = useRef<number>(undefined)
  const keepNow = useCallback(() => {
    window.clearTimeout(keeping.current)
    if (!unkept.current || !now.current) return
    unkept.current = false
    keep(now.current).catch(failed)
  }, [keep, failed])
  const showNow = useCallback(() => {
    window.clearTimeout(showing.current)
    showing.current = undefined
    setShown(now.current)
  }, [])
  const load = useCallback((list: readonly T[]) => {
    now.current = list
    setShown(list)
  }, [])
  const put = useCallback(
    (list: readonly T[], later?: 'later') => {
      now.current = list
      unkept.current = true
      if (!later) {
        showNow()
        window.clearTimeout(keeping.current)
        keeping.current = window.setTimeout(keepNow, QUIET_MS)
      } else
        showing.current ??= window.setTimeout(() => {
          showNow()
          keepNow()
        }, SHOW_MS)
    },
    [keepNow, showNow],
  )
  // A change made just before leaving is kept too.
  useEffect(() => {
    window.addEventListener('pagehide', keepNow)
    return () => {
      window.removeEventListener('pagehide', keepNow)
      window.clearTimeout(showing.current)
      showing.current = undefined
      keepNow()
    }
  }, [keepNow])
  return { now, shown, load, put, showNow, keepNow }
}

const noPictures: ReadonlyMap<string, Blob> = new Map()
const noUrls: ReadonlyMap<string, string> = new Map()

/** The small pictures, each with one address for as long as the page is open. */
function usePictures() {
  const [{ pictures, urls }, set] = useState({ pictures: noPictures, urls: noUrls })
  const made = useRef(new Set<string>())
  const show = useCallback((some: Iterable<[string, Blob]>) => {
    const more = [...some].map(([id, blob]) => [id, blob, URL.createObjectURL(blob)] as const)
    if (!more.length) return
    for (const [, , url] of more) made.current.add(url)
    set((was) => ({
      pictures: new Map([...was.pictures, ...more.map(([id, blob]) => [id, blob] as const)]),
      urls: new Map([...was.urls, ...more.map(([id, , url]) => [id, url] as const)]),
    }))
  }, [])
  const hide = useCallback((ids: ReadonlySet<string>) => {
    set((was) => ({
      pictures: new Map([...was.pictures].filter(([id]) => !ids.has(id))),
      urls: new Map([...was.urls].filter(([id]) => !ids.has(id))),
    }))
  }, [])
  useEffect(() => {
    const all = made.current
    return () => {
      for (const url of all) URL.revokeObjectURL(url)
      all.clear()
    }
  }, [])
  return { pictures, urls, show, hide }
}

export function usePhotoLibrary(ground?: GroundHeight) {
  const [reading, setReading] = useState<Progress>()
  const [notes, setNotes] = useState<string[]>([])
  const stop = useRef<AbortController>(undefined)
  const failed = useCallback(() => setNotes((was) => (was.includes(NOT_KEPT) ? was : [...was, NOT_KEPT])), [])
  const photos = useKeptList(keepRecords, failed)
  const things = useKeptList(keepThings, failed)
  const { pictures, urls, show, hide } = usePictures()
  /** Whether every small picture that is kept has been read. Until then it is not known which photos are here. */
  const [ready, setReady] = useState(false)
  const { load: loadPhotosList } = photos
  const { load: loadThingsList } = things
  useEffect(() => {
    let live = true
    const start = async () => {
      const [records, seen] = await Promise.all([loadRecords(), loadThings()])
      if (!live) return
      loadPhotosList(records)
      loadThingsList(seen)
      await loadPictures(
        records.map(({ id }) => id),
        (some) => live && show(some),
      )
      if (live) setReady(true)
    }
    start().catch(() => {
      if (!live) return
      // A library that is there but was not read is not an empty one: nothing can be added to it.
      if (server) return setNotes([NOT_REACHED])
      loadPhotosList([])
      loadThingsList([])
      setNotes([NOT_KEPT])
      setReady(true)
    })
    return () => {
      live = false
      stop.current?.abort()
    }
  }, [loadPhotosList, loadThingsList, show])

  /** Tells the photos whose picture came with the files. */
  async function add(files: File[]): Promise<string[]> {
    if (!ready || reading || !files.length) return []
    const control = new AbortController()
    stop.current = control
    setNotes([])
    const tell = told(setReading)
    tell({ doing: 'Reading', done: 0, of: 0 })
    /** Pictures the page does not show yet. */
    const fresh = new Map<string, Blob>()
    const showFresh = () => {
      show(fresh)
      fresh.clear()
    }
    const timer = window.setInterval(showFresh, SHOW_MS)
    try {
      const read = await readIntoLibrary(files, {
        library: () => photos.now.current ?? [],
        put: (next) => photos.put(next, 'later'),
        putThings: (more) => {
          const next = mergedThings(things.now.current ?? [], more, () => crypto.randomUUID())
          things.put(next.things)
          return next.added
        },
        pictured: new Set(pictures.keys()),
        ground,
        keep: async (id, picture, file) => {
          await keepPhotoFile(id, picture, file)
          fresh.set(id, picture)
        },
        progress: (done, of) => tell({ doing: 'Reading', done, of }),
        signal: control.signal,
      })
      // Things may name photos that have only now come.
      const linked = withPhotos(things.now.current ?? [], photos.now.current ?? [])
      if (linked !== things.now.current) things.put(linked)
      const all = [...read.problems]
      if (control.signal.aborted)
        all.unshift('Stopped. Add the same files again to go on: those already here are skipped.')
      else if (!all.length && read.updated)
        all.push(read.updated === 1 ? 'Updated one photo.' : `Updated ${read.updated} photos.`)
      else if (!all.length && !read.added && !read.pictured.length) all.push('Nothing new in these files.')
      setNotes(all)
      return read.pictured
    } catch (error) {
      setNotes([error instanceof Error ? error.message : NOT_KEPT])
      return []
    } finally {
      window.clearInterval(timer)
      showFresh()
      photos.showNow()
      photos.keepNow()
      setReading(undefined)
    }
  }
  const change = (id: string, patch: Partial<LibraryPhoto>) =>
    photos.put(
      (photos.now.current ?? []).map((photo) =>
        photo.id === id ? { ...photo, ...patch, changed: new Date().toISOString() } : photo,
      ),
    )
  function remove(ids: readonly string[]) {
    const gone = new Set(ids)
    photos.put((photos.now.current ?? []).filter(({ id }) => !gone.has(id)))
    hide(gone)
    removePhotoFiles(ids).catch(failed)
  }
  /** Adds a thing, or changes the one with its id. */
  function putThing(thing: Omit<Thing, 'changed'>) {
    const next = { ...thing, changed: new Date().toISOString() }
    const list = things.now.current ?? []
    things.put(
      list.some(({ id }) => id === thing.id) ? list.map((one) => (one.id === thing.id ? next : one)) : [...list, next],
    )
  }
  const removeThings = (ids: readonly string[]) =>
    things.put((things.now.current ?? []).filter(({ id }) => !ids.includes(id)))
  /**
   * `details` is the library's file, `table` the same for a spreadsheet, `all` both with the photos in one archive.
   * `to-do table` and `to-do map` are the things seen, for whoever edits the map.
   */
  async function save(what: 'details' | 'table' | 'all' | 'to-do table' | 'to-do map') {
    const list = photos.now.current ?? []
    const seen = things.now.current ?? []
    const text = libraryFile(list, new Date().toISOString(), seen.map(thingRow))
    if (what === 'details') return downloadText(text, `${LIBRARY_NAME}.json`, 'application/json')
    if (what === 'table') return downloadText(libraryTable(list), `${LIBRARY_NAME}.csv`, 'text/csv')
    if (what === 'to-do table') return downloadText(thingsTable(seen, list), `${THINGS_NAME}.csv`, 'text/csv')
    if (what === 'to-do map')
      return downloadText(thingsGeoJson(seen, list), `${THINGS_NAME}.geojson`, 'application/geo+json')
    const here = list.filter(({ id }) => pictures.has(id))
    const tell = told(setReading)
    tell({ doing: 'Saving', done: 0, of: here.length })
    try {
      const files: { name: string; data: Blob | string }[] = [
        { name: `${LIBRARY_NAME}.json`, data: text },
        { name: `${LIBRARY_NAME}.csv`, data: libraryTable(list) },
      ]
      const used = new Set<string>()
      for (const [i, { id, name }] of here.entries()) {
        const file = await photoFile(id)
        if (file) {
          // A smaller copy is another kind of file than the photo was, so it goes by its own name.
          const own = file.name || name
          // Two photos with one name go in folders of their own, so each keeps its name.
          files.push({ name: `photos/${used.has(own) ? id + '/' : ''}${own}`, data: file })
          used.add(own)
        }
        tell({ doing: 'Saving', done: i + 1, of: here.length })
      }
      downloadBlob(await zipBlob(files), `${LIBRARY_NAME}.zip`)
    } catch {
      setNotes(['The photos could not be put in one file. Save the details instead.'])
    } finally {
      setReading(undefined)
    }
  }
  return {
    /** Nothing until it is read. */
    photos: photos.shown,
    things: things.shown,
    pictures,
    urls,
    ready,
    reading,
    notes,
    add,
    /** Ends the reading of files. What was read stays. */
    stop: () => stop.current?.abort(),
    change,
    remove,
    putThing,
    removeThings,
    save,
  }
}
export type PhotoLibrary = ReturnType<typeof usePhotoLibrary>

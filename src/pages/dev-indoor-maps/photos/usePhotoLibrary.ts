/** The photo library on the page: read from this browser, changed there, and kept as it changes. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { downloadBlob, downloadText, zipBlob } from '@/lib/download'
import type { GroundHeight } from '../campusGround'
import { readIntoLibrary, type Source } from './importFiles'
import { libraryFile, libraryTable, type LibraryPhoto } from './library'
import {
  keepPhotoFile,
  keepRecords,
  keepThings,
  loadPictures,
  loadRecords,
  loadThings,
  photoFile,
  recordNews,
  removePhotoFiles,
} from './libraryStore'
import { server } from './photoServer'
import { picturePixels } from '../campusPhotoFile'
import { copiesAmong, oneOfTwo, printOf, type Copy, type Keep, type Print } from './samePicture'
import { mergedThings, thingRow, thingsGeoJson, thingsTable, withPhotos, type Thing } from './things'

/** Long enough that a drag is one write. */
const QUIET_MS = 500
/** While photos are read, how often the page shows them and keeps their records. */
const SHOW_MS = 1200
/** How often an open page asks the server what others changed, such as an answer to a comment. */
const NEWS_MS = 60_000
const NOT_KEPT = server
  ? 'The photo server did not keep the last changes. Save the library before you close this tab.'
  : 'This browser could not keep the library. Save it before you close this tab.'
const NOT_REACHED =
  'The photo server could not be reached. Check that this device is on its network, and that the browser may reach devices on your local network. Then reload the page.'
export const LIBRARY_NAME = 'campus-photos'
const THINGS_NAME = 'campus-to-do'

/** What is being done with how many photos. */
interface Progress {
  doing: 'Reading' | 'Saving' | 'Comparing'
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
function useKeptList<T extends { id: string }>(
  keep: (list: readonly T[]) => Promise<readonly T[] | undefined | void>,
  failed: () => void,
) {
  const now = useRef<readonly T[]>(undefined)
  const [shown, setShown] = useState<readonly T[]>()
  const unkept = useRef(false)
  const showing = useRef<number>(undefined)
  const keeping = useRef<number>(undefined)
  const keepNow = useCallback(() => {
    window.clearTimeout(keeping.current)
    if (!unkept.current || !now.current) return
    unkept.current = false
    const sent = now.current
    const theirs = (list: readonly T[] | undefined | void) => {
      if (!list?.length || !now.current) return
      const as = new Map(list.map((one) => [one.id, one]))
      const was = new Set(sent)
      // One that was changed again meanwhile goes to the server next.
      now.current = now.current.map((one) => (was.has(one) && as.get(one.id)) || one)
      setShown(now.current)
    }
    keep(sent).then(theirs).catch(failed)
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

/** What the files that were added last had in them that was here already. */
export interface Known {
  /** The same files as before: they were not added again. */
  here: readonly string[]
  /** New files of a picture that is here in another size or format, and the photo it is. */
  copies: readonly Copy[]
}
const NONE_KNOWN: Known = { here: [], copies: [] }
/** Pictures that are read beside each other. */
const LANES = 4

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
  const [known, setKnown] = useState(NONE_KNOWN)
  const stop = useRef<AbortController>(undefined)
  /** What each picture looks like, once new ones were held against it. */
  const prints = useRef(new Map<string, Print>())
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
  const { now: photosNow } = photos
  const adding = !!reading
  useEffect(() => {
    if (!server || !ready || adding) return
    let live = true
    let asking = false
    const ask = async () => {
      if (asking || document.visibilityState !== 'visible') return
      asking = true
      try {
        const before = new Set(photosNow.current?.map(({ id }) => id))
        const next = await recordNews(() => photosNow.current ?? [])
        if (!live || !next) return
        loadPhotosList(next)
        const more = next.flatMap(({ id }) => (before.has(id) ? [] : [id]))
        if (more.length) await loadPictures(more, (some) => live && show(some))
      } catch {
        // The next time it may answer. A change that is not kept says so itself.
      } finally {
        asking = false
      }
    }
    const timer = window.setInterval(ask, NEWS_MS)
    document.addEventListener('visibilitychange', ask)
    return () => {
      live = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', ask)
    }
  }, [ready, adding, photosNow, loadPhotosList, show])

  /** Holds the new pictures against all that are here. */
  async function copiesOf(
    fresh: readonly string[],
    more: ReadonlyMap<string, Blob>,
    signal: AbortSignal,
    tell: (now: Progress) => void,
  ) {
    const kept = prints.current
    const here = new Set((photos.now.current ?? []).map(({ id }) => id))
    for (const id of kept.keys()) if (!here.has(id)) kept.delete(id)
    const waiting = [...pictures, ...more].filter(([id]) => here.has(id) && !kept.has(id))
    const of = waiting.length
    let done = 0
    const lane = async () => {
      for (let next = waiting.pop(); next && !signal.aborted; next = waiting.pop()) {
        const pixels = await picturePixels(next[1]).catch(() => undefined)
        if (pixels) kept.set(next[0], printOf(pixels))
        tell({ doing: 'Comparing', done: ++done, of })
      }
    }
    await Promise.all(Array.from({ length: LANES }, lane))
    return signal.aborted ? [] : copiesAmong(fresh, kept)
  }
  /** Tells the photos whose picture came with the files. */
  async function add(files: readonly (File | Source)[]): Promise<string[]> {
    if (!ready || reading || !files.length) return []
    const control = new AbortController()
    stop.current = control
    setNotes([])
    setKnown(NONE_KNOWN)
    const tell = told(setReading)
    tell({ doing: 'Reading', done: 0, of: 0 })
    /** Pictures the page does not show yet. */
    const fresh = new Map<string, Blob>()
    /** All that came. */
    const came = new Map<string, Blob>()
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
          came.set(id, picture)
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
      else if (!all.length && !read.added && !read.pictured.length && !read.here.length)
        all.push('Nothing new in these files.')
      if (read.twice)
        all.push(read.twice === 1 ? 'One file was chosen twice.' : `${read.twice} files were chosen more than once.`)
      setNotes(all)
      setKnown({ here: read.here, copies: [] })
      if (read.fresh.length && !control.signal.aborted) {
        const copies = await copiesOf(read.fresh, came, control.signal, tell)
        setKnown({ here: read.here, copies })
      }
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
    setKnown(({ here, copies }) => ({
      here: here.filter((id) => !gone.has(id)),
      copies: copies.filter(({ id, of }) => !gone.has(id) && !gone.has(of)),
    }))
    removePhotoFiles(ids).catch(failed)
  }
  /** Makes one photo of each new file and the one it is a copy of, with the file that is to stay. */
  async function settleCopies(choices: readonly (Copy & { keep: Keep })[]) {
    setKnown(NONE_KNOWN)
    const some = choices.filter(({ keep }) => keep !== 'both')
    const gone: string[] = []
    let left = 0
    for (const { id, of, keep } of some) {
      const find = (one: string) => (photos.now.current ?? []).find((photo) => photo.id === one)
      const takes = keep === 'new'
      try {
        const picture = pictures.get(id)
        if (takes) {
          const file = await photoFile(id)
          if (!file || !picture) throw Error('Its file is not here.')
          await keepPhotoFile(of, picture, file)
          show([[of, picture]])
          prints.current.delete(of)
        }
        const [here, fresh] = [find(of), find(id)]
        if (!here || !fresh) continue
        change(of, oneOfTwo(here, fresh, takes))
        gone.push(id)
      } catch {
        // Both stay, so nothing is lost.
        left++
      }
    }
    if (gone.length) remove(gone)
    if (left)
      setNotes([`${left === 1 ? 'One file' : `${left} files`} could not take the place of the other. Both were kept.`])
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
    /** Of the files added last, those that were here already. */
    known,
    settleCopies,
    /** They were looked at, and all stay. */
    forgetKnown: () => setKnown(NONE_KNOWN),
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

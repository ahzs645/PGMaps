/** The photo library on the page: read from this browser, changed there, and kept as it changes. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { downloadBlob, downloadText, zipBlob } from '@/lib/download'
import type { GroundHeight } from '../campusGround'
import { readIntoLibrary } from './importFiles'
import { libraryFile, libraryTable, type LibraryPhoto } from './library'
import { keepPhotoFile, keepRecords, loadLibrary, photoFile, removePhotoFiles } from './libraryStore'

/** Long enough that a drag is one write. */
const QUIET_MS = 500
const NOT_KEPT = 'This browser could not keep the library. Save it before you close this tab.'
export const LIBRARY_NAME = 'campus-photos'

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

export function usePhotoLibrary(ground?: GroundHeight) {
  const [photos, setPhotos] = useState<LibraryPhoto[]>()
  const [pictures, setPictures] = useState<ReadonlyMap<string, Blob>>(new Map())
  const [reading, setReading] = useState<Progress>()
  const [notes, setNotes] = useState<string[]>([])
  const stop = useRef<AbortController>(undefined)
  useEffect(() => {
    let live = true
    loadLibrary().then(
      (library) => {
        if (!live) return
        setPhotos(library.photos)
        setPictures(library.pictures)
      },
      () => {
        if (!live) return
        setPhotos([])
        setNotes([NOT_KEPT])
      },
    )
    return () => {
      live = false
      stop.current?.abort()
    }
  }, [])
  /** The records as they were last read or written, and those that wait to be. */
  const kept = useRef<LibraryPhoto[]>(undefined)
  const waiting = useRef<LibraryPhoto[]>(undefined)
  const failed = useCallback(() => setNotes((was) => (was.includes(NOT_KEPT) ? was : [...was, NOT_KEPT])), [])
  const keepNow = useCallback(() => {
    if (!waiting.current) return
    kept.current = waiting.current
    waiting.current = undefined
    keepRecords(kept.current).catch(failed)
  }, [failed])
  useEffect(() => {
    if (!photos) return
    // What was just read back needs no write.
    kept.current ??= photos
    if (kept.current === photos) return
    waiting.current = photos
    const timer = window.setTimeout(keepNow, QUIET_MS)
    return () => window.clearTimeout(timer)
  }, [photos, keepNow])
  // A change made just before leaving is kept too.
  useEffect(() => {
    window.addEventListener('pagehide', keepNow)
    return () => {
      window.removeEventListener('pagehide', keepNow)
      keepNow()
    }
  }, [keepNow])

  const urls = useMemo(() => new Map([...pictures].map(([id, blob]) => [id, URL.createObjectURL(blob)])), [pictures])
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls])

  async function add(files: File[]) {
    if (!photos || reading || !files.length) return
    const control = new AbortController()
    stop.current = control
    setNotes([])
    const tell = told(setReading)
    tell({ doing: 'Reading', done: 0, of: 0 })
    const fresh = new Map(pictures)
    try {
      const read = await readIntoLibrary(photos, files, {
        pictured: new Set(pictures.keys()),
        ground,
        keep: async (id, file, picture) => {
          await keepPhotoFile(id, file, picture)
          fresh.set(id, picture)
        },
        progress: (done, of) => tell({ doing: 'Reading', done, of }),
        signal: control.signal,
      })
      waiting.current = read.photos
      keepNow()
      setPhotos(read.photos)
      const all = [...read.problems]
      if (!read.problems.length && !read.added && fresh.size === pictures.size) all.push('Nothing new in these files.')
      setNotes(all)
    } catch (error) {
      if (!control.signal.aborted) setNotes([error instanceof Error ? error.message : NOT_KEPT])
    } finally {
      if (!control.signal.aborted) {
        setPictures(fresh)
        setReading(undefined)
      }
    }
  }
  const change = (id: string, patch: Partial<LibraryPhoto>) =>
    setPhotos((was) =>
      was?.map((photo) => (photo.id === id ? { ...photo, ...patch, changed: new Date().toISOString() } : photo)),
    )
  function remove(ids: readonly string[]) {
    const gone = new Set(ids)
    setPhotos((was) => was?.filter(({ id }) => !gone.has(id)))
    setPictures((was) => new Map([...was].filter(([id]) => !gone.has(id))))
    removePhotoFiles(ids).catch(failed)
  }
  /** `details` is the library's file, `table` the same for a spreadsheet, `all` both with the photos in one archive. */
  async function save(what: 'details' | 'table' | 'all') {
    if (!photos) return
    const text = libraryFile(photos, new Date().toISOString())
    if (what === 'details') return downloadText(text, `${LIBRARY_NAME}.json`, 'application/json')
    if (what === 'table') return downloadText(libraryTable(photos), `${LIBRARY_NAME}.csv`, 'text/csv')
    const here = photos.filter(({ id }) => pictures.has(id))
    const tell = told(setReading)
    tell({ doing: 'Saving', done: 0, of: here.length })
    try {
      const files: { name: string; data: Blob | string }[] = [
        { name: `${LIBRARY_NAME}.json`, data: text },
        { name: `${LIBRARY_NAME}.csv`, data: libraryTable(photos) },
      ]
      const used = new Set<string>()
      for (const [i, { id, name }] of here.entries()) {
        const file = await photoFile(id)
        // Two photos with one name go in folders of their own, so each keeps its name.
        if (file) files.push({ name: `photos/${used.has(name) ? id + '/' : ''}${name}`, data: file })
        used.add(name)
        tell({ doing: 'Saving', done: i + 1, of: here.length })
      }
      downloadBlob(await zipBlob(files), `${LIBRARY_NAME}.zip`)
    } catch {
      setNotes(['The photos could not be put in one file. Save the details instead.'])
    } finally {
      setReading(undefined)
    }
  }
  return { photos, pictures, urls, reading, notes, add, change, remove, save }
}
export type PhotoLibrary = ReturnType<typeof usePhotoLibrary>

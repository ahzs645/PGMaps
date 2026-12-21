/**
 * The raster sources a person brings, shared by every page that offers raster data: a GeoTIFF link
 * or a source file is kept in this browser (its descriptor only, never its cells); GeoTIFFs picked
 * from the computer are kept for this visit only, since a page cannot open them again. Never in a
 * project file.
 *
 * An atom of the web app's registry (`docs/state-atoms.md`, **Stores**): every tool reads the same
 * value, through `useMyRasterSources` or `myRasterSourcesAtom` with `useAppAtomValue`.
 */
import { Atom } from 'effect/reactivity'
import { appStore, useAppAtomValue } from '@/lib/state/web/appRegistry'
import { parseRasterSource } from '@/lib/rasterSources/parse'
import type { RasterSource } from '@/lib/rasterSources/types'

const STORAGE_KEY = 'pgmaps-raster-sources'
/** Sources a browser keeps; the oldest goes past it. */
export const MY_RASTER_SOURCES_KEPT = 40

export interface MyRasterSources {
  /** Descriptors kept in this browser. */
  kept: RasterSource[]
  /** File sources for this visit, with their files. */
  files: { source: RasterSource; files: (Blob & { name: string })[] }[]
}

function readKept(): RasterSource[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as unknown[]
    return raw.flatMap((entry) => {
      const { source } = parseRasterSource(entry)
      return source ? [source] : []
    })
  } catch {
    return []
  }
}

/** The person's sources: read from this browser on first use, kept there on every change. */
export const myRasterSourcesAtom = Atom.writable(
  (): MyRasterSources => ({ kept: readKept(), files: [] }),
  (ctx, next: MyRasterSources) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next.kept))
    } catch {
      // A browser that keeps nothing keeps them for this visit.
    }
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('pgmaps:my-raster-sources'))

const store = appStore(myRasterSourcesAtom)
const current = store.get
const set = store.set

let added = 0
/** An id of the person's own, never one of the built-in ones. */
export const myRasterId = (label: string) => {
  added += 1
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)
  return `my:${slug || 'source'}-${Date.now().toString(36)}${added}`
}

export const myRasterSources = {
  get: current,
  subscribe: store.subscribe,
  /** Keeps a descriptor (a link or a source file), replacing one with the same id. */
  keep(source: RasterSource) {
    const s = current()
    set({ ...s, kept: [...s.kept.filter((k) => k.id !== source.id), source].slice(-MY_RASTER_SOURCES_KEPT) })
  },
  /** Adds picked files as a source for this visit. */
  addFiles(source: RasterSource, files: (Blob & { name: string })[]) {
    const s = current()
    set({ ...s, files: [...s.files.filter((f) => f.source.id !== source.id), { source, files }] })
  },
  remove(id: string) {
    const s = current()
    set({ kept: s.kept.filter((k) => k.id !== id), files: s.files.filter((f) => f.source.id !== id) })
  },
}

/** The person's sources, live: every source, and the files behind a file source. */
export function useMyRasterSources() {
  const s = useAppAtomValue(myRasterSourcesAtom)
  return {
    sources: [...s.kept, ...s.files.map((f) => f.source)],
    filesFor: (id: string) => s.files.find((f) => f.source.id === id)?.files,
  }
}

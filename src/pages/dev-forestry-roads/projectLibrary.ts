import type { RoadProject } from './types'
import { isAccessInvestigation, mappedRoadRecordCount } from './investigationWorkspace'
import { parseProject } from './project'
import { keepStoragePersistent } from '../../lib/offline/persistentStorage'

/**
 * Projects kept in this browser. Each project lives under `project:<id>` in the workspace's
 * IndexedDB store, `library` lists them for the picker and `active` names the one to reopen.
 * The ids are storage keys only; they never enter the project file. RoadEng's own terrain files
 * live beside them in `roadEngTerrainStore.ts`; each entry lists the ones its project names
 * (`roadEngTer`), and deleting a project removes those no other project names.
 */
const DATABASE = 'pgmaps-forestry-roads-v1'
const STORE = 'projects'
/** The single autosave slot used before the library existed; migrated on first read. */
const LEGACY_KEY = 'current'

export interface LibraryEntry {
  id: string
  name: string
  terrain: string
  roads: number
  workspaceMode?: 'design' | 'access-investigation'
  openingId?: string
  blocks?: number
  roadRecords?: number
  /** SHA-256 of each RoadEng terrain file the project names (`roadEngTerrainStore.ts`). */
  roadEngTer?: string[]
  /** Fingerprint of the own large GeoTIFF the project's terrain was read from (`ownDemStore.ts`). */
  ownDem?: string[]
  updatedAt: number
}

/** Newest first, one entry per id. */
export function upsertEntry(entries: readonly LibraryEntry[], entry: LibraryEntry): LibraryEntry[] {
  return [entry, ...entries.filter((e) => e.id !== entry.id)].sort((a, b) => b.updatedAt - a.updatedAt)
}

export function libraryEntry(id: string, project: RoadProject, updatedAt = Date.now()): LibraryEntry {
  return {
    id,
    name: project.name || 'Untitled road project',
    terrain: project.terrain.name,
    // Neither an investigation's nor an empty design's hidden placeholder is a road.
    roads: isAccessInvestigation(project)
      ? 0
      : project.alignments.filter((alignment) => alignment.id !== project.designPlaceholderId).length,
    workspaceMode: isAccessInvestigation(project) ? 'access-investigation' : 'design',
    ...(project.investigation ? { openingId: project.investigation.openingId } : {}),
    blocks: project.context.filter((feature) => feature.kind === 'harvest').length,
    roadRecords: mappedRoadRecordCount(project),
    ...(project.terrain.roadEngSource?.original ? { roadEngTer: [project.terrain.roadEngSource.original.sha256] } : {}),
    ...(project.terrain.ownDem ? { ownDem: [project.terrain.ownDem.fingerprint] } : {}),
    updatedAt,
  }
}

function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result,
        transaction = db.transaction(STORE, mode),
        result = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => {
        db.close()
        resolve(result())
      }
      transaction.onerror = () => {
        db.close()
        reject(transaction.error)
      }
    }
  })
}
const get = <T>(store: IDBObjectStore, key: string) => {
  const request = store.get(key)
  return () => request.result as T | undefined
}

/** The library and the project to reopen, moving a pre-library autosave into it once. */
export async function readLibrary(): Promise<{ entries: LibraryEntry[]; activeId: string | null }> {
  const { entries, activeId, legacy } = await withStore('readonly', (store) => {
    const entries = get<LibraryEntry[]>(store, 'library'),
      activeId = get<string>(store, 'active'),
      legacy = get<RoadProject>(store, LEGACY_KEY)
    return () => ({ entries: entries() ?? [], activeId: activeId() ?? null, legacy: legacy() })
  })
  if (entries.length) {
    // Older index rows counted the pilot's required internal alignment as a road. Refresh
    // summaries from validated saved records once, keeping the original modification times.
    const refreshed = await Promise.all(
      entries.map(async (entry) => {
        if (entry.workspaceMode !== undefined && entry.blocks !== undefined && entry.roadRecords !== undefined)
          return entry
        try {
          const saved = await readProject(entry.id)
          return saved ? libraryEntry(entry.id, parseProject(saved), entry.updatedAt) : entry
        } catch {
          return entry
        }
      }),
    )
    if (refreshed.some((entry, index) => entry !== entries[index]))
      await withStore('readwrite', (store) => {
        store.put(refreshed, 'library')
        return () => undefined
      })
    return { entries: refreshed, activeId }
  }
  if (!legacy) return { entries, activeId }
  const id = crypto.randomUUID()
  const migrated = parseProject(legacy)
  await writeProject(id, migrated, [])
  return { entries: [libraryEntry(id, migrated)], activeId: id }
}

export const readProject = (id: string) => withStore('readonly', (store) => get<RoadProject>(store, `project:${id}`))

/** Saves a project, makes it the one to reopen and returns the updated library. */
export function writeProject(id: string, project: RoadProject, entries: readonly LibraryEntry[]) {
  const next = upsertEntry(entries, libraryEntry(id, project))
  // A project kept only here must not be cleared with the browser's caches.
  keepStoragePersistent()
  return withStore('readwrite', (store) => {
    store.put(project, `project:${id}`)
    store.put(next, 'library')
    store.put(id, 'active')
    return () => next
  })
}

/** Adds a project without opening it, e.g. a duplicate. */
export function addProject(id: string, project: RoadProject, entries: readonly LibraryEntry[]) {
  const next = upsertEntry(entries, libraryEntry(id, project))
  return withStore('readwrite', (store) => {
    store.put(project, `project:${id}`)
    store.put(next, 'library')
    return () => next
  })
}

export async function deleteProject(id: string, entries: readonly LibraryEntry[]) {
  const next = entries.filter((e) => e.id !== id)
  const saved = await withStore('readwrite', (store) => {
    store.delete(`project:${id}`)
    store.put(next, 'library')
    return () => next
  })
  // RoadEng terrain files only the deleted project named; a failure here leaves them for next time.
  try {
    const { pruneRoadEngOriginals } = await import('./roadEngTerrainStore')
    await pruneRoadEngOriginals(next.flatMap((e) => e.roadEngTer ?? []))
  } catch {
    // Pruning is housekeeping; the project is deleted either way.
  }
  try {
    const { pruneOwnDems } = await import('./ownDemStore')
    await pruneOwnDems(next.flatMap((e) => e.ownDem ?? []))
  } catch {
    // As above.
  }
  return saved
}

/** The training example keeps its own slot outside the library, as before. */
export function writeTraining(project: RoadProject) {
  return withStore('readwrite', (store) => {
    store.put(project, 'training')
    return () => undefined
  })
}

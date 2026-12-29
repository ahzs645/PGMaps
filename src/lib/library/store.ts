/**
 * The library's operations over any place records are kept (docs/library-and-sharing.md). A
 * `LibraryBackend` only loads every record and writes changed ones in one transaction: IndexedDB on
 * the web (src/lib/library/web/indexedDbBackend.ts), SQLite in PGMaps Field
 * (apps/mobile/src/library/sqliteBackend.ts), memory in tests. Every rule lives here, once.
 *
 * A server store later is one more backend or a sync adapter beside one: records already carry
 * ids, `updatedAt`, `revision` and tombstones, and nothing here assumes a single device.
 */
import { distanceMetres, geometryCentre } from './geometry'
import { contentHash, sameContent } from './hash'
import { queryItems, type LibraryQuery } from './query'
import { restoreRecords } from './restore'
import { type ListImportPlan } from './share'
import {
  EMPTY_LIBRARY,
  MAX_FOLDER_NAME_LENGTH,
  MAX_LIST_ITEMS,
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
  cleanText,
  normaliseContent,
  randomId,
  readVisits,
  readStages,
  type Completion,
  type LibraryFolder,
  type LibraryItem,
  type LibraryItemInput,
  type LibraryList,
  type LibraryRecordBase,
  type LibraryRecords,
} from './model'

export interface LibraryChange {
  items?: LibraryItem[]
  folders?: LibraryFolder[]
  lists?: LibraryList[]
}

export interface LibraryBackend {
  /** Every record, tombstones included. */
  load(): Promise<LibraryRecords>
  /** Upserts every record in `change` in one transaction: all or none. */
  write(change: LibraryChange): Promise<void>
  /** Another tab or process changed the records. */
  subscribe?(listener: () => void): () => void
}

export interface LibraryContext {
  /** ISO time; pass the tool's clock, never read the machine's in a rule. */
  now: () => string
  newId?: () => string
}

export interface SaveResult {
  item: LibraryItem
  /** The item was already in the library (same content); nothing was added. */
  existing: boolean
}

export interface ItemPatch {
  stages?: LibraryItem['stages']
  relief?: string
  topo?: string
  title?: string
  notes?: string
  tags?: readonly string[]
  colour?: string | null
  folderId?: string | null
  geometry?: unknown
}

export interface LibraryStore {
  /** Live records (no tombstones). */
  records(): Promise<LibraryRecords>
  list(query?: LibraryQuery): Promise<LibraryItem[]>
  get(id: string): Promise<LibraryItem | null>
  /** Saves new items; with `dedupe` an item whose content is already kept is returned instead. */
  save(
    inputs: readonly LibraryItemInput[],
    options?: { folderId?: string | null; dedupe?: boolean },
  ): Promise<SaveResult[]>
  update(id: string, patch: ItemPatch): Promise<LibraryItem>
  /** Adds a visit to an item's journal, now unless `at` says when. The item's shared content is untouched. */
  checkIn(
    id: string,
    note?: string,
    at?: string,
    completion?: Completion,
    track?: LibraryItemInput | readonly LibraryItemInput[],
  ): Promise<LibraryItem>
  /** Takes the visit of that moment out of the journal. */
  removeVisit(id: string, at: string): Promise<LibraryItem>
  move(ids: readonly string[], folderId: string | null): Promise<void>
  /** Tombstones the items and takes them out of every list. */
  delete(ids: readonly string[]): Promise<void>
  createFolder(name: string): Promise<LibraryFolder>
  renameFolder(id: string, name: string): Promise<LibraryFolder>
  /** Tombstones the folder; its items and lists move to the top level. */
  deleteFolder(id: string): Promise<void>
  createList(
    name: string,
    options?: { folderId?: string | null; itemIds?: readonly string[]; description?: string },
  ): Promise<LibraryList>
  updateList(
    id: string,
    patch: { name?: string; description?: string; folderId?: string | null; itemIds?: readonly string[] },
  ): Promise<LibraryList>
  addToList(id: string, itemIds: readonly string[]): Promise<LibraryList>
  removeFromList(id: string, itemIds: readonly string[]): Promise<LibraryList>
  /** Moves one item to `index` in the list's order. */
  moveInList(id: string, itemId: string, index: number): Promise<LibraryList>
  /** Tombstones the list; its items stay in the library. */
  deleteList(id: string): Promise<void>
  /** The list's share id, made the first time it is shared. */
  shareId(id: string): Promise<string>
  /** Applies a previewed import: new items, matched ones reused, a same-share-id list replaced. */
  importList(plan: ListImportPlan, options?: { folderId?: string | null }): Promise<LibraryList>
  /** Puts a backup's records back beside these (`restore.ts`); returns how many items changed. */
  restore(backup: LibraryRecords): Promise<number>
  subscribe(listener: () => void): () => void
}

function touch<T extends LibraryRecordBase>(record: T, now: string, patch: Partial<T>): T {
  return { ...record, ...patch, updatedAt: now, revision: record.revision + 1 }
}

const live = <T extends { deleted?: boolean }>(records: readonly T[]) => records.filter((r) => !r.deleted)

/** A corrected copy of the same place: its kind and name, and no more than 500 m away. */
function samePlace(a: LibraryItem, b: LibraryItem) {
  if (a.kind !== b.kind || !a.title || a.title.toLowerCase() !== b.title.toLowerCase()) return false
  const at = geometryCentre(b.geometry)
  return at ? distanceMetres(at, a.geometry) <= 500 : !a.geometry
}

export function createLibraryStore(backend: LibraryBackend, context: LibraryContext): LibraryStore {
  const newId = context.newId ?? (() => randomId())
  const listeners = new Set<() => void>()
  let cache: Promise<LibraryRecords> | null = null
  // Writes run one at a time so each reads what the last one wrote.
  let queue: Promise<unknown> = Promise.resolve()

  const notify = () => listeners.forEach((listener) => listener())
  backend.subscribe?.(() => {
    cache = null
    notify()
  })

  const load = () => (cache ??= backend.load().catch((error) => ((cache = null), Promise.reject(error))))

  function mutate<R>(run: (records: LibraryRecords, now: string) => { change: LibraryChange; result: R }): Promise<R> {
    const next = queue.then(async () => {
      const records = await load()
      const { change, result } = run(records, context.now())
      await backend.write(change)
      cache = Promise.resolve(merge(records, change))
      notify()
      return result
    })
    queue = next.catch(() => undefined)
    return next
  }

  const findItem = (records: LibraryRecords, id: string) => {
    const item = records.items.find((i) => i.id === id && !i.deleted)
    if (!item) throw Error('That item is no longer in the library.')
    return item
  }
  const findList = (records: LibraryRecords, id: string) => {
    const list = records.lists.find((l) => l.id === id && !l.deleted)
    if (!list) throw Error('That list is no longer in the library.')
    return list
  }
  const findFolder = (records: LibraryRecords, id: string) => {
    const folder = records.folders.find((f) => f.id === id && !f.deleted)
    if (!folder) throw Error('That folder is no longer in the library.')
    return folder
  }
  const checkFolder = (records: LibraryRecords, folderId: string | null | undefined) =>
    folderId ? findFolder(records, folderId).id : null
  const liveItemIds = (records: LibraryRecords, ids: readonly string[]) => {
    const known = new Set(live(records.items).map((item) => item.id))
    return [...new Set(ids)].filter((id) => known.has(id))
  }
  const checkLength = (ids: readonly string[]) => {
    if (ids.length > MAX_LIST_ITEMS) throw Error(`A list holds up to ${MAX_LIST_ITEMS} items.`)
    return [...ids]
  }

  function newItem(input: LibraryItemInput, folderId: string | null, now: string): LibraryItem {
    const content = normaliseContent(input)
    if (!content) throw Error('That shape cannot be kept: check it has a place, or that a line has two points.')
    return {
      id: newId(),
      createdAt: now,
      updatedAt: now,
      revision: 1,
      ...content,
      folderId,
      contentHash: contentHash(content),
    }
  }

  function updateListRecord(id: string, change: (list: LibraryList, records: LibraryRecords) => Partial<LibraryList>) {
    return mutate((records, now) => {
      const list = findList(records, id)
      const next = touch(list, now, change(list, records))
      return { change: { lists: [next] }, result: next }
    })
  }

  return {
    async records() {
      const records = await load()
      return { items: live(records.items), folders: live(records.folders), lists: live(records.lists) }
    },
    async list(query) {
      return queryItems((await load()).items, query)
    },
    async get(id) {
      return (await load()).items.find((item) => item.id === id && !item.deleted) ?? null
    },
    save(inputs, options = {}) {
      return mutate((records, now) => {
        const folderId = checkFolder(records, options.folderId)
        const kept = live(records.items)
        const results: SaveResult[] = []
        const added: LibraryItem[] = []
        for (const input of inputs) {
          const item = newItem(input, folderId, now)
          const existing = options.dedupe
            ? [...kept, ...added].find((other) => other.contentHash === item.contentHash && sameContent(other, item))
            : undefined
          if (existing) {
            // Upgrading an older guide entry must preserve personal edits and visits.
            if (
              item.trail &&
              existing.source?.name === 'Hiker Atlas' &&
              item.source?.name === 'Hiker Atlas' &&
              (!existing.trail ||
                (!existing.trail.stops?.length && item.trail.stops?.length) ||
                (!existing.trail.oneWay && item.trail.oneWay))
            ) {
              const updated = touch(existing, now, {
                trail: { ...item.trail, oneWay: existing.trail?.oneWay || item.trail.oneWay },
              })
              added.push(updated)
              results.push({ item: updated, existing: true })
            } else results.push({ item: existing, existing: true })
          } else {
            added.push(item)
            results.push({ item, existing: false })
          }
        }
        return { change: { items: added }, result: results }
      })
    },
    update(id, patch) {
      return mutate((records, now) => {
        const item = findItem(records, id)
        if (patch.geometry !== undefined && item.trail?.oneWay)
          throw Error('The direction of this route is restricted.')
        const content = normaliseContent({
          ...item,
          ...(patch.geometry !== undefined ? { trail: undefined } : {}),
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
          ...(patch.geometry !== undefined ? { geometry: patch.geometry } : {}),
          colour: patch.colour === undefined ? item.colour : (patch.colour ?? undefined),
        })
        if (!content) throw Error('That change would leave the item without a usable shape.')
        const folderId = patch.folderId === undefined ? item.folderId : checkFolder(records, patch.folderId)
        const rest: LibraryItem = { ...item }
        delete rest.colour
        if (patch.stages !== undefined) rest.stages = readStages(patch.stages)
        if (patch.topo !== undefined && patch.topo.length <= 1200000) {
          if (patch.topo) rest.topo = patch.topo
          else delete rest.topo
        }
        if (patch.relief !== undefined && patch.relief.length < 64000) rest.relief = patch.relief
        if (patch.geometry !== undefined) {
          delete rest.topo
          delete rest.relief
          delete rest.trail
          delete rest.stages
        }
        const next = touch(rest, now, { ...content, folderId, contentHash: contentHash(content) })
        return { change: { items: [next] }, result: next }
      })
    },
    checkIn(id, note = '', at, completion, track) {
      return mutate((records, now) => {
        const item = findItem(records, id)
        const visits = readVisits([{ at: at ?? now, note, completion }, ...(item.visits ?? [])])
        const next = touch(item, now, { visits })
        // A background recording can contain multiple separated legs. Commit all legs
        // and the private completion together, so a failed write leaves the journal usable.
        const legs = track ? (Array.isArray(track) ? track : [track]) : []
        if (completion && at && item.visits?.some((v) => v.at === at && v.completion))
          return { change: {}, result: item }
        return { change: { items: [next, ...legs.map((v) => newItem(v, null, now))] }, result: next }
      })
    },
    removeVisit(id, at) {
      return mutate((records, now) => {
        const item = findItem(records, id)
        const next = touch(item, now, { visits: (item.visits ?? []).filter((visit) => visit.at !== at) })
        return { change: { items: [next] }, result: next }
      })
    },
    move(ids, folderId) {
      return mutate((records, now) => {
        const target = checkFolder(records, folderId)
        const items = ids.map((id) => findItem(records, id)).filter((item) => item.folderId !== target)
        return { change: { items: items.map((item) => touch(item, now, { folderId: target })) }, result: undefined }
      })
    },
    delete(ids) {
      return mutate((records, now) => {
        const gone = new Set(ids)
        const items = live(records.items)
          .filter((item) => gone.has(item.id))
          .map((item) => touch(item, now, { deleted: true }))
        const lists = live(records.lists)
          .filter((list) => list.itemIds.some((id) => gone.has(id)))
          .map((list) => touch(list, now, { itemIds: list.itemIds.filter((id) => !gone.has(id)) }))
        return { change: { items, lists }, result: undefined }
      })
    },
    createFolder(name) {
      return mutate((_records, now) => {
        const folder: LibraryFolder = {
          id: newId(),
          createdAt: now,
          updatedAt: now,
          revision: 1,
          name: cleanText(name, MAX_FOLDER_NAME_LENGTH) || 'New folder',
        }
        return { change: { folders: [folder] }, result: folder }
      })
    },
    renameFolder(id, name) {
      return mutate((records, now) => {
        const folder = touch(findFolder(records, id), now, {
          name: cleanText(name, MAX_FOLDER_NAME_LENGTH) || 'Folder',
        })
        return { change: { folders: [folder] }, result: folder }
      })
    },
    deleteFolder(id) {
      return mutate((records, now) => {
        const folder = touch(findFolder(records, id), now, { deleted: true })
        const items = live(records.items)
          .filter((item) => item.folderId === id)
          .map((item) => touch(item, now, { folderId: null }))
        const lists = live(records.lists)
          .filter((list) => list.folderId === id)
          .map((list) => touch(list, now, { folderId: null }))
        return { change: { folders: [folder], items, lists }, result: undefined }
      })
    },
    createList(name, options = {}) {
      return mutate((records, now) => {
        const list: LibraryList = {
          id: newId(),
          createdAt: now,
          updatedAt: now,
          revision: 1,
          name: cleanText(name, MAX_TITLE_LENGTH) || 'New list',
          description: cleanText(options.description, MAX_NOTES_LENGTH, true),
          folderId: checkFolder(records, options.folderId),
          itemIds: checkLength(liveItemIds(records, options.itemIds ?? [])),
        }
        return { change: { lists: [list] }, result: list }
      })
    },
    updateList(id, patch) {
      return updateListRecord(id, (_list, records) => ({
        ...(patch.name !== undefined ? { name: cleanText(patch.name, MAX_TITLE_LENGTH) || 'List' } : {}),
        ...(patch.description !== undefined
          ? { description: cleanText(patch.description, MAX_NOTES_LENGTH, true) }
          : {}),
        ...(patch.folderId !== undefined ? { folderId: checkFolder(records, patch.folderId) } : {}),
        ...(patch.itemIds !== undefined ? { itemIds: checkLength(liveItemIds(records, patch.itemIds)) } : {}),
      }))
    },
    addToList(id, itemIds) {
      return updateListRecord(id, (list, records) => ({
        itemIds: checkLength(liveItemIds(records, [...list.itemIds, ...itemIds])),
      }))
    },
    removeFromList(id, itemIds) {
      const gone = new Set(itemIds)
      return updateListRecord(id, (list) => ({ itemIds: list.itemIds.filter((itemId) => !gone.has(itemId)) }))
    },
    moveInList(id, itemId, index) {
      return updateListRecord(id, (list) => {
        const rest = list.itemIds.filter((other) => other !== itemId)
        if (rest.length === list.itemIds.length) return {}
        const at = Math.max(0, Math.min(rest.length, Math.round(index)))
        return { itemIds: [...rest.slice(0, at), itemId, ...rest.slice(at)] }
      })
    },
    deleteList(id) {
      return mutate((records, now) => {
        const list = touch(findList(records, id), now, { deleted: true })
        return { change: { lists: [list] }, result: undefined }
      })
    },
    restore(backup) {
      return mutate((records, now) => {
        const change = restoreRecords(records, backup, now)
        return { change, result: change.items.length }
      })
    },
    async shareId(id) {
      const current = findList(await load(), id)
      if (current.shareId) return current.shareId
      // A share id is never a local id: a fresh random one, kept with the list.
      const list = await updateListRecord(id, (list) => (list.shareId ? {} : { shareId: randomId(20) }))
      return list.shareId!
    },
    importList(plan, options = {}) {
      return mutate((records, now) => {
        const folderId = checkFolder(records, options.folderId ?? plan.replaces?.folderId ?? null)
        const added: LibraryItem[] = []
        const itemIds: string[] = []
        for (const entry of plan.entries) {
          // The preview may be stale; match again against what is kept now.
          const match = entry.match && records.items.find((item) => item.id === entry.match!.id && !item.deleted)
          if (match) {
            itemIds.push(match.id)
            continue
          }
          const item = newItem(entry.item, folderId, now)
          const simplified = entry.item.hash !== item.contentHash
          added.push(simplified ? { ...item, originHash: entry.item.hash } : item)
          itemIds.push(item.id)
        }
        const replaces = plan.replaces && records.lists.find((list) => list.id === plan.replaces!.id && !list.deleted)
        // The sender corrected a place the person has been to: its journal goes to the new copy too.
        for (const before of replaces ? replaces.itemIds : []) {
          const left = itemIds.includes(before) ? undefined : records.items.find((item) => item.id === before)
          const index = left?.visits?.length ? added.findIndex((item) => samePlace(item, left)) : -1
          if (index >= 0)
            added[index] = { ...added[index], visits: readVisits([...(added[index].visits ?? []), ...left!.visits!]) }
        }
        const fields = {
          name: plan.shared.name,
          description: plan.shared.description,
          itemIds: checkLength([...new Set(itemIds)]),
          shareId: plan.shared.id,
          ...(plan.shared.updatedAt ? { sharedUpdatedAt: plan.shared.updatedAt } : {}),
        }
        const list: LibraryList = replaces
          ? touch(replaces, now, fields)
          : { id: newId(), createdAt: now, updatedAt: now, revision: 1, folderId, ...fields }
        return { change: { items: added, lists: [list] }, result: list }
      })
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** Records with a change applied (upsert by id). */
export function merge(records: LibraryRecords, change: LibraryChange): LibraryRecords {
  const upsert = <T extends { id: string }>(current: T[], next: T[] | undefined) => {
    if (!next?.length) return current
    const byId = new Map(current.map((record) => [record.id, record]))
    for (const record of next) byId.set(record.id, record)
    return [...byId.values()]
  }
  return {
    items: upsert(records.items, change.items),
    folders: upsert(records.folders, change.folders),
    lists: upsert(records.lists, change.lists),
  }
}

/** A backend in memory: tests, and a fallback where no database can be opened. */
export function memoryBackend(initial: LibraryRecords = EMPTY_LIBRARY): LibraryBackend & { records: LibraryRecords } {
  const state = { records: initial }
  return {
    get records() {
      return state.records
    },
    async load() {
      return state.records
    },
    async write(change) {
      state.records = merge(state.records, change)
    },
  }
}

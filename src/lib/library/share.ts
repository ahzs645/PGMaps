/**
 * Sharing a library list as a copy (docs/library-and-sharing.md): the list's name, its items'
 * content in order, and one random share id. No local item id, revision or folder leaves the
 * device. On import, items are matched by content hash, and a list with the same share id is
 * replaced rather than duplicated.
 */
import {
  FILE_MAX_BYTES,
  SHARE_FILE_EXTENSION,
  ShareTooLargeError,
  shareFileText,
  shareLink,
  type ShareEnvelope,
} from '../share/envelope'
import { contentHash, sameContent } from './hash'
import { simplifyGeometry, vertexCount } from './geometry'
import {
  MAX_LIST_ITEMS,
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
  asRecord,
  cleanText,
  downsample,
  listItems,
  normaliseContent,
  exportedTrail,
  validRecordId,
  validTime,
  type LibraryContent,
  type LibraryGeometry,
  type LibraryItem,
  type LibraryList,
  type LibraryRecords,
} from './model'

export const LIBRARY_LIST_SHARE = 'library-list'

/** One item as it travels: content only, with the sender's hash of its full geometry. */
export interface SharedItem extends LibraryContent {
  hash: string
}

export interface SharedList {
  /** The list's share id (never its local id). */
  id: string
  name: string
  description: string
  /** When the sender last changed the list, to say whether a copy is newer. */
  updatedAt?: string
  items: SharedItem[]
}

export type LibraryListEnvelope = ShareEnvelope<'library-list', SharedList>

/** Link budgets: each step simplifies lines further (metres) and caps vertices a line. */
export const LINK_SIMPLIFY_STEPS: ReadonlyArray<{ toleranceM: number; maxVertices: number }> = [
  { toleranceM: 0, maxVertices: Infinity },
  { toleranceM: 2, maxVertices: 400 },
  { toleranceM: 5, maxVertices: 400 },
  { toleranceM: 10, maxVertices: 200 },
  { toleranceM: 25, maxVertices: 120 },
  { toleranceM: 50, maxVertices: 80 },
]

function sharedItem(item: LibraryItem, toleranceM: number, maxVertices: number): SharedItem {
  let geometry: LibraryGeometry | null = simplifyGeometry(item.geometry, toleranceM)
  if (geometry?.type === 'LineString' && geometry.coordinates.length > maxVertices)
    geometry = { type: 'LineString', coordinates: downsample(geometry.coordinates, maxVertices) }
  if (geometry?.type === 'Polygon' && Number.isFinite(maxVertices))
    geometry = {
      type: 'Polygon',
      coordinates: geometry.coordinates.map((ring) =>
        ring.length > maxVertices ? [...downsample(ring.slice(0, -1), maxVertices - 1), ring[0]] : ring,
      ),
    }
  return {
    kind: item.kind,
    title: item.title,
    notes: item.notes,
    tags: item.tags,
    geometry,
    ...(item.colour ? { colour: item.colour } : {}),
    ...(item.trail ? { trail: item.trail } : {}),
    ...(item.source ? { source: item.source } : {}),
    // The hash of what the sender has, so a later full copy matches this simplified one.
    hash: item.originHash ?? item.contentHash,
  }
}

export function listEnvelope(
  list: Pick<LibraryList, 'name' | 'description' | 'updatedAt'>,
  items: readonly LibraryItem[],
  shareId: string,
  step: { toleranceM: number; maxVertices: number } = LINK_SIMPLIFY_STEPS[0],
): LibraryListEnvelope {
  if (items.length > MAX_LIST_ITEMS) throw Error(`A shared list holds up to ${MAX_LIST_ITEMS} items.`)
  return {
    v: 1,
    kind: LIBRARY_LIST_SHARE,
    data: {
      id: shareId,
      name: list.name,
      description: list.description,
      updatedAt: list.updatedAt,
      items: items.map((item) =>
        sharedItem({ ...item, trail: exportedTrail(item, items) }, step.toleranceM, step.maxVertices),
      ),
    },
  }
}

export type ListShare =
  | {
      kind: 'link'
      link: string
      envelope: LibraryListEnvelope
      /** Metres lines were simplified by to fit; 0 when nothing was. */
      toleranceM: number
      vertices: { full: number; shared: number }
    }
  | { kind: 'file'; reason: 'too-large'; envelope: LibraryListEnvelope }

/**
 * A link for the list when one fits `LINK_MAX_CHARS`, simplifying lines step by step
 * (`LINK_SIMPLIFY_STEPS`); otherwise `kind: 'file'`: send `listShareFile` instead. Points and the
 * order are never dropped.
 */
export function shareList(
  list: LibraryList,
  records: Pick<LibraryRecords, 'items'>,
  shareId: string,
  origin?: string,
): ListShare {
  const items = listItems(list, records.items)
  const full = items.reduce((sum, item) => sum + vertexCount(item.geometry), 0)
  for (const step of LINK_SIMPLIFY_STEPS) {
    const envelope = listEnvelope(list, items, shareId, step)
    try {
      const link = shareLink(envelope, origin)
      const shared = envelope.data.items.reduce((sum, item) => sum + vertexCount(item.geometry), 0)
      return { kind: 'link', link, envelope, toleranceM: step.toleranceM, vertices: { full, shared } }
    } catch (error) {
      if (!(error instanceof ShareTooLargeError)) throw error
    }
  }
  return { kind: 'file', reason: 'too-large', envelope: listEnvelope(list, items, shareId) }
}

export function shareFileName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return (slug || 'pgmaps-list') + SHARE_FILE_EXTENSION
}

/** The whole list, unsimplified, as a `.pgmaps.json` file. */
export function listShareFile(list: LibraryList, records: Pick<LibraryRecords, 'items'>, shareId: string) {
  const envelope = listEnvelope(list, listItems(list, records.items), shareId)
  return { name: shareFileName(list.name), text: shareFileText(envelope), maxBytes: FILE_MAX_BYTES }
}

/** The list in an envelope, checked and cleaned; items that cannot be read are counted, not kept. */
export function readSharedList(envelope: ShareEnvelope): { list: SharedList; skipped: number } {
  if (envelope.kind !== LIBRARY_LIST_SHARE) throw Error('This share is not a list.')
  const data = asRecord(envelope.data)
  if (!data || !validRecordId(data.id) || !Array.isArray(data.items))
    throw Error('This shared list is incomplete or invalid.')
  if (data.items.length > MAX_LIST_ITEMS) throw Error(`A shared list holds up to ${MAX_LIST_ITEMS} items.`)
  let skipped = 0
  const items: SharedItem[] = []
  for (const entry of data.items) {
    const content = normaliseContent(entry)
    const hash = asRecord(entry)?.hash
    if (!content) {
      skipped++
      continue
    }
    items.push({
      ...content,
      hash: typeof hash === 'string' && /^[0-9a-f]{16}$/.test(hash) ? hash : contentHash(content),
    })
  }
  return {
    list: {
      id: data.id,
      name: cleanText(data.name, MAX_TITLE_LENGTH) || 'Shared list',
      description: cleanText(data.description, MAX_NOTES_LENGTH, true),
      ...(validTime(data.updatedAt) ? { updatedAt: data.updatedAt } : {}),
      items,
    },
    skipped,
  }
}

/** One incoming item and the local item it matches, if any. */
export interface ImportEntry {
  item: SharedItem
  /** The hash of the content as received (it differs from `item.hash` when the link simplified it). */
  receivedHash: string
  match?: LibraryItem
}

export interface ListImportPlan {
  shared: SharedList
  /** The local list a newer copy replaces (same share id). */
  replaces?: LibraryList
  entries: ImportEntry[]
  /** Items new to this library. */
  added: number
  /** Items already in it (matched by content). */
  matched: number
  /** Items of the replaced list that the new copy leaves out; they stay in the library. */
  leftOut: number
  /** Whether the copy is older than the one already imported. */
  older: boolean
  skipped: number
}

/** Finds a local item with the same content; a hash proposes, the canonical text confirms. */
export function matchItem(
  items: readonly LibraryItem[],
  incoming: SharedItem,
  receivedHash: string,
): LibraryItem | undefined {
  const live = items.filter((item) => !item.deleted)
  return (
    live.find((item) => item.contentHash === receivedHash && sameContent(item, incoming)) ??
    // The sender's hash of a geometry the link simplified: no canonical text to compare.
    (incoming.hash === receivedHash
      ? live.find((item) => item.originHash === receivedHash)
      : live.find((item) => item.contentHash === incoming.hash || item.originHash === incoming.hash))
  )
}

/** What importing a shared list would do, for the preview; nothing is written. */
export function planListImport(records: LibraryRecords, read: { list: SharedList; skipped: number }): ListImportPlan {
  const { list: shared, skipped } = read
  const replaces = records.lists.find((list) => !list.deleted && list.shareId === shared.id)
  const seen = new Set<string>()
  const entries: ImportEntry[] = []
  for (const item of shared.items) {
    const receivedHash = contentHash(item)
    const key = item.hash
    if (seen.has(key)) continue
    seen.add(key)
    const match = matchItem(records.items, item, receivedHash)
    entries.push({ item, receivedHash, ...(match ? { match } : {}) })
  }
  const kept = new Set(entries.map((entry) => entry.match?.id).filter(Boolean))
  const leftOut = replaces ? listItems(replaces, records.items).filter((item) => !kept.has(item.id)).length : 0
  return {
    shared,
    ...(replaces ? { replaces } : {}),
    entries,
    added: entries.filter((entry) => !entry.match).length,
    matched: entries.filter((entry) => entry.match).length,
    leftOut,
    older: !!(replaces?.sharedUpdatedAt && shared.updatedAt && shared.updatedAt < replaces.sharedUpdatedAt),
    skipped,
  }
}

/** A short summary of an import plan for a preview. */
export function describeImport(plan: ListImportPlan): string {
  const parts = [`${plan.entries.length} ${plan.entries.length === 1 ? 'item' : 'items'}`]
  if (plan.matched) parts.push(`${plan.matched} already in your library`)
  if (plan.replaces) parts.push(`replaces your copy of “${plan.replaces.name}”`)
  if (plan.leftOut) parts.push(`${plan.leftOut} no longer in the list stay in your library`)
  if (plan.older) parts.push('this copy is older than the one you have')
  if (plan.skipped) parts.push(`${plan.skipped} could not be read`)
  return parts.join(' · ')
}

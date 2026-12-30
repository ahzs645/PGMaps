/** Search, filter and sort over library items. Pure: the web panel and Field's screens share it. */
import { distanceMetres } from './geometry'
import { LIBRARY_KIND_LABELS, type LibraryItem, type LibraryKind, type LibraryList } from './model'

export const LIBRARY_SORTS = ['updated', 'name', 'distance', 'kind', 'created'] as const
export type LibrarySort = (typeof LIBRARY_SORTS)[number]

export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  updated: 'Changed',
  name: 'Name',
  distance: 'Nearest',
  kind: 'Kind',
  created: 'Added',
}

export interface LibraryQuery {
  /** Words that must all appear in the title, notes, tags, kind, source or journal. */
  text?: string
  kinds?: readonly LibraryKind[]
  /** Every tag must be on the item. */
  tags?: readonly string[]
  /** `null` is the top level; `undefined` is every folder. */
  folderId?: string | null
  /** Only items in this list, in its order unless another sort is asked for. */
  list?: Pick<LibraryList, 'itemIds'>
  sort?: LibrarySort | 'list'
  /** `[lng, lat]` for the `distance` sort; without it that sort falls back to `updated`. */
  near?: [number, number]
  /** Include tombstones (sync and debugging only). */
  includeDeleted?: boolean
}

/** Lower-case words without accents, for matching typed text against an item. */
export function searchWords(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}#-]+/u)
    .filter(Boolean)
}

function haystack(item: LibraryItem): string {
  return searchWords(
    [
      item.title,
      item.notes,
      item.tags.join(' '),
      LIBRARY_KIND_LABELS[item.kind],
      item.source?.name ?? '',
      ...(item.visits ?? []).map((visit) => visit.note),
    ].join(' '),
  ).join(' ')
}

const collator = { compare: (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) }

/** The items a query asks for, in its order. */
export function queryItems(items: readonly LibraryItem[], query: LibraryQuery = {}): LibraryItem[] {
  const words = query.text ? searchWords(query.text) : []
  const kinds = query.kinds?.length ? new Set(query.kinds) : null
  const tags = query.tags?.map((tag) => tag.toLowerCase()) ?? []
  const order = query.list ? new Map(query.list.itemIds.map((id, index) => [id, index])) : null
  const matches = items.filter((item) => {
    if (item.deleted && !query.includeDeleted) return false
    if (order && !order.has(item.id)) return false
    if (kinds && !kinds.has(item.kind)) return false
    if (query.folderId !== undefined && !order && item.folderId !== query.folderId) return false
    if (tags.some((tag) => !item.tags.includes(tag))) return false
    if (words.length) {
      const text = haystack(item)
      if (words.some((word) => !text.includes(word))) return false
    }
    return true
  })
  const sort = query.sort ?? (order ? 'list' : 'updated')
  return sortItems(matches, sort === 'list' && !order ? 'updated' : sort, { near: query.near, order })
}

export function sortItems(
  items: LibraryItem[],
  sort: LibrarySort | 'list',
  { near, order }: { near?: [number, number]; order?: Map<string, number> | null } = {},
): LibraryItem[] {
  const byName = (a: LibraryItem, b: LibraryItem) =>
    collator.compare(a.title || LIBRARY_KIND_LABELS[a.kind], b.title || LIBRARY_KIND_LABELS[b.kind]) ||
    a.id.localeCompare(b.id)
  const newest = (key: 'updatedAt' | 'createdAt') => (a: LibraryItem, b: LibraryItem) =>
    b[key].localeCompare(a[key]) || byName(a, b)
  const sorted = [...items]
  if (sort === 'list' && order) return sorted.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  if (sort === 'name') return sorted.sort(byName)
  if (sort === 'kind') return sorted.sort((a, b) => a.kind.localeCompare(b.kind) || byName(a, b))
  if (sort === 'created') return sorted.sort(newest('createdAt'))
  if (sort === 'distance' && near) {
    const distances = new Map(sorted.map((item) => [item.id, distanceMetres(near, item.geometry)]))
    return sorted.sort((a, b) => distances.get(a.id)! - distances.get(b.id)! || byName(a, b))
  }
  return sorted.sort(newest('updatedAt'))
}

/** Every tag in use, most used first, for a tag filter. */
export function tagCounts(items: readonly LibraryItem[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>()
  for (const item of items) if (!item.deleted) for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/** Items of each kind, for filter chips. */
export function kindCounts(items: readonly LibraryItem[]): Record<LibraryKind, number> {
  const counts: Record<LibraryKind, number> = { route: 0, track: 0, area: 0, waypoint: 0, note: 0 }
  for (const item of items) if (!item.deleted) counts[item.kind]++
  return counts
}

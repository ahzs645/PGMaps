/**
 * Library items as a private copy (docs/library-and-sharing.md, **A private copy**): what
 * `src/lib/share/privacy.ts` leaves out, applied to the items of a list before it is shared. The copy
 * carries hashes of what is in it, never the sender's hash of the original, so it says nothing about
 * what was removed.
 */
import {
  NOTHING_LEFT_OUT,
  SHARE_ALL,
  isPrivate,
  shareableLine,
  type LeftOut,
  type SharePrivacy,
} from '../share/privacy'
import { contentHash } from './hash'
import { geometryPositions } from './geometry'
import { listItems, normaliseContent, type LibraryItem, type LibraryList, type LibraryRecords } from './model'

const isCamp = (item: LibraryItem) => item.tags.some((tag) => /^camp(site|ing|ground)?s?$/.test(tag))

export function privateItems(
  items: readonly LibraryItem[],
  privacy: SharePrivacy,
): { items: LibraryItem[]; left: LeftOut } {
  if (!isPrivate(privacy)) return { items: [...items], left: NOTHING_LEFT_OUT }
  const left = { ...NOTHING_LEFT_OUT }
  const hides = (item: LibraryItem) =>
    item.kind !== 'route' &&
    item.kind !== 'track' &&
    (privacy.places === 'routes-only' || (privacy.places === 'no-camps' && isCamp(item)))
  const points = items
    .filter((item) => hides(item) && item.geometry?.type === 'Point')
    .flatMap((item) => geometryPositions(item.geometry))
  const out: LibraryItem[] = []
  for (const item of items) {
    if (hides(item)) {
      if (item.kind === 'area') left.areas++
      else left.places++
      continue
    }
    let geometry = item.geometry
    let trail = item.trail
    if (trail && privacy.places !== 'all') trail = { ...trail, stops: [] }
    if (geometry?.type === 'LineString') {
      const { line, trimmed } = shareableLine(geometry.coordinates, points, privacy.trimEnds && item.kind === 'track')
      if (!line) {
        left.short++
        continue
      }
      if (trimmed) {
        left.trimmed++
        trail = trail?.oneWay ? { oneWay: trail.oneWay } : undefined
      }
      geometry = { type: 'LineString', coordinates: line }
    }
    if (privacy.hideNotes && item.notes) left.notes++
    const content = normaliseContent({ ...item, trail, geometry, notes: privacy.hideNotes ? '' : item.notes })
    if (!content) {
      left.short++
      continue
    }
    const copy = { ...item, ...content, contentHash: contentHash(content) }
    delete copy.originHash
    delete copy.visits
    delete copy.stages
    delete copy.topo
    delete copy.relief
    if (!content.trail) delete copy.trail
    out.push(copy)
  }
  return { items: out, left }
}

/**
 * A list and its items ready for `shareList`, `listShareFile` and the exports. A private copy has a
 * share id of its own, so opening one never replaces a full copy (the sender's own list included).
 */
export function listToShare(
  list: LibraryList,
  records: Pick<LibraryRecords, 'items'>,
  shareId: string,
  privacy: SharePrivacy = SHARE_ALL,
): { list: LibraryList; items: LibraryItem[]; shareId: string; left: LeftOut } {
  const { items, left } = privateItems(listItems(list, records.items), privacy)
  if (!isPrivate(privacy)) return { list, items, shareId, left }
  const description = privacy.hideNotes ? '' : list.description
  if (description !== list.description) left.notes++
  return {
    list: { ...list, description, itemIds: items.map((item) => item.id) },
    items,
    shareId: (shareId + '-private').slice(-64),
    left,
  }
}

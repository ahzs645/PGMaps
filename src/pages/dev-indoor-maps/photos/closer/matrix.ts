/** Which photos of a walk share points with which: the photos of the table's rows, and the pairs worth comparing. No DOM. */
import { photosAround } from '../around'
import { byTime, type LibraryPhoto } from '../library'
import { metresBetween, walksOf, whereOf } from '../walks'
import { pairOf, type PairPoints } from './pairs'

/** More than these have cells too small to point at. */
export const MOST = 40
/** Metres apart at which two photos hardly show the same things. */
const REACH = 60

/** The walk that a photo is of, the part of it round the photo where it is long; else the photos taken around it. */
export function rowsOf(photo: LibraryPhoto, photos: readonly LibraryPhoto[], most = MOST): LibraryPhoto[] {
  const flat = photos.filter(({ pano }) => !pano)
  const walk = walksOf(flat).find((one) => one.photos.some(({ id }) => id === photo.id))
  if (!walk) return byTime([photo, ...photosAround(photo, flat, most - 1).map((one) => one.photo)])
  const at = walk.photos.findIndex(({ id }) => id === photo.id)
  const from = Math.max(0, Math.min(at - (most >> 1), walk.photos.length - most))
  return walk.photos.slice(from, from + most)
}

export function tooFar(a: LibraryPhoto, b: LibraryPhoto) {
  const [one, other] = [whereOf(a), whereOf(b)]
  return !!one && !!other && metresBetween(one, other) > REACH + (a.phone?.error ?? 0) + (b.phone?.error ?? 0)
}

/** The pairs to compare, the neighbours first: they say whether the walk holds together. */
export function pairsOf(rows: readonly LibraryPhoto[], pairs: ReadonlyMap<string, PairPoints>): [string, string][] {
  const list: [string, string][] = []
  for (let step = 1; step < rows.length; step++)
    for (let i = 0; i + step < rows.length; i++) {
      const [a, b] = [rows[i], rows[i + step]]
      if (!tooFar(a, b) && !pairOf(pairs, a.id, b.id)) list.push([a.id, b.id])
    }
  return list
}

/** Neighbours that share nothing: the walk cannot be put together from its own photos there. By the first one's row. */
export function breaksIn(rows: readonly LibraryPhoto[], pairs: ReadonlyMap<string, PairPoints>): number[] {
  return rows.flatMap((row, i) => {
    const next = rows[i + 1]
    return next && pairOf(pairs, row.id, next.id)?.matches.length === 0 ? [i] : []
  })
}

/** Points shared from which each darker colour is. */
export const SHADES = [1, 40, 80, 160, 320] as const
export const shadeOf = (shared: number) => SHADES.filter((from) => shared >= from).length

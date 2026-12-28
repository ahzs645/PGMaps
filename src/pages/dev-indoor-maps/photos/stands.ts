/**
 * Many photos are taken from one spot, and a phone often records the same place for all of a room's: zooming in never
 * parts them. Here the photos that would touch on the map are put together as one stand, with the ways they look. No DOM.
 */
import { placeOf, type LibraryPhoto } from './library'
import { offset, type Place } from './walks'

export interface Stand extends Place {
  /** Its first photo's id. */
  id: string
  /** In the order they were given. */
  photos: LibraryPhoto[]
  /** What the colour tells of them: only photos of one colour stand together. */
  value: string
}

/** Metres a screen pixel covers. */
export const metresPerPixel = (zoom: number, lat: number) => (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom

/** The photos put together wherever they are less than `metres` apart, each stand at its first photo's place. */
export function standsOf(
  photos: readonly LibraryPhoto[],
  metres: number,
  value: (photo: LibraryPhoto) => string,
): Stand[] {
  const stands: Stand[] = []
  const cells = new Map<string, Stand[]>()
  let from: Place | undefined
  for (const photo of photos) {
    const at = placeOf(photo)
    if (!at) continue
    from ??= at
    const [east, north] = offset(from, at)
    const [column, row] = [Math.floor(east / metres), Math.floor(north / metres)]
    const kind = value(photo) + (photo.pano ? ' pano' : '')
    let near: Stand | undefined
    let nearest = metres
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const stand of cells.get(`${kind} ${column + i} ${row + j}`) ?? []) {
          const away = Math.hypot(...offset(stand, at))
          if (away < nearest) [near, nearest] = [stand, away]
        }
    if (near) {
      near.photos.push(photo)
      continue
    }
    const stand = { id: photo.id, lng: at.lng, lat: at.lat, photos: [photo], value: value(photo) }
    stands.push(stand)
    const key = `${kind} ${column} ${row}`
    const cell = cells.get(key)
    if (cell) cell.push(stand)
    else cells.set(key, [stand])
  }
  return stands
}

/** Directions drawn apart. Phones are often ten degrees out, so finer would tell nothing more. */
const WAYS = 12
/** The ways a stand's photos look, degrees, those nearly alike once. A panorama looks all ways, so it has none. */
export function waysOf({ photos }: Pick<Stand, 'photos'>): number[] {
  const ways = new Map<number, number>()
  for (const { camera, pano } of photos) {
    if (!camera || pano) continue
    const way = Math.round((camera.bearing / 360) * WAYS) % WAYS
    if (!ways.has(way)) ways.set(way, camera.bearing)
  }
  return [...ways.values()]
}

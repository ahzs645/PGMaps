/** The photos taken around one, to go to while it is matched or to take a point of view from. No DOM. */
import { isMatched, placeOf, type LibraryPhoto } from './library'
import { metresBetween } from './walks'

/** How far a photo still counts as taken around another, metres: indoors a room or two, outdoors across a court. */
const INDOORS = 15
const OUTDOORS = 30
/** Metres that looking the other way counts for, so a photo of the same thing comes before one of the wall behind. */
const TURNED = 10
const MOST = 24

export interface Around {
  photo: LibraryPhoto
  metres: number
  /** Which way it looks beside the first one, degrees: 0 the same way, 90 to its right. None where either has no way. */
  turn?: number
  /** Its camera was found better than by the phone, so it can be stood in. */
  matched: boolean
}

/** Those of the same floor or also outdoors, the nearest that look the same way first. */
export function photosAround(photo: LibraryPhoto, photos: readonly LibraryPhoto[], most = MOST): Around[] {
  const at = placeOf(photo)
  if (!at) return []
  const far = photo.level === 'outdoors' ? OUTDOORS : INDOORS
  return photos
    .flatMap((other) => {
      const there = placeOf(other)
      if (!there || other.id === photo.id) return []
      // A floor that is not known, of either, leaves nothing out.
      if (photo.level && other.level && photo.level !== other.level) return []
      const metres = metresBetween(at, there)
      if (metres > far) return []
      const turn =
        photo.camera && other.camera && !photo.pano && !other.pano
          ? ((other.camera.bearing - photo.camera.bearing + 540) % 360) - 180
          : undefined
      return [{ photo: other, metres, ...(turn !== undefined && { turn }), matched: isMatched(other) }]
    })
    .sort((a, b) => costOf(a) - costOf(b))
    .slice(0, most)
}
const costOf = ({ metres, turn = 0, matched }: Around) =>
  metres + (Math.abs(turn) / 180) * TURNED + (matched ? 0 : TURNED / 2)

/** Which way it looks beside the first one, in words. */
export function turnWords(turn: number | undefined): string | undefined {
  if (turn === undefined) return
  const size = Math.abs(turn)
  if (size < 25) return 'looks the same way'
  if (size > 155) return 'looks the other way'
  return `looks ${size > 65 ? '' : 'a little '}to the ${turn > 0 ? 'right' : 'left'}`
}

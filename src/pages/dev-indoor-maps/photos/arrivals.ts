/**
 * New photos that were looked up among the ones with a place as soon as they came: what is written on each for the
 * person or the AI agent who looks it over (`fixes.ts`). None is taken as right by itself. No DOM.
 */
import type { Alike } from './alike'
import { saidIn, type FixComment, type PhotoFix } from './fixes'
import { floorOf, levelName, placeOf, type LibraryPhoto } from './library'

const nameOf = ({ title, name }: Pick<LibraryPhoto, 'title' | 'name'>) => `“${title ?? name}”`

/** Points shared with a photo at which it shows the same place, though too few or too rough to stand on. */
const SURE = 25
/** About where a photo with no place is, from the one most like it. */
export function areaOf(
  photo: Pick<LibraryPhoto, 'camera' | 'spot'>,
  [best]: readonly Pick<Alike, 'photo' | 'shared'>[],
) {
  if (photo.camera || photo.spot || !best || best.shared < SURE) return
  const at = placeOf(best.photo)
  return at && { spot: { lng: at.lng, lat: at.lat } }
}

/** What the page itself says of a photo. */
const told = (fix: PhotoFix, text: string, now: string, moved?: FixComment['moved']): PhotoFix =>
  saidIn(fix, { id: crypto.randomUUID(), by: 'page', text, ...(moved && { moved }) }, now)!

type Placed = Pick<LibraryPhoto, 'level'>
/** The floor of a photo that was placed from another: that one's, as the camera stands among the same things. */
export const levelFrom = (photo: Placed, from: Placed) => floorOf(from.level) ?? photo.level ?? from.level
const floorNote = (photo: Placed, from: Placed) =>
  floorOf(photo.level) && levelFrom(photo, from) !== photo.level
    ? ` It was noted on ${levelName(photo.level!)}, but what it shows is on ${levelName(from.level!)}.`
    : ''

/** Of a photo that was here already and was placed by the search over a list. What was asked about it is kept. */
export const foundFix = (
  photo: Pick<LibraryPhoto, 'fix' | 'level'>,
  from: LibraryPhoto,
  now: string,
  moved?: FixComment['moved'],
): PhotoFix =>
  told(
    { about: 'camera', asked: now, ...photo.fix, state: 'look' },
    `Placed by itself from ${nameOf(from)}.${floorNote(photo, from)} See whether it sits right on the model.`,
    now,
    moved,
  )

export function arrivalFix(
  photo: Pick<LibraryPhoto, 'camera' | 'spot' | 'level'>,
  /** The photo that its camera was worked out from, and the one most like it. */
  { from, alike, moved }: { from?: LibraryPhoto; alike?: LibraryPhoto; moved?: FixComment['moved'] },
  now: string,
): PhotoFix {
  if (from)
    return told(
      { state: 'look', about: 'camera', asked: now },
      `A new photo, placed by itself from ${nameOf(from)}.${floorNote(photo, from)} See whether it sits right on the model.`,
      now,
      moved,
    )
  const stands =
    photo.camera || photo.spot ? 'It stands about where it was taken, which can be metres out' : 'It has no place yet'
  return told(
    { state: 'open', about: 'camera', asked: now },
    `A new photo whose camera was not found by itself. ${stands}${alike ? `, and looks like ${nameOf(alike)}` : ''}.`,
    now,
  )
}

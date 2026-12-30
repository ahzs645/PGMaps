/**
 * New photos that were looked up among the ones with a place as soon as they came: what is written on each for the
 * person or the AI agent who looks it over (`fixes.ts`). None is taken as right by itself. No DOM.
 */
import type { Alike } from './alike'
import type { PhotoFix } from './fixes'
import { placeOf, type LibraryPhoto } from './library'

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

/** Of a photo that was here already and was placed by the search over a list. What was asked about it is kept. */
export const foundFix = (fix: PhotoFix | undefined, from: LibraryPhoto, now: string): PhotoFix => ({
  about: 'camera',
  asked: now,
  ...fix,
  state: 'look',
  answer: `Placed by itself from ${nameOf(from)}. See whether it sits right on the model.`,
})

export function arrivalFix(
  photo: Pick<LibraryPhoto, 'camera' | 'spot'>,
  /** The photo that its camera was worked out from, and the one most like it. */
  { from, alike }: { from?: LibraryPhoto; alike?: LibraryPhoto },
  now: string,
): PhotoFix {
  if (from)
    return {
      state: 'look',
      about: 'camera',
      asked: now,
      answer: `A new photo, placed by itself from ${nameOf(from)}. See whether it sits right on the model.`,
    }
  const stands =
    photo.camera || photo.spot ? 'It stands about where it was taken, which can be metres out' : 'It has no place yet'
  return {
    state: 'open',
    about: 'camera',
    asked: now,
    text: `A new photo whose camera was not found by itself. ${stands}${alike ? `, and looks like ${nameOf(alike)}` : ''}.`,
  }
}

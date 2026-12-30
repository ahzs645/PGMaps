/** What a correction of a campus photo asks for, and an answer to it, for `corrections.mjs`. No DOM. */
import { photosAround, turnWords } from '../../src/pages/dev-indoor-maps/photos/around'
import { fixAbouts, fixStates, type PhotoFix } from '../../src/pages/dev-indoor-maps/photos/fixes'
import { sameCamera, type LibraryPhoto, type PhotoCamera } from '../../src/pages/dev-indoor-maps/photos/library'

export { fixAbouts, fixLine, fixStates, photosToFix } from '../../src/pages/dev-indoor-maps/photos/fixes'

type Answer = { text?: string; state?: string; camera?: Record<string, unknown> }
const CAMERA = ['lng', 'lat', 'altitudeMeters', 'bearing', 'pitch', 'roll', 'hfov']

/** What was asked of a photo, with all that helps to do it. */
export function asked(photo: LibraryPhoto & { fix: PhotoFix }, photos: readonly LibraryPhoto[]) {
  const { fix, ...record } = photo
  return {
    id: photo.id,
    state: fixStates[fix.state],
    whatIsOff: fixAbouts[fix.about],
    comment: fix.text,
    answer: fix.answer,
    asked: fix.asked,
    notes: (fix.notes ?? []).map(({ points, spots, camera, ...note }, i) => ({
      number: i + 1,
      ...note,
      sharesOfThePicture: points,
      placesOnTheModel: spots,
      // A place on the model was found with the camera of that time.
      ...(spots && camera && { cameraMovedSince: !sameCamera(camera, photo.camera) }),
    })),
    record,
    around: photosAround(photo, photos).map(({ photo: { id, title, name, check }, metres, turn, matched }) => ({
      id,
      name: title ?? name,
      metres: Number(metres.toFixed(1)),
      looks: turnWords(turn),
      check,
      matched,
    })),
  }
}

/** The record with an answer. Only a person says that it is right, so it is never `done` or `checked` here. */
export function answered(photo: LibraryPhoto, { text, state = 'look', camera }: Answer, now: string): LibraryPhoto {
  if (!photo.fix) throw Error('Nobody asked for a correction of this photo.')
  if (!text?.trim()) throw Error('Say what was done with --text.')
  if (state !== 'look' && state !== 'open') throw Error('--state is look (changed, please look) or open (not done).')
  const next: LibraryPhoto = { ...photo, fix: { ...photo.fix, state, answer: text.trim() }, changed: now }
  if (!camera) return next
  if (photo.check === 'checked') throw Error('A person checked where this photo was taken. Ask them before moving it.')
  if (!CAMERA.every((key) => Number.isFinite(camera[key])))
    throw Error(`A camera has ${CAMERA.join(', ')}, all numbers.`)
  const kept = [...CAMERA, 'shiftX', 'shiftY'].flatMap((key) =>
    Number.isFinite(camera[key]) ? [[key, camera[key]]] : [],
  )
  delete next.points
  return {
    ...next,
    camera: Object.fromEntries(kept) as unknown as PhotoCamera,
    how: 'Corrected from a person’s notes',
    check: 'rough',
  }
}

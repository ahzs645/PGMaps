/** What a correction of a campus photo asks for, and an answer to it, for `corrections.mjs`. No DOM. */
import { photosAround, turnWords } from '../../src/pages/dev-indoor-maps/photos/around'
import {
  fixAbouts,
  fixStates,
  saidIn,
  speakers,
  talkOf,
  waitsFor,
  type FixComment,
  type PhotoFix,
} from '../../src/pages/dev-indoor-maps/photos/fixes'
import { levels, sameCamera, type LibraryPhoto, type PhotoCamera } from '../../src/pages/dev-indoor-maps/photos/library'

export { moveWords } from '../../src/pages/dev-indoor-maps/photos/agentWork'
export { fixAbouts, fixLine, fixStates, photosToFix, waitsFor } from '../../src/pages/dev-indoor-maps/photos/fixes'

type Answer = { text?: string; state?: string; camera?: Record<string, unknown>; note?: string; name?: string }
const CAMERA = ['lng', 'lat', 'altitudeMeters', 'bearing', 'pitch', 'roll', 'hfov']

const spoken = ({ by, name, text, at }: FixComment) => ({ by: name ?? speakers[by], ...(name && { who: speakers[by] }), at, text }) // prettier-ignore
const numberOf = (fix: PhotoFix, note: string) => 1 + (fix.notes ?? []).findIndex(({ id }) => id === note)

/** What was asked of a photo, with all that helps to do it. */
export function asked(photo: LibraryPhoto & { fix: PhotoFix }, photos: readonly LibraryPhoto[]) {
  const { fix, ...record } = photo
  return {
    id: photo.id,
    state: fixStates[fix.state],
    whatIsOff: fixAbouts[fix.about],
    waitsFor: waitsFor(fix),
    asked: fix.asked,
    // The whole talk in order. What is about a note on the picture is with that note too.
    comments: talkOf(fix).map((one) => ({ ...spoken(one), ...(one.note && { aboutNote: numberOf(fix, one.note) }) })),
    notes: (fix.notes ?? []).map(({ points, spots, camera, ...note }, i) => ({
      number: i + 1,
      ...note,
      replies: talkOf(fix, note.id).map(spoken),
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

/** The record with an answer in its talk, or in that of one note. Only a person says that it is right, so it is never `done` or `checked` here. */
export function answered(
  photo: LibraryPhoto,
  { text, state = 'look', camera, note, name }: Answer,
  now: string,
): LibraryPhoto {
  if (!photo.fix) throw Error('Nobody asked for a correction of this photo.')
  if (!text?.trim()) throw Error('Say what was done with --text.')
  if (state !== 'look' && state !== 'open') throw Error('--state is look (changed, please look) or open (not done).')
  // By its number, as it is on the picture, or by its id.
  const about = note && photo.fix.notes?.find(({ id }, i) => String(i + 1) === note || id === note)?.id
  if (note && !about) throw Error(`There is no note ${note} on this photo.`)
  const said = { id: crypto.randomUUID(), by: 'agent' as const, text, ...(name && { name }), ...(about && { note: about }) } // prettier-ignore
  const withSaid = (more?: Pick<FixComment, 'moved'>): LibraryPhoto => ({
    ...photo,
    fix: { ...saidIn(photo.fix, { ...said, ...more }, now)!, state },
    changed: now,
  })
  if (!camera) return withSaid()
  return { ...withCamera(photo, camera, withSaid), how: 'Corrected from a person’s notes' }
}

/** The record with another camera, and another floor where that says one. How it was is kept with the words, for the page to show it before and after. */
function withCamera(
  photo: LibraryPhoto,
  camera: Record<string, unknown>,
  withSaid: (more: Pick<FixComment, 'moved'>) => LibraryPhoto,
): LibraryPhoto {
  if (photo.check === 'checked') throw Error('A person checked where this photo was taken. Ask them before moving it.')
  if (!CAMERA.every((key) => Number.isFinite(camera[key])))
    throw Error(`A camera has ${CAMERA.join(', ')}, all numbers.`)
  const kept = [...CAMERA, 'shiftX', 'shiftY'].flatMap((key) =>
    Number.isFinite(camera[key]) ? [[key, camera[key]]] : [],
  )
  const to = Object.fromEntries(kept) as unknown as PhotoCamera
  const next = withSaid({ moved: { ...(photo.camera && { from: photo.camera }), to } })
  delete next.points
  // Somebody could not tell where it was taken once, and now it is known.
  delete next.cannotPlace
  const level = camera.level === undefined ? photo.level : levels.find((one) => one === camera.level)
  if (camera.level !== undefined && !level) throw Error(`A level is one of ${levels.join(', ')}.`)
  return { ...next, camera: to, check: 'rough', ...(level && { level }) }
}

type Move = { camera?: Record<string, unknown>; level?: string; text?: string; how?: string; name?: string }
/**
 * The record of a photo that an agent found a better camera for without being asked. It opens a talk for a person to look
 * at. One that waits for a correction is left alone: that has an answer of its own.
 */
export function placedByAgent(
  photo: LibraryPhoto,
  { camera, level, text, how, name }: Move,
  now: string,
): LibraryPhoto {
  if (!text?.trim()) throw Error('Say how it was found, as text.')
  if (!camera) throw Error('It has no camera.')
  if (photo.fix?.state === 'open') throw Error('A person asked for a correction of this photo. Use answer.')
  const said = { id: crypto.randomUUID(), by: 'agent' as const, text, ...(name && { name }) }
  const next = withCamera(photo, { ...camera, ...(level && { level }) }, (more) => ({
    ...photo,
    fix: { ...saidIn(photo.fix, { ...said, ...more }, now)!, about: 'camera', state: 'look' },
    changed: now,
  }))
  return { ...next, how: how?.trim() || 'Placed by an AI agent' }
}

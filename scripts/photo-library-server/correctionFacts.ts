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
  delete next.spot
  return { ...next, camera: to, check: 'rough', ...levelOf(camera.level, photo) }
}
function levelOf(said: unknown, photo: LibraryPhoto): Pick<LibraryPhoto, 'level'> {
  const level = said === undefined ? photo.level : levels.find((one) => one === said)
  if (said !== undefined && !level) throw Error(`A level is one of ${levels.join(', ')}.`)
  return level ? { level } : {}
}

type Move = {
  camera?: Record<string, unknown>
  /** Only about where it was taken is known. */
  spot?: { lng?: unknown; lat?: unknown }
  /** It does not show where on campus it was taken. `text` says why. */
  cannotPlace?: boolean
  level?: string
  text?: string
  how?: string
  name?: string
}
/** Nothing was asked but what the page itself asks of each new photo that it could not place. */
const askedByPage = ({ fix }: LibraryPhoto) =>
  !fix?.notes?.length && !!fix && talkOf(fix).every(({ by }) => by === 'page')
/**
 * The record of a photo that an agent found a better camera for without being asked, or an area for one that had no
 * place. It opens a talk for a person to look at. One that waits for a correction a person asked for is left alone: that
 * has an answer of its own. One that cannot be placed keeps why in `how`, as the page's own button leaves it.
 */
export function placedByAgent(
  photo: LibraryPhoto,
  { camera, spot, cannotPlace, level, text, how, name }: Move,
  now: string,
): LibraryPhoto {
  if (!text?.trim()) throw Error('Say how it was found, as text.')
  if ([camera, spot, cannotPlace].filter(Boolean).length !== 1) throw Error('Give a camera, a spot or cannotPlace.')
  if (photo.fix?.state === 'open' && !askedByPage(photo))
    throw Error('A person asked for a correction of this photo. Use answer.')
  if (!camera && (photo.camera || photo.spot)) throw Error('It has a place already.')
  if (cannotPlace) {
    const settled = photo.fix?.state === 'open' && { fix: { ...photo.fix, state: 'done' as const } }
    return { ...photo, ...settled, cannotPlace: true, how: text.trim(), changed: now }
  }
  const said = { id: crypto.randomUUID(), by: 'agent' as const, text, ...(name && { name }) }
  const withSaid = (more?: Pick<FixComment, 'moved'>): LibraryPhoto => ({
    ...photo,
    fix: { ...saidIn(photo.fix, { ...said, ...more }, now)!, about: 'camera', state: 'look' },
    changed: now,
  })
  if (camera)
    return {
      ...withCamera(photo, { ...camera, ...(level && { level }) }, withSaid),
      how: how?.trim() || 'Placed by an AI agent',
    }
  const [lng, lat] = [Number(spot!.lng), Number(spot!.lat)]
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw Error('A spot has lng and lat, both numbers.')
  const { cannotPlace: _, ...next } = withSaid()
  return { ...next, spot: { lng, lat }, ...levelOf(level, photo), how: how?.trim() || 'About here, by an AI agent' }
}

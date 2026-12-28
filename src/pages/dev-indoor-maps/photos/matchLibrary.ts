/** Photos going from the library to the match page and back with the camera found there. */
import { readCampusPhoto, smallPicture } from '../campusPhotoFile'
import { isAccepted, type Shot, type ShotSource } from '../campusShot'
import { venueOf, type Venue } from '../mapFloors'
import { COPY_SIDE, hashOf } from './importFiles'
import { BY_PHONE, cameraOf, floorOf, recordFor, sameCamera, sideOf, stateOf, type LibraryPhoto } from './library'
import { hasPicture, keepPhotoFile, keepRecords, loadRecords, photoFile } from './libraryStore'
import { server } from './photoServer'

export interface LibraryShots {
  ids: string[]
  venue: Venue
  shots: Shot[]
}

const found: Record<ShotSource, string> = {
  overlap: 'Worked out from photos alike',
  edges: 'Matched to the model’s edges',
  saved: 'From a camera file',
  GPS: BY_PHONE,
  adjusted: 'Placed by hand',
  points: 'Matched to points on the model',
  outline: 'Matched to the building’s outline',
}

/** The photo's points on the file that is kept, which can be a smaller copy of the one they were paired on. */
async function sizedTo(photo: LibraryPhoto, file: File): Promise<LibraryPhoto> {
  const { copy, points, width } = photo
  if (!(copy || server) || !points || !width) return photo
  const bitmap = await createImageBitmap(file)
  const scale = bitmap.width / width
  bitmap.close()
  const pairs = points.pairs.map((pair) => ({
    ...pair,
    pixel: [pair.pixel[0] * scale, pair.pixel[1] * scale] as [number, number],
  }))
  return { ...photo, points: { ...points, pairs } }
}

/** The outline search looks at the outside of the buildings, so a photo from indoors keeps the phone's camera. */
const startOf = (photo: LibraryPhoto) =>
  stateOf(photo) === 'phone' && sideOf(photo) !== 'indoors' ? { error: photo.phone?.error } : undefined

/** The library's photos ready to match, each from the camera it has. Null when none of their files is here. */
export async function libraryShots(asked: readonly string[]): Promise<LibraryShots | null> {
  const photos = await loadRecords()
  const opened = await Promise.all(
    asked.map(async (id) => {
      const photo = photos.find((one) => one.id === id)
      const file = photo && (await photoFile(id))
      return photo && file ? { photo: await sizedTo(photo, file), byPhone: startOf(photo), file } : undefined
    }),
  )
  const ready = opened.flatMap((one) => one ?? [])
  if (!ready.length) return null
  const floor = floorOf(ready[0].photo.level)
  return {
    ids: ready.map(({ photo }) => photo.id),
    venue: floor ? venueOf(floor) : 'main',
    shots: ready.map(({ photo: { camera, points, level }, byPhone, file }) => ({
      file,
      floor: floorOf(level),
      ...(camera && { saved: { ...camera, method: '', trusted: null, heldOut: [], photoName: file.name } }),
      // The phone's own place is where to look from, not an answer.
      ...(byPhone && { byPhone }),
      ...(points && { points }),
    })),
  }
}

/** How a camera of the match page was found, and how far it can be relied on, for the photo's record. */
export function trustOf(
  known: Pick<LibraryPhoto, 'camera' | 'how' | 'check'> | undefined,
  shot: Pick<Shot, 'pose' | 'source' | 'accepted'>,
): Pick<LibraryPhoto, 'how' | 'check'> {
  const { pose, source } = shot
  // One that was opened and left as it was keeps how it was found. Another camera from a file has that still to earn.
  const kept = source === 'saved' && pose && sameCamera(known?.camera, cameraOf(pose)) ? known : undefined
  return {
    how: kept?.how ?? (source && found[source]),
    check: isAccepted(shot) ? 'checked' : (kept?.check ?? 'rough'),
  }
}

/** Puts each photo's camera in the library, with the photo itself when it is new there. */
export async function sendToLibrary(venue: Venue, shots: readonly Shot[], ids?: readonly string[]) {
  const photos = await loadRecords()
  const changed = new Date().toISOString()
  let added = 0
  const sent: string[] = []
  for (const [i, shot] of shots.entries()) {
    const { file, floor, photo, pose, points } = shot
    const known = ids ? photos.find(({ id }) => id === ids[i]) : recordFor(photos, { name: file.name })
    const facts: Partial<LibraryPhoto> = {
      changed,
      ...(floor && { level: floor }),
      ...(photo && { width: photo.width, height: photo.height }),
      ...(pose && {
        camera: cameraOf(pose),
        ...trustOf(known, shot),
        ...(points?.pairs.length && { points }),
      }),
      ...(venue !== 'main' && !known?.level && { building: known?.building ?? venue }),
    }
    const id = known?.id ?? crypto.randomUUID()
    if (known) photos[photos.indexOf(known)] = { ...known, ...facts }
    else {
      photos.push({ ...facts, id, name: file.name })
      added++
    }
    if (photo && !(await hasPicture(id))) {
      // The server takes no original: only a picture that any browser shows, with nothing else in it.
      const copy = server && (await readCampusPhoto(file, await file.arrayBuffer(), undefined, COPY_SIDE, true)).copy
      if (copy) {
        const at = photos.findIndex((one) => one.id === id)
        photos[at] = { ...photos[at], copy: await hashOf(await copy.arrayBuffer()) }
      }
      const kept = copy && new File([copy], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
      await keepPhotoFile(id, await smallPicture(photo.pixels), kept ?? file)
    }
    sent.push(id)
  }
  await keepRecords(photos)
  return { photos: sent, added }
}

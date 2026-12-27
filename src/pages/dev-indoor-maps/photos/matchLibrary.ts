/** Photos going from the library to the match page and back with the camera found there. */
import { smallPicture } from '../campusPhotoFile'
import { isAccepted, type Shot, type ShotSource } from '../campusShot'
import { venueOf, type Venue } from '../mapFloors'
import { cameraOf, floorOf, recordFor, type LibraryPhoto } from './library'
import { hasPicture, keepPhotoFile, keepRecords, loadRecords, photoFile } from './libraryStore'

export interface LibraryShots {
  ids: string[]
  venue: Venue
  shots: Shot[]
}

const found: Record<ShotSource, string> = {
  overlap: 'Worked out from a photo alike',
  edges: 'Matched to the model’s edges',
  saved: 'From a camera file',
  GPS: 'Recorded by the phone',
  adjusted: 'Placed by hand',
  points: 'Matched to points on the model',
  outline: 'Matched to the building’s outline',
}

/** The photo's points on the file that is kept, which can be a smaller copy of the one they were paired on. */
async function sizedTo(photo: LibraryPhoto, file: File): Promise<LibraryPhoto> {
  const { copy, points, width } = photo
  if (!copy || !points || !width) return photo
  const bitmap = await createImageBitmap(file)
  const scale = bitmap.width / width
  bitmap.close()
  const pairs = points.pairs.map((pair) => ({
    ...pair,
    pixel: [pair.pixel[0] * scale, pair.pixel[1] * scale] as [number, number],
  }))
  return { ...photo, points: { ...points, pairs } }
}

/** The library's photos ready to match, each from the camera it has. Null when none of their files is here. */
export async function libraryShots(asked: readonly string[]): Promise<LibraryShots | null> {
  const photos = await loadRecords()
  const opened = await Promise.all(
    asked.map(async (id) => {
      const photo = photos.find((one) => one.id === id)
      const file = photo && (await photoFile(id))
      return photo && file ? { photo: await sizedTo(photo, file), file } : undefined
    }),
  )
  const ready = opened.flatMap((one) => one ?? [])
  if (!ready.length) return null
  const floor = floorOf(ready[0].photo.level)
  return {
    ids: ready.map(({ photo }) => photo.id),
    venue: floor ? venueOf(floor) : 'main',
    shots: ready.map(({ photo: { camera, points }, file }) => ({
      file,
      ...(camera && { saved: { ...camera, method: '', trusted: null, heldOut: [], photoName: file.name } }),
      ...(points && { points }),
    })),
  }
}

/** Puts each photo's camera in the library, with the photo itself when it is new there. */
export async function sendToLibrary(venue: Venue, shots: readonly Shot[], ids?: readonly string[]) {
  const photos = await loadRecords()
  const changed = new Date().toISOString()
  let added = 0
  const sent: string[] = []
  for (const [i, shot] of shots.entries()) {
    const { file, photo, pose, source, points } = shot
    const known = ids ? photos.find(({ id }) => id === ids[i]) : recordFor(photos, { name: file.name })
    const facts: Partial<LibraryPhoto> = {
      changed,
      ...(photo && { width: photo.width, height: photo.height }),
      ...(pose && {
        camera: cameraOf(pose),
        // One that was opened and left as it was keeps how it was found.
        how: source === 'saved' && known?.how ? known.how : source && found[source],
        check: isAccepted(shot) ? 'checked' : source === 'saved' && known?.check ? known.check : 'rough',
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
    if (photo && !(await hasPicture(id))) await keepPhotoFile(id, await smallPicture(photo.pixels), file)
    sent.push(id)
  }
  await keepRecords(photos)
  return { photos: sent, added }
}

/** What goes to a matching job and what comes back from it, as plain data (`deploy.mjs`). */

/** Two ways of matching that put the photo within this many metres of each other are taken to agree. */
const AGREE = 2
/** Half of what a camera sees on the model has to be at least this many metres away. */
const CLEAR = 1

/** Whether an answer is good enough to show somebody as the photo's place. It still waits for a look. */
export function sure({ camera, score = 0, photos, model, apart, off, ahead = Infinity }) {
  if (!camera) return false
  // It ended up behind a wall, or on its side: the points agree, but nobody took a photo there.
  if (ahead < CLEAR || Math.abs(camera.roll) > 60) return false
  // Far from where the phone put it: one of the two is wrong, and it is more often the match.
  if (off > 60) return false
  if (photos >= 30 && model >= 30 && apart <= AGREE) return true
  return score >= 60
}

/** The job's list, from the photos Immich has and what is noted of them. */
export const rowsOf = (found) =>
  found.map(({ note, asset: { exifInfo: exif } }) => ({
    id: note.id,
    file: `${note.id}.jpg`,
    ...(note.level && { inside: note.level !== 'outdoors' }),
    ...(exif?.latitude && exif.longitude && { spot: { lng: exif.longitude, lat: exif.latitude } }),
  }))

/** The notes, with the cameras that were found. A photo that was tried is not sent again. */
export const withCameras = (notes, results) =>
  notes.map((note) => {
    const found = results[note.id]
    if (!found) return note
    const { camera, level } = found
    return { ...note, tried: true, ...(sure(found) && { camera, level }) }
  })

export function summed(results) {
  const all = Object.values(results)
  const good = all.filter(sure).length
  const seconds = all.reduce((sum, { secs = 0 }) => sum + secs, 0)
  const each = all.length ? (seconds / all.length).toFixed(1) : 0
  return `${good} of ${all.length} have a place worth a look, ${all.filter(({ camera }) => camera).length - good} more an unsure one. ${each} s each.`
}

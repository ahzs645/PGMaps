/** What goes to a matching job and what comes back from it, as plain data (`deploy.mjs`). */

/** Two ways of matching that put the photo within this many metres of each other are taken to agree. */
const AGREE = 2
/** Half of what a camera sees on the model has to be at least this many metres away. */
const CLEAR = 1

/** Whether an answer is good enough to show somebody as the photo's place. It still waits for a look. */
export function sure({ camera, score = 0, photos, model, apart, off, under, ahead = Infinity }) {
  if (!camera) return false
  // It ended up behind a wall, under the ground or on its side: the points agree, but nobody took a photo there.
  if (under || ahead < CLEAR || Math.abs(camera.roll) > 60) return false
  // Far from where the phone put it: one of the two is wrong, and it is more often the match.
  if (off > 60) return false
  if (photos >= 30 && model >= 30 && apart <= AGREE) return true
  return score >= 60
}

const numbered = (level) => (level && !/doors$/.test(level) ? level : undefined)
const named = (level) => (numbered(level) ? `floor ${level}` : `“${level}”`)
/**
 * What to look at first in an answer that is taken. It is no reason to refuse one: of 31 whose two ways were more than 10 m
 * apart 26 were right, as many as of the others.
 */
export function doubtsOf({ level, floors = [], photos, model, apart }, noted) {
  const [best, next] = floors
  return [
    numbered(noted) && level !== noted && `It was noted on ${named(noted)}, and was found on ${named(level)}.`,
    next && next[1] >= 0.7 * best[1] && `Photos of ${named(next[0])} fit nearly as well as those of ${named(best[0])}.`,
    photos >= 40 && model >= 40 && apart > 10 && `The placed photos and the model put it ${Math.round(apart)} m apart.`,
  ].filter(Boolean)
}

/** The job's list, from the photos Immich has and what is noted of them. */
export const rowsOf = (found) =>
  found.map(({ note, asset: { exifInfo: exif } }) => ({
    id: note.id,
    file: `${note.id}.jpg`,
    ...(note.level && { inside: note.level !== 'outdoors' }),
    ...(numbered(note.level) && { floor: note.level }),
    ...(exif?.latitude && exif.longitude && { spot: { lng: exif.longitude, lat: exif.latitude } }),
  }))

/** The panoramas of the street that are sent with a photo: this many at most, from this far, metres. */
const [ROUND_IT, WITHIN] = [6, 45]
const metres = (a, b) =>
  Math.hypot((a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * 111_320)

/** The rows, with the nearest panoramas named to each photo that may be outdoors and has a place, and those panoramas. */
export function withPanoramas(rows, photos) {
  const all = photos.filter(({ pano, camera }) => pano && camera)
  const named = rows.map((row) => {
    if (row.inside || !row.spot) return row
    // A phone that is unsure of its place may be this much nearer to others.
    const reach = WITHIN + Math.min(row.error ?? 0, WITHIN)
    const near = all
      .map(({ id, camera }) => ({ id, far: metres(row.spot, camera) }))
      .filter(({ far }) => far <= reach)
      .sort((a, b) => a.far - b.far)
      .slice(0, ROUND_IT)
    return near.length ? { ...row, panoramas: near.map(({ id }) => id) } : row
  })
  const wanted = new Set(named.flatMap(({ panoramas = [] }) => panoramas))
  return { rows: named, panoramas: all.filter(({ id }) => wanted.has(id)).map(({ id, camera }) => ({ id, camera })) }
}

/** Which photos of the notes a run is for: those not tried yet, or with panoramas those that were tried without and not found. */
export const toTry = (notes, panoramas) =>
  notes.filter(
    ({ use, same, tried, camera, level }) =>
      use === 'place' && !same && (panoramas ? tried === true && !camera && (!level || level === 'outdoors') : !tried),
  )

/** The notes, with the cameras that were found. A photo that was tried is not sent again to a run of the same sort. */
export const withCameras = (notes, results, tried = true) =>
  notes.map((note) => {
    const found = results[note.id]
    if (!found) return note
    const { camera, level } = found
    if (!sure(found)) return { ...note, tried }
    const doubts = doubtsOf(found, note.level)
    return { ...note, tried, camera, level, ...(doubts.length && { doubts }) }
  })

export function summed(results) {
  const all = Object.values(results)
  const taken = all.filter(sure)
  const good = taken.length
  const doubted = taken.filter((one) => doubtsOf(one).length).length
  const seconds = all.reduce((sum, { secs = 0 }) => sum + secs, 0)
  const each = all.length ? (seconds / all.length).toFixed(1) : 0
  return `${good} of ${all.length} have a place worth a look, ${doubted} of them with a doubt to look at first, ${all.filter(({ camera }) => camera).length - good} more an unsure one. ${each} s each.`
}

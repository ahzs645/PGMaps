/**
 * What an AI agent, or a search by itself, did with a photo, for a person to look over: the photos it had a hand in, and
 * how each stood before. A change of the model of the campus is only told in words, in the photo's talk. No DOM.
 */
import { haversineKm } from '@/lib/geo'
import { talkOf, waitsFor, type FixComment } from './fixes'
import { sameCamera, type LibraryPhoto, type PhotoCamera } from './library'

/** What it said or did last. Nothing for a photo that only people had a hand in. */
export function lastWork({ fix }: Pick<LibraryPhoto, 'fix'>): FixComment | undefined {
  // What was done before there were comments is not told apart.
  return fix?.comments && talkOf(fix).findLast(({ by, moved, id }) => (by === 'agent' && id !== 'answer') || !!moved)
}

/** The photos it had a hand in: those that a person is to look at first, and of each kind the latest first. */
export function workedOn(photos: readonly LibraryPhoto[]): LibraryPhoto[] {
  const order = { person: 0, agent: 1, none: 2 }
  return photos
    .flatMap((photo) => {
      const work = lastWork(photo)
      return work ? [{ photo, at: work.at, turn: order[waitsFor(photo.fix!) ?? 'none'] }] : []
    })
    .sort((a, b) => a.turn - b.turn || b.at.localeCompare(a.at))
    .map(({ photo }) => photo)
}

/** The camera a photo had before an agent or a search changed it for the last time. None once it is put back. */
export function beforeOf({ fix, camera }: Pick<LibraryPhoto, 'fix' | 'camera'>): PhotoCamera | undefined {
  const from = fix && talkOf(fix).findLast(({ moved }) => !!moved)?.moved?.from
  return camera && from && !sameCamera(from, camera) ? from : undefined
}

/** What is other about a camera, whichever part of it: metres, and degrees to the right, up, clockwise and wider. */
function changeOf(from: PhotoCamera, to: PhotoCamera) {
  return {
    metres: 1000 * haversineKm(from.lat, from.lng, to.lat, to.lng),
    up: to.altitudeMeters - from.altitudeMeters,
    turned: ((to.bearing - from.bearing + 540) % 360) - 180,
    tilted: to.pitch - from.pitch,
    rolled: to.roll - from.roll,
    lens: to.hfov - from.hfov,
    /** Of the picture's width. */
    shifted: Math.hypot((to.shiftX ?? 0) - (from.shiftX ?? 0), (to.shiftY ?? 0) - (from.shiftY ?? 0)),
  }
}
const degrees = (value: number) =>
  `${Math.abs(value) < 9.95 ? Math.abs(value).toFixed(1) : Math.round(Math.abs(value))}°`
/** How a camera was changed, in words: "moved 2.3 m, turned 4.1° right, lens 66.0° to 58.0°". */
export function moveWords(from: PhotoCamera, to: PhotoCamera): string {
  const { metres, up, turned, tilted, rolled, lens, shifted } = changeOf(from, to)
  const some = (value: number, least = 0.05) => Math.abs(value) >= least
  const said = [
    some(metres) && `moved ${metres < 100 ? metres.toFixed(1) : Math.round(metres)} m`,
    some(up) && `${Math.abs(up).toFixed(1)} m ${up > 0 ? 'higher' : 'lower'}`,
    some(turned) && `turned ${degrees(turned)} ${turned > 0 ? 'right' : 'left'}`,
    some(tilted) && `tilted ${degrees(tilted)} ${tilted > 0 ? 'up' : 'down'}`,
    some(rolled) && `rolled ${degrees(rolled)}`,
    some(lens) && `lens ${from.hfov.toFixed(1)}° to ${to.hfov.toFixed(1)}°`,
    some(shifted, 0.001) && `picture shifted ${(100 * shifted).toFixed(1)}%`,
  ].filter(Boolean)
  return said.join(', ') || 'changed by almost nothing'
}

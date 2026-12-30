/**
 * The way that somebody walked, through the photos they took: how sure each place is, and which places cannot be right
 * because nobody walks that fast from the ones before and after. No DOM.
 */
import {
  BY_PHONE,
  cameraOf,
  instantOf,
  stateOf,
  type LibraryPhoto,
  type PhotoCamera,
  type PhotoLevel,
} from '../library'
import { metresBetween, whereOf, type Place, type Walk } from '../walks'
import { cameraBetween } from './pairs'

export interface Step {
  photo: LibraryPhoto
  at: Place
  /** Metres above the sea, where its camera was found. */
  height?: number
  /** Since the first photo. */
  seconds: number
  /** Metres that its place may be out by, where that is more than a few. */
  loose?: number
  /** It cannot have been taken there, with the others where they are. */
  misfit: boolean
}
export interface WalkPath {
  id: string
  steps: readonly Step[]
  /** Through the places that fit. */
  metres: number
}

/** Metres that a place is out by at the most, by how it is known, where nothing else says so. */
const PHONE = 10
const AREA = 25
/** What a brisk walker does in a second, metres, and what two good places may be out by together. */
const PACE = 2.2
const SLACK = 5
/** The same up and down: stairs, or a lift. */
const CLIMB = 1
const CLIMB_SLACK = 2.5
/** How many photos back the one before is looked for: a longer run of wrong ones is another walk. */
const BACK = 40
/** How much a place counts when two of them do not go together. */
const COUNTS = { checked: 6, good: 3, rough: 2, phone: 0.5, area: 0.25, none: 0.25, cannot: 0.25 }

const looseOf = (photo: LibraryPhoto) => {
  const state = stateOf(photo)
  if (state === 'checked' || state === 'good' || state === 'rough') return
  return state === 'area' ? AREA : Math.max(PHONE, photo.phone?.error ?? 0)
}
type Known = Omit<Step, 'misfit'>
function follows(a: Known, b: Known) {
  const seconds = b.seconds - a.seconds
  if (metresBetween(a.at, b.at) > SLACK + PACE * seconds + (a.loose ?? 0) + (b.loose ?? 0)) return false
  return a.height === undefined || b.height === undefined
    ? true
    : Math.abs(a.height - b.height) <= CLIMB_SLACK + CLIMB * seconds
}

/** The best-known photos that one person can have taken, one after another. The rest do not fit. */
export function walkPath({ id, photos }: Walk): WalkPath {
  const known = photos.flatMap((photo): Known[] => {
    const at = whereOf(photo)
    const now = instantOf(photo)
    if (!at || now === undefined) return []
    const height = photo.camera && photo.how !== BY_PHONE ? photo.camera.altitudeMeters : undefined
    return [{ photo, at, height, seconds: (now - instantOf(photos[0])!) / 1000, loose: looseOf(photo) }]
  })
  const best = known.map((step) => ({ sum: COUNTS[stateOf(step.photo)], from: -1 }))
  known.forEach((step, i) => {
    const own = best[i].sum
    for (let j = i - 1; j >= Math.max(0, i - BACK); j--)
      if (best[j].sum + own > best[i].sum && follows(known[j], step)) best[i] = { sum: best[j].sum + own, from: j }
  })
  const fits = new Set<number>()
  let at = best.reduce((most, { sum }, i) => (sum > (best[most]?.sum ?? 0) ? i : most), 0)
  while (at >= 0 && at < known.length) {
    fits.add(at)
    at = best[at].from
  }
  const steps = known.map((step, i) => ({ ...step, misfit: !fits.has(i) }))
  const through = steps.filter(({ misfit }) => !misfit)
  return {
    id,
    steps,
    metres: through.reduce((sum, { at }, i) => sum + (i ? metresBetween(through[i - 1].at, at) : 0), 0),
  }
}

/** A step whose place is not to be relied on. */
export const isLoose = ({ loose, misfit }: Step) => misfit || loose !== undefined

/** The photo next to a misfit that nobody could walk to or from in the time, and how far it is, metres. */
export function clashOf(steps: readonly Step[], i: number) {
  const before = steps.slice(0, i).findLast(({ misfit }) => !misfit)
  const after = steps.slice(i + 1).find(({ misfit }) => !misfit)
  const other = before && !follows(before, steps[i]) ? before : after && !follows(steps[i], after) ? after : undefined
  if (!other) return
  const { at, height, seconds } = steps[i]
  return {
    before: other === before,
    seconds: Math.abs(seconds - other.seconds),
    metres: metresBetween(at, other.at),
    up: height === undefined || other.height === undefined ? 0 : height - other.height,
  }
}

/** Where somebody was between the sure photos before and after one, by the time, looking its own way or theirs. */
export function between(steps: readonly Step[], id: string): { camera: PhotoCamera; level?: PhotoLevel } | undefined {
  const i = steps.findIndex(({ photo }) => photo.id === id)
  const sure = (step: Step) => !isLoose(step) && !!step.photo.camera && !step.photo.pano
  const before = steps.slice(0, Math.max(0, i)).findLast(sure)
  const after = steps.slice(i + 1).find(sure)
  if (i < 0 || !before || !after) return
  const [from, to] = [before.photo.camera!, after.photo.camera!]
  const span = after.seconds - before.seconds
  const { camera, phone } = steps[i].photo
  const there = cameraBetween(from, to, span ? (steps[i].seconds - before.seconds) / span : 0.5)
  const own = camera ?? phone
  const view = cameraOf({
    ...there,
    bearing: own?.bearing ?? there.bearing,
    pitch: own?.pitch ?? 0,
    roll: own?.roll ?? 0,
    hfov: own?.hfov ?? there.hfov,
    shiftX: undefined,
    shiftY: undefined,
  })
  return { camera: view, level: steps[i].photo.level ?? before.photo.level }
}

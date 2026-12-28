/**
 * Photos taken one after another on foot: which make one walk, the line through them, and what the phone's heights
 * say of the floor beside its other photos. No DOM.
 */
import { storeyElevation, venueOf } from '../mapFloors'
import {
  byTime,
  floorOf,
  instantOf,
  levels,
  placeOf,
  sideOf,
  type LibraryPhoto,
  type PhoneRecord,
  type PhotoLevel,
} from './library'

export interface Place {
  lng: number
  lat: number
}
export interface Walk {
  /** Its first photo's id. */
  id: string
  /** In the order they were taken. */
  photos: LibraryPhoto[]
}

const RAD = Math.PI / 180
/** Metres east and north from one place to another, near enough across a campus. */
export function offset(from: Place, to: Place): [number, number] {
  return [(to.lng - from.lng) * 111320 * Math.cos(from.lat * RAD), (to.lat - from.lat) * 110574]
}
export const metresBetween = (a: Place, b: Place) => Math.hypot(...offset(a, b))

/** Where it was taken: its place on the map, else where the phone thought it was. */
export function whereOf(photo: LibraryPhoto): Place | undefined {
  const at = placeOf(photo)
  if (at) return { lng: at.lng, lat: at.lat }
  const { lng, lat }: PhoneRecord = photo.phone ?? {}
  return lng === undefined || lat === undefined ? undefined : { lng, lat }
}

/** A longer rest than this ends a walk, minutes. */
const REST = 15
/** So does a jump that nobody walks: this far at once, and this fast after that. */
const JUMP = 80
const FAST = 3
/** Two photos are not a walk yet. */
const FEWEST = 3

/** The walks among the photos, the first one first. A photo with no time or place is in none. */
export function walksOf(photos: readonly LibraryPhoto[]): Walk[] {
  const sets = new Map<string, LibraryPhoto[]>()
  for (const photo of photos) {
    if (instantOf(photo) === undefined || !whereOf(photo)) continue
    const key = photo.set ?? ''
    const list = sets.get(key)
    if (list) list.push(photo)
    else sets.set(key, [photo])
  }
  const found: LibraryPhoto[][] = []
  for (const list of sets.values()) {
    let open: LibraryPhoto[] = []
    for (const photo of byTime(list)) {
      const last = open[open.length - 1]
      if (last) {
        const seconds = (instantOf(photo)! - instantOf(last)!) / 1000
        const metres = metresBetween(whereOf(last)!, whereOf(photo)!)
        if (seconds > REST * 60 || metres > JUMP + FAST * seconds) open = []
      }
      if (!open.length) found.push(open)
      open.push(photo)
    }
  }
  return found
    .filter((list) => list.length >= FEWEST)
    .map((list) => ({ id: list[0].id, photos: list }))
    .sort((a, b) => instantOf(a.photos[0])! - instantOf(b.photos[0])!)
}

/** When a walk was, by the camera's own clock: "2026-12-26, 17:10–17:26". */
export function walkTime({ photos }: Walk) {
  const [first, last] = [photos[0], photos[photos.length - 1]].map(({ time = '' }) => time)
  const [day, from, to] = [first.slice(0, 10), first.slice(11, 16), last.slice(11, 16)]
  return `${day}, ${from}${to === from ? '' : '–' + to}`
}

/** Photos this near in time have about the same error in their height, minutes. */
const SAME_ERROR = 15
/** Known photos needed before a height says anything. */
const ENOUGH = 3
const EYE = 1.6

/**
 * The floor that the phone's height suggests, beside other photos of the same time whose floor or place outdoors is
 * known. The height alone is metres out, but it is out by about as much in the photos beside it. Only a suggestion.
 */
export function floorHint(photo: LibraryPhoto, photos: readonly LibraryPhoto[]) {
  const at = instantOf(photo)
  const height = photo.phone?.height
  if (at === undefined || height === undefined || (photo.level && photo.level !== 'indoors')) return
  const errors = photos.flatMap((one) => {
    const then = instantOf(one)
    const read = one.phone?.height
    if (one === photo || then === undefined || read === undefined || Math.abs(then - at) > SAME_ERROR * 60_000)
      return []
    const floor = floorOf(one.level)
    if (floor) return [read - storeyElevation(floor) - EYE]
    return sideOf(one) === 'outdoors' && one.camera ? [read - one.camera.altitudeMeters] : []
  })
  if (errors.length < ENOUGH) return
  errors.sort((a, b) => a - b)
  const feet = height - errors[errors.length >> 1] - EYE
  const venue = photo.building === '11' || photo.building === '14' ? photo.building : 'main'
  const near = levels
    .flatMap((level): { level: PhotoLevel; off: number }[] => {
      const floor = floorOf(level)
      return floor && venueOf(floor) === venue ? [{ level, off: Math.abs(storeyElevation(floor) - feet) }] : []
    })
    .sort((a, b) => a.off - b.off)
  // Between two floors it says nothing.
  return near[0].off < 1.5 ? { level: near[0].level, from: errors.length } : undefined
}

/**
 * Placing by hand the photos that nothing else could place, by someone who knows the campus: which photos wait for it,
 * the places that can be named, and what is kept of an answer. No DOM.
 */
import { interiorPoint } from '@pgmaps/geo-toolkit/calculations'
import { pointInPolygons } from '@/lib/geo/pointInRing'
import { indoors, type CampusMapData } from '../campusJourney'
import { markKinds, searchMarks, type CampusMark } from '../campusMarks'
import { buildingNames } from '../campusPage'
import { mapToSite, siteToMap, type CampusSite } from '../campusSite'
import { destinations, isFacility } from '../facilityRoutes'
import { venueNames, venueOf, type Storey } from '../mapFloors'
import { onMap } from '../markPlace'
import { findModelRooms, placeDescription, type ModelRoom } from '../modelNumbers'
import { searchMapPlaces } from '../placeSearch'
import {
  BY_HAND,
  eyeHeight,
  floorOf,
  isMatched,
  LENS,
  levelName,
  placeOf,
  stateOf,
  type LibraryPhoto,
  type PhotoCamera,
  type PhotoLevel,
} from './library'
import type { Place } from './walks'

/** What a person says of one photo, before it is kept. */
export interface HandDraft {
  id: string
  at?: Place
  level?: PhotoLevel
  /** The floor was picked by the person, so moving the dot leaves it. */
  levelSaid?: boolean
  building?: string
  /** The way it looks. Left out where only the area is known. */
  bearing?: number
  /** Said by turning it against the model. */
  pitch?: number
  roll?: number
  title?: string
  /** The camera that a search worked out: its lens and height stay as they were found, wherever it is turned. */
  found?: FoundCamera
}
export interface FoundCamera {
  camera: PhotoCamera
  level?: PhotoLevel
  how: string
}

/** Photos that wait for someone who knows the place: those with none, and if asked those with no more than an area. */
export const waiting = (photos: readonly LibraryPhoto[], withAreas = false) =>
  photos.filter((photo) => {
    const state = stateOf(photo)
    return state === 'none' || (withAreas && state === 'area')
  })

export const draftOf = (photo: LibraryPhoto): HandDraft => {
  const at = placeOf(photo)
  return {
    id: photo.id,
    ...(at && { at: { lng: at.lng, lat: at.lat } }),
    level: photo.level,
    building: photo.building,
    bearing: photo.camera?.bearing,
    pitch: photo.camera?.pitch,
    roll: photo.camera?.roll,
    title: photo.title,
  }
}

/** A draft that stands where a search has the photo. A floor that a person said stays. */
export function atFound(draft: HandDraft, found: FoundCamera): HandDraft {
  const { lng, lat, bearing, pitch, roll } = found.camera
  const level = draft.level && draft.level !== 'indoors' ? draft.level : (found.level ?? draft.level)
  return { ...draft, at: { lng, lat }, bearing, pitch, roll, level, found: { ...found, level } }
}

/** The number of the building over a place on the map. */
export function buildingAt(site: Pick<CampusSite, 'origin' | 'metres' | 'buildings'>, { lng, lat }: Place) {
  const [x, y] = mapToSite(site, [lng, lat])
  return site.buildings.find(({ parts }) => pointInPolygons(x, y, parts))?.id
}

/** A draft with its dot somewhere else on the map: in a building it is indoors, and beside one it is not. */
export function movedTo(draft: HandDraft, at: Place, site?: CampusSite): HandDraft {
  const next = { ...draft, at }
  if (!site) return next
  const building = buildingAt(site, at)
  if (draft.levelSaid) return { ...next, building }
  if (!building) return { ...next, building, level: 'outdoors' }
  const floor = floorOf(draft.level)
  // The main buildings share their floors. The other two have their own.
  const venue = building === '11' || building === '14' ? building : 'main'
  return { ...next, building, level: floor && venueOf(floor) === venue ? floor : 'indoors' }
}

type Ground = (at: [number, number]) => number | null

/** How high its eye is. One that a match found stays as far over the ground as it was: it may be on a balcony. */
function heightAt(photo: LibraryPhoto, { lng, lat }: Place, level: PhotoLevel | undefined, ground?: Ground) {
  const known = photo.camera
  const here = ground?.([lng, lat])
  if (!known || photo.level !== level || !isMatched(photo)) return eyeHeight(level, here)
  const there = floorOf(level) ? null : ground?.([known.lng, known.lat])
  return known.altitudeMeters + (here != null && there != null ? here - there : 0)
}

/**
 * The photo as it would look north from its place, to turn it against the model from there. Only of one whose place is
 * known and whose direction is not, and never kept: it is the turning that says which way it looks.
 */
export function lookingNorth(photo: LibraryPhoto, draft: HandDraft, ground?: Ground): LibraryPhoto | undefined {
  if (draft.bearing !== undefined) return
  const patch = handPatch(photo, { ...draft, bearing: 0 }, ground)
  return patch?.camera && { ...photo, ...patch }
}

/** Written as the rest of the library has it: 7, not 07. */
const buildingFor = (photo: LibraryPhoto, { level, building }: Pick<HandDraft, 'level' | 'building'>) =>
  building && level !== 'outdoors' ? building.replace(/^0/, '') : photo.building

/** What is kept of an answer. Nothing while it has no place. */
export function handPatch(photo: LibraryPhoto, draft: HandDraft, ground?: Ground): Partial<LibraryPhoto> | undefined {
  const { at, level, bearing, pitch = photo.camera?.pitch, roll = photo.camera?.roll, building, title, found } = draft
  if (!at) return
  if (found) {
    // As if the photo had that camera already, and was then left there, moved or turned by hand.
    const there = { camera: found.camera, level: found.level, how: found.how, check: 'rough' } as const
    const after = handPatch({ ...photo, ...there }, { ...draft, found: undefined }, ground)
    return after && 'how' in after
      ? after
      : {
          ...there,
          building: buildingFor(photo, draft),
          spot: undefined,
          points: undefined,
          cannotPlace: undefined,
          ...after,
        }
  }
  const { lng, lat } = at
  const known = photo.camera
  const words = title?.trim() || undefined
  // A camera that a match found is not put back to a person's height because its words were changed.
  if (
    known &&
    known.lng === lng &&
    known.lat === lat &&
    known.bearing === bearing &&
    known.pitch === pitch &&
    known.roll === roll &&
    photo.level === level
  )
    return { title: words }
  return {
    level,
    building: buildingFor(photo, { level, building }),
    title: words,
    how: BY_HAND,
    points: undefined,
    cannotPlace: undefined,
    ...(bearing === undefined
      ? { spot: { lng, lat }, camera: undefined, check: undefined }
      : {
          spot: undefined,
          check: 'rough',
          camera: {
            hfov: photo.phone?.hfov ?? LENS,
            // Its lens, and how the picture was cropped.
            ...known,
            lng,
            lat,
            altitudeMeters: heightAt(photo, { lng, lat }, level, ground),
            bearing,
            pitch: pitch ?? 0,
            roll: roll ?? 0,
          },
        }),
  }
}

/** The next photo to ask about, once this one is answered or skipped. After the last comes the first again. */
export function nextOf(queue: readonly LibraryPhoto[], id: string): string | undefined {
  const at = queue.findIndex((photo) => photo.id === id)
  const next = queue[(at + 1) % queue.length]
  return next?.id === id ? undefined : next?.id
}

/** Of the photos placed now, those that the matcher may place better: with a picture, and no camera from a match. */
export const comparable = (photos: readonly LibraryPhoto[], hasPicture: (id: string) => boolean) =>
  photos.filter((photo) => !photo.pano && hasPicture(photo.id) && (!isMatched(photo) || photo.how === BY_HAND))

/** Somewhere on campus that a person can name. */
export interface NamedPlace {
  id: string
  name: string
  detail: string
  at: Place
  level: PhotoLevel
  building?: string
}
export interface Gazetteer {
  campus?: CampusMapData & { modelRooms: ModelRoom[] }
  marks?: readonly CampusMark[]
  site?: CampusSite
}
const MOST = 12
const plain = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? []
const place = ([lng, lat]: readonly number[]): Place => ({ lng, lat })
const onFloor = (floor: Storey, at: readonly [number, number]) => place(onMap({ floor, at: [at[0], at[1]] }))

/** Each building at a place inside it: the number on the campus drawing can stand in a courtyard. */
export const buildingPlaces = (site: Pick<CampusSite, 'origin' | 'metres' | 'buildings'>) =>
  site.buildings.flatMap(({ id, parts }) => {
    const middle = interiorPoint({ type: 'MultiPolygon', coordinates: parts })
    return middle ? [{ id, at: siteToMap(site, middle) }] : []
  })

/** Whole buildings, by name or number. */
function buildingsNamed(site: CampusSite, query: string): NamedPlace[] {
  const asked = plain(query).filter((word) => word !== 'building')
  if (!asked.length) return []
  return buildingPlaces(site).flatMap(({ id, at }): NamedPlace[] => {
    const name = buildingNames[id]
    if (!name) return []
    const own = plain(name)
    if (!asked.every((word) => word.padStart(2, '0') === id || own.some((w) => w.startsWith(word)))) return []
    return [
      {
        id: 'building ' + id,
        name,
        detail: `Building ${Number(id)}, floor not known`,
        at: place(at),
        level: 'indoors',
        building: id,
      },
    ]
  })
}

/** Places by name or number: buildings, then what the campus map has marks for, then rooms and stops outdoors. */
export function findPlaces({ campus, marks = [], site }: Gazetteer, query: string): NamedPlace[] {
  const asked = query.trim().replace(/^(\d)\s*-/, '0$1-')
  if (asked.length < 2 && !/^\d$/.test(asked)) return []
  const found: NamedPlace[] = site ? buildingsNamed(site, asked) : []
  for (const mark of searchMarks(marks, asked).slice(0, MOST)) {
    // A building's sign on the map is the building.
    if (found.some(({ name }) => name === mark.name)) continue
    found.push({
      id: 'mark ' + mark.id,
      name: mark.name,
      detail: `${markKinds[mark.kind].label} · ${levelName(mark.floor)}`,
      at: place(onMap(mark)),
      level: mark.floor,
      building: mark.building,
    })
  }
  if (campus) {
    for (const item of searchMapPlaces(campus, asked)) {
      if (indoors(item)) {
        found.push({
          id: 'room ' + item.key,
          name: item.name,
          detail: `${item.description} · ${levelName(item.floor)}`,
          at: onFloor(item.floor, item.local),
          level: item.floor,
          building: item.building ?? /^\d\d(?=-)/.exec(item.name)?.[0],
        })
      } else if (isFacility(item)) {
        const room = destinations.find(({ id }) => id === item.id)
        found.push({
          id: 'room ' + item.id,
          name: item.name,
          detail: room ? levelName(item.level) : venueNames[item.facility],
          at: room ? onFloor(room.level, room.at) : place(item.coordinate),
          level: item.level,
          building: item.facility,
        })
      } else
        found.push({
          id: 'stop ' + item.id,
          name: item.name,
          detail: 'Outdoors',
          at: place(item.coordinate),
          level: 'outdoors',
        })
    }
    for (const room of findModelRooms(campus.modelRooms, asked))
      found.push({
        id: `number ${room.floor} ${room.number}`,
        name: room.number,
        detail: `${placeDescription(room, true)} · ${levelName(room.floor)}`,
        at: onFloor(room.floor, room.at),
        level: room.floor,
        building: /^\d\d(?=-)/.exec(room.number)?.[0],
      })
  }
  return [...new Map(found.map((one) => [one.id, one])).values()].slice(0, MOST)
}

/** A draft at a place that was named. */
export const atNamed = (draft: HandDraft, { at, level, building }: NamedPlace): HandDraft => ({
  ...draft,
  at,
  level,
  building,
  levelSaid: false,
})

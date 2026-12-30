import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readMarks } from '../campusMarks'
import { readCampusSite } from '../campusSite'
import {
  atFound,
  atNamed,
  buildingAt,
  comparable,
  draftOf,
  findPlaces,
  handPatch,
  lookingNorth,
  movedTo,
  nextOf,
  waiting,
} from './handPlacing'
import { BY_HAND, libraryFile, readLibraryFile, stateOf, type LibraryPhoto } from './library'

const json = (name: string) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
const site = readCampusSite(json('campus-site.json'))
const marks = readMarks(json('campus-marks.json'))
const old = (id: string, more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({ id, name: id + '.webp', ...more })
const at = { lng: -122.8138, lat: 53.8925 }
const camera = { ...at, altitudeMeters: 770, bearing: 40, pitch: 5, roll: 1, hfov: 60 }
const [agora] = findPlaces({ site, marks }, 'agora')
const [garden] = findPlaces({ site, marks }, 'garden')

describe('the photos that wait', () => {
  const photos = [old('a'), old('b', { spot: at }), old('c', { camera }), old('d', { cannotPlace: true })]
  it('asks about those with no place, and about those with an area only when that is wanted', () => {
    expect(waiting(photos).map(({ id }) => id)).toEqual(['a'])
    expect(waiting(photos, true).map(({ id }) => id)).toEqual(['a', 'b'])
  })
  it('goes on to the next, and round to the first', () => {
    const queue = [old('a'), old('b'), old('c')]
    expect(['a', 'b', 'c', 'gone'].map((id) => nextOf(queue, id))).toEqual(['b', 'c', 'a', 'a'])
    expect(nextOf([old('a')], 'a')).toBeUndefined()
    expect(nextOf([], 'a')).toBeUndefined()
  })
})

describe('places by name', () => {
  it('finds a building by its name and number, inside its own walls', () => {
    expect(agora).toMatchObject({ name: 'Agora', level: 'indoors', building: '07' })
    for (const query of ['7', '07', 'building 7']) expect(findPlaces({ site }, query)[0]?.name, query).toBe('Agora')
    for (const { id } of site.buildings) {
      const [found] = findPlaces({ site }, 'building ' + id)
      expect(buildingAt(site, found.at), id).toBe(id)
    }
  })
  it('names a building once, though it has a mark too', () => {
    const names = findPlaces({ site, marks }, 'power plant').map(({ name }) => name)
    expect(names.filter((name) => name === 'Power Plant')).toHaveLength(1)
  })
  it('finds what is marked outdoors', () => {
    expect(garden.level).toBe('outdoors')
    expect(findPlaces({ site, marks }, 'x')).toEqual([])
  })
})

describe('the dot', () => {
  it('is indoors in a building and outdoors beside it', () => {
    const inside = movedTo(draftOf(old('a')), agora.at, site)
    expect(inside).toMatchObject({ level: 'indoors', building: '07' })
    expect(movedTo(inside, { lng: -122.82, lat: 53.89 }, site)).toMatchObject({
      level: 'outdoors',
      building: undefined,
    })
  })
  it('keeps the floor it was given while it stays in buildings that have it', () => {
    const upstairs = atNamed(draftOf(old('a')), { ...agora, level: '2' })
    expect(movedTo(upstairs, agora.at, site).level).toBe('2')
    const [sport] = findPlaces({ site }, 'sport centre')
    expect(movedTo(upstairs, sport.at, site)).toMatchObject({ level: 'indoors', building: '14' })
    // On a roof or a balcony, a person knows better.
    expect(movedTo({ ...upstairs, level: 'outdoors', levelSaid: true }, agora.at, site).level).toBe('outdoors')
  })
})

describe('what is kept', () => {
  it('is an area where the way it looks is not known', () => {
    const photo = old('a', { cannotPlace: true, camera, check: 'rough' })
    const kept = { ...photo, ...handPatch(photo, { id: 'a', at, level: '1', building: '07', title: '  Stairs ' }) }
    expect(stateOf(kept)).toBe('area')
    expect(kept).toMatchObject({ spot: at, building: '7', title: 'Stairs', how: BY_HAND })
    expect(kept.camera).toBeUndefined()
    expect(kept.cannotPlace).toBeUndefined()
  })
  it('is a rough camera at a standing height where it is', () => {
    const kept = handPatch(old('a', { spot: at }), { id: 'a', at, level: 'outdoors', bearing: 90 }, () => 765)
    expect(kept).toMatchObject({ check: 'rough', camera: { ...at, bearing: 90, altitudeMeters: 766.6, hfov: 65 } })
    expect(kept?.spot).toBeUndefined()
  })
  it('can be looked at from its place before its direction is known, and keeps none from that', () => {
    const area = old('a', { spot: at, level: 'outdoors' })
    expect(lookingNorth(area, draftOf(area), () => 765)?.camera).toMatchObject({ ...at, bearing: 0, pitch: 0 })
    expect(stateOf({ ...area, ...handPatch(area, draftOf(area)) })).toBe('area')
    expect(lookingNorth(old('a'), { id: 'a' })).toBeUndefined()
    expect(lookingNorth(old('a', { camera }), draftOf(old('a', { camera })))).toBeUndefined()
  })
  it('is the camera that a search found, with its own lens and height, until it is moved', () => {
    const area = old('a', { spot: at, level: 'outdoors' })
    const found = { camera: { ...camera, hfov: 71 }, level: 'outdoors', how: 'Alike' } as const
    const draft = atFound(draftOf(area), found)
    const ground = ([lng]: [number, number]) => (lng === at.lng ? 766 : 768)
    const kept = { ...area, ...handPatch(area, draft, ground) }
    expect(kept).toMatchObject({ camera: found.camera, how: 'Alike', check: 'rough' })
    expect(kept.spot).toBeUndefined()
    const turned = handPatch(area, { ...draft, bearing: 90 }, ground)
    expect(turned).toMatchObject({ how: BY_HAND, camera: { hfov: 71, altitudeMeters: 770, bearing: 90 } })
    const there = { lng: at.lng + 0.0001, lat: at.lat }
    expect(handPatch(area, { ...draft, at: there }, ground)?.camera).toMatchObject({ ...there, altitudeMeters: 772 })
  })
  it('stands on the floor that a person said, and else on that of the photo it was found from', () => {
    const found = { camera, level: '2', how: 'Alike' } as const
    expect(atFound({ id: 'a' }, found).level).toBe('2')
    expect(atFound({ id: 'a', level: 'indoors' }, found).level).toBe('2')
    expect(atFound({ id: 'a', level: '1' }, found).level).toBe('1')
  })
  it('is nothing without a place, and only the words where the place did not change', () => {
    expect(handPatch(old('a'), { id: 'a', title: 'A hall' })).toBeUndefined()
    const matched = old('a', { camera, level: '1' })
    expect(handPatch(matched, { ...draftOf(matched), title: 'A hall' })).toEqual({ title: 'A hall' })
  })
  it('keeps the lens, the crop and the height over the ground of a photo that a match found', () => {
    const matched = old('a', { camera: { ...camera, shiftX: 0.1 }, level: 'outdoors', check: 'rough', how: 'Match' })
    const ground = ([lng]: [number, number]) => (lng === at.lng ? 766 : 768)
    const turned = handPatch(matched, { ...draftOf(matched), bearing: 50, pitch: -2, roll: 0 }, ground)
    expect(turned).toMatchObject({
      check: 'rough',
      how: BY_HAND,
      camera: { ...camera, shiftX: 0.1, bearing: 50, pitch: -2, roll: 0 },
    })
    const there = { lng: at.lng + 0.0001, lat: at.lat }
    expect(handPatch(matched, { ...draftOf(matched), at: there }, ground)?.camera).toMatchObject({
      ...there,
      altitudeMeters: 772,
      pitch: 5,
      roll: 1,
    })
    // On another floor it stands on that floor.
    expect(handPatch(matched, { ...draftOf(matched), level: '1' }, ground)?.camera?.altitudeMeters).not.toBe(770)
  })
  it('goes through the file, with those that cannot be placed', () => {
    const [back] = readLibraryFile(libraryFile([old('a', { cannotPlace: true })], 'now'))
    expect(back.cannotPlace).toBe(true)
  })
})

it('compares again what a person placed, not what a match did', () => {
  const photos = [
    old('area', { spot: at, how: BY_HAND }),
    old('hand', { camera, how: BY_HAND }),
    old('matched', { camera, how: 'Worked out from photos alike' }),
    old('round', { spot: at, pano: true }),
    old('unseen', { spot: at }),
  ]
  expect(comparable(photos, (id) => id !== 'unseen').map(({ id }) => id)).toEqual(['area', 'hand'])
})

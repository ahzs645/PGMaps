import { describe, expect, it } from 'vitest'
import { parseCsvRecords } from '@/lib/parseCsv'
import { libraryFile, readLibraryFile, type LibraryPhoto } from './library'
import {
  ahead,
  filteredThings,
  mergedThings,
  nearbyThings,
  pointOf,
  readThings,
  thingRow,
  thingsGeoJson,
  thingsTable,
  toDo,
  withPhotos,
  type Thing,
} from './things'
import { metresBetween } from './walks'

const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: 762.5, bearing: 90, pitch: 2, roll: 0, hfov: 66 }
const photos: LibraryPhoto[] = [
  { id: 'p1', name: 'IMG_0123.HEIC', camera },
  { id: 'p2', name: 'IMG_0124.HEIC' },
]
const bench: Thing = {
  id: 't1',
  kind: 'bench',
  state: 'to add',
  title: '=Bench, "long"',
  at: [-122.8137, 53.8925],
  level: 'outdoors',
  facts: { width_m: 1.8, backrest: true },
  photos: ['p1'],
  changed: '2026-07-01T00:00:00.000Z',
}
const path: Thing = {
  id: 't2',
  kind: 'path',
  state: 'on the map',
  line: [
    [-122.813, 53.892],
    [-122.8131, 53.8921],
    [-122.8132, 53.8922],
  ],
  photos: ['p2'],
}
let n = 0
const newId = () => `new${++n}`

describe('the things in a file', () => {
  it('come back from the library’s file as they were, beside its photos', () => {
    const text = libraryFile(photos, 'now', [bench, path].map(thingRow))
    expect(readThings(text)).toEqual([bench, path])
    expect(readLibraryFile(text)).toHaveLength(2)
  })
  it('are none in a library from before there were things', () => {
    const text = libraryFile(photos, 'now')
    expect(text).not.toContain('things')
    expect(readThings(text)).toEqual([])
    expect(readThings('no')).toEqual([])
    // A library with only things is still one.
    expect(readLibraryFile(libraryFile([], 'now', [thingRow(bench)]))).toEqual([])
    expect(() => readLibraryFile(libraryFile([], 'now'))).toThrow('no photos')
  })
  it('take the words of other lists, and keep what this page has no place for as facts', () => {
    const [ramp, rocks, far] = readThings(
      JSON.stringify([
        {
          id: 'A01',
          kind: 'curb-ramp',
          state: 'missing',
          title: 'Ramp by the crossing',
          level: '07-2',
          at: [-122.8137, 53.8925],
          accuracy_m: 3,
          facts: { tactile: false, parts: ['a', 'b'] },
          photos: ['0123', 124, '0123'],
        },
        { kind: 'rocks', state: 'wrong', line: [[-122.813, 53.892]], photos: 'no' },
        { kind: 'bench', at: [10, 50] },
        { title: 'No kind' },
      ]),
    )
    expect(ramp).toEqual({
      id: 'A01',
      kind: 'curb ramp',
      state: 'to add',
      title: 'Ramp by the crossing',
      at: [-122.8137, 53.8925],
      facts: { tactile: false, parts: '["a","b"]', accuracy_m: 3, floor: '07-2' },
      photos: ['0123', '124'],
    })
    expect(rocks).toEqual({ id: '', kind: 'other', state: 'to fix', facts: { kind: 'rocks' }, photos: [] })
    // Not on campus: the thing stays, its place does not.
    expect(far).toEqual({ id: '', kind: 'bench', state: 'not sure', photos: [] })
  })
})

describe('two versions of the list', () => {
  it('keep the later of each thing, and every photo of both', () => {
    const later: Thing = { ...bench, state: 'on the map', photos: ['p2'], changed: '2026-07-02T00:00:00.000Z' }
    for (const [mine, more] of [
      [bench, later],
      [later, bench],
    ]) {
      const { things, added } = mergedThings([mine], [more], newId)
      expect(added).toBe(0)
      expect(things[0].state).toBe('on the map')
      expect([...things[0].photos].sort()).toEqual(['p1', 'p2'])
    }
  })
  it('do not let a script undo what a person changed', () => {
    const script: Thing = { ...bench, state: 'to fix', notes: 'Read again', changed: undefined }
    const [thing] = mergedThings([bench], [script], newId).things
    expect(thing).toMatchObject({ state: 'to add', notes: 'Read again' })
    // One that nobody has touched is brought up to date.
    expect(mergedThings([path], [{ ...path, state: 'to fix' }], newId).things[0].state).toBe('to fix')
  })
  it('have one place, not a point and a line', () => {
    const [thing] = mergedThings([path], [{ ...path, line: undefined, at: [-122.813, 53.892] }], newId).things
    expect(thing.line).toBeUndefined()
    expect(thing.at).toEqual([-122.813, 53.892])
  })
  it('give a new one an id', () => {
    const { things, added } = mergedThings([bench], [{ ...path, id: '' }], newId)
    expect(added).toBe(1)
    expect(things[1].id).toMatch(/^new/)
  })
})

it('finds the photos a list names by their numbers, once they are here', () => {
  const named = [{ ...bench, photos: ['0123', 'IMG_0124.jpg', '9999'] }]
  const linked = withPhotos(named, photos)
  expect(linked[0].photos).toEqual(['p1', 'p2', '9999'])
  expect(withPhotos(linked, photos)).toBe(linked)
  // Two photos with one number: neither is taken.
  expect(withPhotos(named, [...photos, { id: 'p3', name: 'DSC_0123.jpg' }])[0].photos[0]).toBe('0123')
})

it('puts a new thing before the camera, and finds the ones it may show', () => {
  const [lng, lat] = ahead(camera)
  expect(lng).toBeGreaterThan(camera.lng)
  expect(metresBetween(camera, { lng, lat })).toBeCloseTo(6, 0)
  const at = (id: string, bearing: number, metres: number): Thing => ({
    ...bench,
    id,
    photos: [],
    at: ahead({ ...camera, bearing }, metres),
  })
  const near = nearbyThings(photos[0], [bench, at('behind', 270, 20), at('before', 100, 20), at('far', 90, 90)])
  expect(near.map(({ thing }) => thing.id)).toEqual(['before'])
  expect(near[0].metres).toBeCloseTo(20, 0)
  expect(nearbyThings(photos[1], [at('before', 90, 5)])).toEqual([])
})

it('lists what is left to do', () => {
  expect(filteredThings([bench, path], toDo)).toEqual([bench])
  expect(filteredThings([bench, path], { text: '', kind: 'path', state: '' })).toEqual([path])
  expect(filteredThings([bench, path], { text: 'long', kind: '', state: 'to add' })).toEqual([bench])
})

describe('for whoever edits the map', () => {
  it('makes a table in which no cell runs as a formula', () => {
    const [first, second] = parseCsvRecords(thingsTable([bench, path], photos).replace(/^\uFEFF/, ''))
    expect(first).toMatchObject({
      Id: 't1',
      Kind: 'Bench',
      State: 'To add',
      'What it is': '\'=Bench, "long"',
      Longitude: '-122.8137000',
      Facts: 'width_m: 1.8; backrest: true',
      Photos: 'IMG_0123.HEIC',
    })
    expect(second.Line).toBe('LINESTRING(-122.813 53.892, -122.8131 53.8921, -122.8132 53.8922)')
    expect(pointOf(path)).toEqual({ lng: -122.8131, lat: 53.8921 })
  })
  it('makes GeoJSON, where one without a place has no geometry', () => {
    const { features } = JSON.parse(thingsGeoJson([bench, path, { ...bench, id: 't3', at: undefined }], photos))
    expect(features.map(({ geometry }: GeoJSON.Feature) => geometry?.type)).toEqual(['Point', 'LineString', undefined])
    expect(features[0].properties).toMatchObject({ kind: 'bench', width_m: 1.8, photos: 'IMG_0123.HEIC' })
  })
})

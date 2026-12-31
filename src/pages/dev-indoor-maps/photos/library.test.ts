import { describe, expect, it } from 'vitest'
import { cameraCase } from '@/lib/photoMatching/matchedCamera'
import { inReach, worthComparing } from './alike'
import {
  BY_PHONE,
  byTime,
  filtered,
  isMatched,
  joined,
  libraryFile,
  libraryTable,
  merged,
  noFilter,
  readLibraryFile,
  readLibraryTable,
  recordFor,
  standAt,
  monthOf,
  sameCamera,
  stateOf,
  tickedCheck,
  type LibraryPhoto,
} from './library'

const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: 762.5, bearing: 90, pitch: 2, roll: 0, hfov: 66 }
const photo: LibraryPhoto = {
  id: 'a',
  name: 'IMG_1.HEIC',
  hash: 'abc',
  set: 'Walk',
  title: 'The Agora, "lower" court',
  level: '2',
  notes: '=1+1',
  camera,
  how: 'Placed by hand',
  check: 'good',
  changed: '2026-12-01T00:00:00.000Z',
}
let n = 0
const newId = () => `new${++n}`

it('makes no photo good by taking a tick back', () => {
  const rough: LibraryPhoto = { ...photo, check: 'rough' }
  expect(tickedCheck(rough)).toBe('checked')
  const checked: LibraryPhoto = { ...rough, check: 'checked' }
  expect(tickedCheck(checked, rough)).toBe('rough')
  // Ticked on another day: nothing says that it was good before.
  expect(tickedCheck(checked)).toBe('rough')
  expect(tickedCheck({ ...photo, check: 'checked' }, photo)).toBe('good')
  expect(tickedCheck({ ...photo, check: 'checked', camera: { ...camera, bearing: 91 } }, photo)).toBe('rough')
})

it('knows a camera again, and not one that stands or looks elsewhere', () => {
  expect(sameCamera(camera, { ...camera, bearing: 90.001 })).toBe(true)
  expect(sameCamera({ ...camera, bearing: 359.995 }, { ...camera, bearing: 0.005 })).toBe(true)
  expect(sameCamera(camera, { ...camera, lng: camera.lng + 1e-6 })).toBe(false)
  expect(sameCamera(camera, { ...camera, pitch: 2.1 })).toBe(false)
  expect(sameCamera(undefined, undefined)).toBe(false)
})

it('reads the month of a photo from its time, its date or the words for it', () => {
  const months = (taken: string) => monthOf({ taken })
  expect(monthOf({ time: '2026-12-26T17:15:50-08:00', taken: 'July 2018' })).toBe(12)
  expect(['2018-07-31', '31 July 2018 (from the file name)', 'Sept 2020', 'Summer', 'fall 2021'].map(months)).toEqual([
    7, 7, 9, 7, 10,
  ])
  expect(['2018', '', 'Not known'].map(months)).toEqual([undefined, undefined, undefined])
})

it('keeps how far the lens of a cropped picture looks off its middle', () => {
  const cropped = { ...photo, camera: { ...camera, shiftX: -0.012, shiftY: 0.169 } }
  const text = libraryFile([cropped, { ...photo, id: 'b', name: 'b.jpg', hash: 'def' }], 'now')
  expect(text.match(/shift/g)).toHaveLength(2)
  const [read, plain] = readLibraryFile(text)
  expect(read.camera).toEqual(cropped.camera)
  expect(plain.camera).toEqual(camera)
  expect(readLibraryTable(libraryTable([cropped]))[0].camera).toMatchObject({ shiftX: -0.012, shiftY: 0.169 })
  expect(sameCamera(camera, cropped.camera)).toBe(false)
  expect(sameCamera(cropped.camera, { ...cropped.camera })).toBe(true)
  // Nonsense in a record leaves its words, and no camera.
  expect(readLibraryFile(text.replace('0.169', '9'))[0]).not.toHaveProperty('camera')
})

it('tells a camera the phone recorded from one that was matched', () => {
  const phone: LibraryPhoto = { ...photo, how: BY_PHONE, check: 'rough' }
  expect(stateOf(phone)).toBe('phone')
  expect(isMatched(phone)).toBe(false)
  expect(isMatched({ ...phone, check: 'checked' })).toBe(true)
  expect(isMatched({ ...phone, how: 'Placed by hand' })).toBe(true)
  expect(isMatched({ id: 'b', name: 'b.jpg', spot: camera })).toBe(false)
})

it('compares a photo with the matched ones near it, on its side of the walls', () => {
  const at = (id: string, north: number, level: LibraryPhoto['level']) => ({
    photo: { id, name: id, level, camera: { ...camera, lat: camera.lat + north / 110574 } },
  })
  const asked: LibraryPhoto = { id: 'x', name: 'x', phone: { lng: camera.lng, lat: camera.lat, error: 10 } }
  const among = [at('far', 90, 'outdoors'), at('near', 65, 'outdoors'), at('inside', 5, '1'), at('x', 0, 'outdoors')]
  const ids = (one: LibraryPhoto) => inReach(one, among).map((near) => near.one.photo.id)
  expect(ids(asked)).toEqual(['inside', 'near'])
  expect(ids({ ...asked, level: 'outdoors' })).toEqual(['near'])
  expect(ids({ id: 'y', name: 'y' })).toHaveLength(4)
})

it('takes the likeliest of those in reach, not just the nearest', () => {
  const at = (id: string, north: number, level: LibraryPhoto['level'], check: LibraryPhoto['check'] = 'good') => ({
    photo: { id, name: id, level, check, camera: { ...camera, lat: camera.lat + north / 110574 } },
  })
  const asked: LibraryPhoto = { id: 'x', name: 'x', level: '2', phone: { lng: camera.lng, lat: camera.lat } }
  const crowd = Array.from({ length: 60 }, (_, i) => at(`crowd ${i}`, 1 + i / 10, '1'))
  const among = [...crowd, at('own floor', 12, '2'), at('looks the same', 30, '1'), at('rough', 12, '2', 'rough')]
  const like = ({ photo: { id } }: (typeof among)[number]) => (id === 'looks the same' ? 0.6 : 0.2)
  const ids = (one: LibraryPhoto) => worthComparing(one, inReach(one, among), like).map(({ photo }) => photo.id)
  const got = ids(asked)
  expect(got).toHaveLength(40)
  expect(got[0]).toBe('looks the same')
  expect(got).toContain('own floor')
  // One that no camera can be worked out from has to be nearer, or more alike.
  expect(got).not.toContain('rough')
  // With the floor not known, its photos are no likelier than the others.
  expect(ids({ ...asked, level: undefined })).not.toContain('own floor')
  // Of one with no place, a few that are only rough are looked at too: they tell about where it is.
  expect(ids({ id: 'y', name: 'y', level: '2' })).toEqual(expect.arrayContaining(['own floor', 'rough']))
})

describe('the library file', () => {
  it('reads back what it saved', () => {
    const text = libraryFile([photo, { id: 'b', name: 'b.jpg', spot: { lng: -122.81, lat: 53.89 } }], 'now')
    const { photos, added } = merged([], readLibraryFile(text), newId)
    expect(added).toBe(2)
    expect(photos[0]).toEqual(photo)
    expect(photos.map(stateOf)).toEqual(['good', 'area'])
    // Adding it again changes nothing.
    expect(merged(photos, readLibraryFile(text), newId)).toEqual({ photos, added: 0 })
  })
  it('keeps what the phone recorded, and reads a file from before it was kept', () => {
    const phone = {
      lng: -122.8138,
      lat: 53.8925,
      error: 3.5,
      height: 768.2,
      bearing: 91.4,
      pitch: -4.2,
      roll: 12.1,
      g: 1.02,
    }
    const walked: LibraryPhoto = {
      ...photo,
      copy: 'def',
      time: '2026-07-01T09:05:07.432-07:00',
      phone: { ...phone, compass: 'magnetic' },
    }
    expect(merged([], readLibraryFile(libraryFile([walked], 'now')), newId).photos).toEqual([walked])
    const [old] = readLibraryFile(libraryFile([photo], 'now'))
    expect(old).not.toHaveProperty('phone')
    expect(old).not.toHaveProperty('time')
    // Both the photo and its smaller copy find the record.
    for (const hash of ['abc', 'def']) expect(recordFor([walked], { name: 'other.jpg', hash })).toBe(walked)
    const [row] = readLibraryTable(libraryTable([walked]))
    expect(row).toMatchObject({ time: walked.time, phone: walked.phone })
  })
  it('puts photos in the order they were taken, whatever zone wrote the time', () => {
    const at = (id: string, time?: string): LibraryPhoto => ({ id, name: id, time })
    const list = [
      at('none'),
      at('c', '2026-07-01T09:00:02-07:00'),
      at('a', '2026-07-01T16:00:00Z'),
      at('b', '2026-07-01T09:00:01-07:00'),
    ]
    expect(byTime(list).map(({ id }) => id)).toEqual(['a', 'b', 'c', 'none'])
  })
  it('refuses other files and leaves out a place that is not on campus', () => {
    expect(() => readLibraryFile('{}')).toThrow()
    expect(() => readLibraryFile('no')).toThrow('not a photo library')
    const far = libraryFile([{ id: 'c', name: 'c.jpg', spot: { lng: 10, lat: 50 } }], 'now')
    expect(readLibraryFile(far)[0].spot).toBeUndefined()
  })
  it('takes the cameras saved by the match page', () => {
    const text = JSON.stringify({ cases: [cameraCase({ name: 'IMG_1.jpg', pose: camera })] })
    const [found] = readLibraryFile(text)
    expect(found.camera).toEqual(camera)
    expect(recordFor([photo], found)).toBe(photo)
  })
})

describe('the table', () => {
  it('reads back what it saved, and no cell runs as a formula', () => {
    const table = libraryTable([photo])
    expect(table).toContain("'=1+1")
    const [row] = readLibraryTable(table)
    expect(row).toMatchObject({
      name: photo.name,
      title: photo.title,
      notes: '=1+1',
      level: '2',
      check: 'good',
      camera,
    })
  })
  it('needs only file names, and gives a place without a direction as an area', () => {
    expect(readLibraryTable('Photo,File\n1,a.jpg\n2,\n')).toEqual([{ name: 'a.jpg' }])
    const [row] = readLibraryTable('File,Latitude,Longitude\na.jpg,53.8925,-122.8138')
    expect(row).toEqual({ name: 'a.jpg', spot: { lng: -122.8138, lat: 53.8925 } })
    expect(() => readLibraryTable('Photo\n1')).toThrow('File')
  })
})

describe('joining records', () => {
  it('finds a photo by its contents, then by a name only one has', () => {
    const other = { id: 'b', name: 'IMG_1.jpg' }
    expect(recordFor([photo, other], { name: 'renamed.jpg', hash: 'abc' })).toBe(photo)
    expect(recordFor([photo, other], { name: 'IMG_1.jpg', hash: 'def' })).toBeUndefined()
    expect(recordFor([photo, other], { name: 'IMG_1.jpg', hash: 'def' }, new Set(['a']))).toBe(other)
  })
  it('keeps a camera a person checked, and the later of two records', () => {
    const checked = { ...photo, check: 'checked' as const }
    const moved = { name: 'IMG_1.jpg', camera: { ...camera, bearing: 10 }, how: 'From a camera file', title: 'New' }
    expect(joined(checked, moved)).toMatchObject({ camera, check: 'checked', how: 'Placed by hand', title: 'New' })
    const replaced = joined(photo, moved)
    expect(replaced.camera?.bearing).toBe(10)
    expect(replaced.check).toBeUndefined()
    const older = { ...moved, credit: 'A. Person', changed: '2025-01-01T00:00:00.000Z' }
    expect(joined(photo, older)).toMatchObject({ camera, title: photo.title, credit: 'A. Person' })
  })
})

it('filters by words, floor, side of the walls and state', () => {
  const photos = [photo, { id: 'b', name: 'b.jpg' }]
  expect(filtered(photos, { ...noFilter, text: 'agora LOWER' })).toEqual([photo])
  expect(filtered(photos, { ...noFilter, level: 'unknown' }).map(({ id }) => id)).toEqual(['b'])
  const outside = { ...photo, id: 'c', level: 'outdoors' as const }
  const by = (side: string) => filtered([...photos, outside], { ...noFilter, side }).map(({ id }) => id)
  expect([by('indoors'), by('outdoors'), by('unknown')]).toEqual([['a'], ['c'], ['b']])
  expect(filtered(photos, { ...noFilter, state: 'none' }).map(({ id }) => id)).toEqual(['b'])
})

it('stands where a photo was taken', () => {
  expect(standAt(photo)).toBe('-122.813800,53.892500,90,2')
  expect(standAt({ ...photo, level: 'outdoors' })).toBe('-122.813800,53.892500,90')
  expect(standAt({ ...photo, level: '14-3' })).toBe('-122.813800,53.892500,90,14-3')
  expect(standAt({ ...photo, level: 'indoors' })).toBeUndefined()
  expect(standAt({ id: 'b', name: 'b' })).toBeUndefined()
})

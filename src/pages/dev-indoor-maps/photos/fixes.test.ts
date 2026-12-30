import { describe, expect, it } from 'vitest'
import { changedFix, fixLine, photosToFix, readFix, type PhotoFix, type PhotoNote } from './fixes'
import { libraryFile, libraryTable, readLibraryFile, type LibraryPhoto } from './library'

const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: 762.5, bearing: 90, pitch: 2, roll: 0, hfov: 66 }
const note: PhotoNote = {
  id: 'n1',
  kind: 'line',
  points: [
    [0.1, 0.2],
    [0.3, 0.4],
  ],
  text: 'The rail ends here',
  color: '#2563eb',
  arrow: true,
  createdAt: '2026-12-29T10:00:00.000Z',
  on: 'photo',
  spots: [[-122.8137, 53.8926, 763.1], null],
  camera,
}
const fix: PhotoFix = {
  state: 'open',
  about: 'model',
  text: 'No rail',
  asked: '2026-12-29T10:00:00.000Z',
  notes: [note],
}
const photo = (id: string, more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({ id, name: `${id}.jpg`, ...more })

describe('a photo’s correction', () => {
  it('comes back whole from a library file, and shows in the table', () => {
    const [read] = readLibraryFile(libraryFile([photo('a', { fix })], '2026-12-29T12:00:00.000Z'))!
    expect(read.fix).toEqual(fix)
    const table = libraryTable([photo('a', { fix })])
    expect(table).toContain('Needs correction')
    expect(table).toContain('No rail')
  })

  it('leaves out what does not read, and keeps the rest', () => {
    expect(readFix({ state: 'maybe' })).toBeUndefined()
    const read = readFix({
      ...fix,
      about: 'weather',
      notes: [
        note,
        { ...note, id: 'n2', points: [[0.1, 'x']] },
        { ...note, id: 'n3', kind: 'area' },
        { ...note, id: 'n4', color: 'url(x)', spots: [[1, 2]], points: [[-1, 2], [0.5, 0.5]] }, // prettier-ignore
      ],
    })!
    expect(read.about).toBe('unsure')
    expect(read.notes!.map(({ id }) => id)).toEqual(['n1', 'n4'])
    expect(read.notes![1]).toMatchObject({ color: '#e11d48', points: [[0, 1], [0.5, 0.5]] }) // prettier-ignore
    expect(read.notes![1].spots).toBeUndefined()
  })

  it('is asked for again when a person adds to one that was answered', () => {
    const answered: PhotoFix = { ...fix, state: 'look', answer: 'Added the rail' }
    const again = changedFix(answered, { text: 'It ends too soon' }, '2026-12-30T00:00:00.000Z')
    expect(again).toMatchObject({ state: 'open', asked: '2026-12-30T00:00:00.000Z', answer: 'Added the rail' })
    expect(changedFix(answered, { state: 'done' }, 'x')).toMatchObject({ state: 'done', asked: fix.asked })
    expect(changedFix(undefined, { notes: [note] }, 'now')).toMatchObject({
      state: 'open',
      about: 'unsure',
      asked: 'now',
    })
    expect(changedFix(fix, { notes: [], text: ' ' }, 'x')).toEqual({ state: 'open', about: 'model', asked: fix.asked })
  })

  it('lists those to look at first, then those that wait longest', () => {
    const at = (id: string, state: PhotoFix['state'], asked: string) => photo(id, { fix: { ...fix, state, asked } })
    const photos = [
      photo('none'),
      at('new', 'open', '3'),
      at('old', 'open', '1'),
      at('done', 'done', '0'),
      at('see', 'look', '2'),
    ]
    const ids = (...rest: [] | ['' | 'done']) => photosToFix(photos, ...rest).map(({ id }) => id)
    expect(ids()).toEqual(['see', 'old', 'new'])
    expect(ids('')).toEqual(['see', 'old', 'new', 'done'])
    expect(ids('done')).toEqual(['done'])
  })

  it('says in a line what is wanted', () => {
    expect(fixLine(fix)).toBe('No rail')
    expect(fixLine({ ...fix, text: undefined })).toBe('The rail ends here')
    expect(fixLine({ ...fix, text: undefined, notes: [{ ...note, text: '' }] })).toBe('1 note on the picture')
    expect(fixLine({ ...fix, text: undefined, notes: undefined })).toBe('No comment')
  })
})

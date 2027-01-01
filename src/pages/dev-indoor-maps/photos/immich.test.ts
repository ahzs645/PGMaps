import { expect, it, vi } from 'vitest'
import { atCampus, broughtIn, findImmich, immich, NoKey, showsPlace, sourceOf } from './immich'
import { readLibraryFile, libraryFile, type LibraryPhoto } from './library'

const photo = { id: 'a1', name: 'IMG_0042.HEIC', type: 'image/heic', time: '2025-08-19T10:11:12.500Z' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

it('knows the photos that are in the library, chosen from there or added as files', () => {
  const library = [
    { id: 'x', name: 'other.jpg', from: 'immich:b2' },
    { id: 'y', name: 'img_0042.jpg', time: '2025-08-19T10:11:12-07:00' },
  ] as LibraryPhoto[]
  const later = { ...photo, id: 'c3', time: '2026-08-19T10:11:12.500Z' }
  expect([...broughtIn([photo, { ...photo, id: 'b2', time: undefined }, later], library)]).toEqual([
    ['a1', 'y'],
    ['b2', 'x'],
  ])
})

it('finds campus photos by their place, and by what was seen in them', () => {
  const notes = new Map([['seen', { id: 'seen' }]])
  expect(atCampus({ ...photo, lat: 53.8925, lng: -122.8138 }, notes)).toBe(true)
  expect(atCampus({ ...photo, lat: 53.892, lng: -122.77 }, notes)).toBe(false)
  expect(atCampus(photo, notes)).toBe(false)
  expect(atCampus({ ...photo, id: 'seen' }, notes)).toBe(true)
})

it('shows one clear view of each place, or more, and always what nobody looked through', () => {
  const kinds = [undefined, { use: 'place' }, { use: 'place', same: 'b' }, { use: 'area' }, { use: 'no' }] as const
  const shown = (shows: Parameters<typeof showsPlace>[1]) =>
    kinds.map((kind) => (showsPlace(kind && { id: 'a', ...kind }, shows) ? 1 : 0)).join('')
  expect(['best', 'place', 'area', 'all'].map((shows) => shown(shows as 'best'))).toEqual([
    '11000',
    '11100',
    '11110',
    '11111',
  ])
})

it('asks with the key in a header, reads page after page, and tells a wrong key from other trouble', async () => {
  const ask = vi.fn<typeof fetch>(async (to, options) => {
    expect(new Headers(options?.headers).get('x-immich-key')).toBe('k')
    expect(String(to)).not.toContain('k=')
    if (String(to).includes('search')) return json({ error: 'No.' }, 401)
    if (String(to).endsWith('notes')) return json([{ id: 'a1', level: 'Floor 2', use: 'area', where: ' ' }, {}, null])
    return json(String(to).endsWith('page=1') ? { photos: [photo], next: 2 } : { photos: [{ ...photo, id: 'b2' }] })
  })
  const door = immich('http://here/door', 'k', ask)
  const ids: string[] = []
  await door.photos((more) => ids.push(...more.map(({ id }) => id)))
  expect(ids).toEqual(['a1', 'b2'])
  expect(await door.notes()).toEqual(
    new Map([['a1', { id: 'a1', level: '2', use: 'area', where: undefined, building: undefined, same: undefined }]]),
  )
  await expect(door.search('stairs')).rejects.toBeInstanceOf(NoKey)
})

it('goes on to the next address where no Immich is', async () => {
  const ask = vi.fn<typeof fetch>(async (to) =>
    String(to).startsWith('http://b') ? json({ service: 'immich' }) : new Response('<html>'),
  )
  expect(await findImmich(['http://a', undefined, 'http://b'], ask)).toBe('http://b/photo-library/-/immich')
  expect(await findImmich(['http://a'], ask)).toBeUndefined()
})

it('fetches a photo only when its turn comes, and its record keeps where it is from', async () => {
  const picture = vi.fn(async () => new Blob(['x']))
  const source = sourceOf(photo, { picture }, { id: 'a1', building: '7', level: '1', where: 'By the stairs' })
  expect(picture).not.toHaveBeenCalled()
  expect((await source.open()).name).toBe('IMG_0042.HEIC')
  expect(picture).toHaveBeenCalledWith('a1', 'original')
  expect(source.said).toEqual({ from: 'immich:a1', set: 'Immich', title: 'By the stairs', building: '7', level: '1' })
  const [back] = readLibraryFile(libraryFile([{ id: 'x', name: photo.name, ...source.said }], ''))
  expect(back.from).toBe('immich:a1')
})

it('brings the camera that was found for a photo, to be looked at', async () => {
  const camera = { lng: -122.8, lat: 53.9, altitudeMeters: 790, bearing: 10, pitch: 0, roll: 0, hfov: 65 }
  const notes = await immich('/door', 'key', async () =>
    json([
      { id: 'a1', use: 'place', camera },
      { id: 'a2', camera: { lng: 1 } },
    ]),
  ).notes()
  expect(notes.get('a2')?.camera).toBeUndefined()
  const { said } = sourceOf(photo, { picture: async () => new Blob() }, notes.get('a1'))
  expect(said).toMatchObject({ camera, check: 'rough', fix: { state: 'look', about: 'camera' } })
})

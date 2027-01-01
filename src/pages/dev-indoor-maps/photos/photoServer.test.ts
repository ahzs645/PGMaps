import { describe, expect, it } from 'vitest'
import { findServer, photoServer, serverAddress } from './photoServer'
import type { LibraryPhoto } from './library'

/** A server that keeps what it is sent, and says what it was asked. */
function standIn(photos: LibraryPhoto[]) {
  const sent: { photos?: LibraryPhoto[]; gone?: { photos?: string[] } }[] = []
  let theirs: LibraryPhoto[] = []
  let down = false
  let now = { revision: 0, photos }
  const ask = (async (_: string, init?: RequestInit) => {
    if (down) return new Response('{"error":"No room."}', { status: 500 })
    if (!init?.method) return Response.json({ ...now, things: [] })
    sent.push(JSON.parse(String(init.body)))
    return Response.json({ revision: 1, kept: { photos: theirs, things: [] } })
  }) as typeof fetch
  return {
    sent,
    library: photoServer('/photo-library/', 'unbc', ask),
    keepsTheirs: (list: LibraryPhoto[]) => (theirs = list),
    down: (is: boolean) => (down = is),
    hasNow: (is: typeof now) => (now = is),
  }
}
const a: LibraryPhoto = { id: 'a', name: 'a.heic' }
const b: LibraryPhoto = { id: 'b', name: 'b.heic' }

describe('the library on a server', () => {
  it('sends only what changed and what was removed', async () => {
    const { library, sent } = standIn([a, b])
    await library.loadRecords()
    await library.keepRecords([a, b])
    expect(sent).toEqual([])
    await library.keepRecords([{ ...a, title: 'Agora' }])
    expect(sent).toEqual([{ photos: [{ ...a, title: 'Agora' }], gone: { photos: ['b'] } }])
    await library.keepRecords([{ ...a, title: 'Agora' }])
    expect(sent).toHaveLength(1)
  })
  it('removes nothing it has not read', async () => {
    const { library, sent } = standIn([a, b])
    await library.keepRecords([])
    expect(sent).toEqual([])
  })
  it('sends a change again when the server could not keep it', async () => {
    const { library, sent, down } = standIn([a])
    await library.loadRecords()
    down(true)
    await expect(library.keepRecords([a, b])).rejects.toThrow('No room.')
    down(false)
    await library.keepRecords([a, b])
    expect(sent).toEqual([{ photos: [b], gone: { photos: [] } }])
  })
})

describe('news from other devices', () => {
  it('takes what others changed, added and removed, and keeps what is not sent yet', async () => {
    const c = { id: 'c', name: 'c.heic' }
    const { library, sent, hasNow } = standIn([a, b, c])
    await library.loadRecords()
    expect(await library.news(() => [a, b, c])).toBeUndefined()
    const mine = { ...b, title: 'Mine' }
    hasNow({
      revision: 3,
      photos: [
        { ...a, title: 'Theirs' },
        { ...b, title: 'Theirs' },
        { id: 'd', name: 'd.heic' },
      ],
    })
    const next = await library.news(() => [a, mine, c])
    expect(next).toEqual([{ ...a, title: 'Theirs' }, mine, { id: 'd', name: 'd.heic' }])
    await library.keepRecords(next!)
    expect(sent).toEqual([{ photos: [mine], gone: { photos: [] } }])
  })
  it('does not bring back a photo that was removed here a moment ago', async () => {
    const { library, sent, hasNow } = standIn([a, b])
    await library.loadRecords()
    hasNow({ revision: 2, photos: [{ ...a, title: 'Theirs' }, b] })
    const next = await library.news(() => [a])
    expect(next).toEqual([{ ...a, title: 'Theirs' }])
    await library.keepRecords(next!)
    expect(sent).toEqual([{ photos: [], gone: { photos: ['b'] } }])
  })
  it('tells what the server has of a photo that two devices changed', async () => {
    const { library, keepsTheirs } = standIn([a])
    await library.loadRecords()
    const both = { ...a, title: 'Both' }
    keepsTheirs([both])
    expect(await library.keepRecords([{ ...a, title: 'Mine' }])).toEqual([both])
  })
})

describe('joining a server', () => {
  it('reads an address however it is typed, and only a secure one unless it is on this computer', () => {
    expect(serverAddress(' photos.example.org ')).toBe('https://photos.example.org')
    expect(serverAddress('https://photos.example.org/dev/indoor-maps?view=photos')).toBe('https://photos.example.org')
    expect(serverAddress('http://localhost:8080')).toBe('http://localhost:8080')
    for (const no of ['', '  ', 'http://photos.example.org', 'https://a:b@photos.example.org', 'not an address'])
      expect(serverAddress(no), no).toBeUndefined()
  })
  it('joins only a photo server', async () => {
    const answers = (body: string) => (async () => new Response(body)) as unknown as typeof fetch
    const about = '{"service":"pgmaps-photo-library","projects":[{"name":"unbc","photos":7}]}'
    expect(await findServer('https://photos.example.org', answers(about))).toBe(7)
    for (const other of ['<html></html>', '{}'])
      await expect(findServer('https://photos.example.org', answers(other))).rejects.toThrow('No photo server')
  })
})

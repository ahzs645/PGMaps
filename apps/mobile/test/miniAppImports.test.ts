import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { storedZipParts } from '@/lib/storedZip'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Directory, File, storage } from './fileSystem'
import { incomingLink, nextIncoming } from '../src/navigation/inbox'
import { searchMiniMap } from '@/lib/mapApps/miniMapIndex'
import { MAX_MINI_APP_BYTES } from '@/lib/mapApps/miniApp'
import { matchingMiniMaps } from '../src/miniapps/catalogue'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'

const fixture = readFileSync(new URL('../../../tests/fixtures/example.pgmaps.zip', import.meta.url))
const url = 'https://example.org/map.zip?district=A&version=2'
const drive = 'https://drive.google.com/file/d/test_copy-123/view?usp=sharing'
const direct = 'https://drive.usercontent.google.com/download?id=test_copy-123&export=download'
const page = (html: string) => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
const get = vi.fn()
const config = vi.hoisted(() => ({ hostUri: '192.168.1.23:8081' }))
vi.mock('expo-constants', () => ({ default: { expoConfig: config } }))
vi.mock('expo-crypto', () => import('node:crypto'))
vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: storage, cache: storage } }))
vi.mock('expo/fetch', () => ({ fetch: get }))
vi.mock('../src/native/documents', () => ({
  readDocument: (_kind: string, read: (file: File) => unknown) => read(new File(storage, 'picked.zip')),
}))

afterEach(() => {
  config.hostUri = '192.168.1.23:8081'
  vi.unstubAllGlobals()
  get.mockReset()
  rmSync(storage, { recursive: true, force: true })
})

it('accepts a shared HTTPS import request and restricts HTTP to a local development build', () => {
  const link = (s: string) => incomingLink('pgmaps-field-dev://mini-map?url=' + encodeURIComponent(s))
  expect(link(url)).toEqual({ kind: 'mini-app', url })
  const path = 'pgmaps-field-dev://mini-map?url=' + encodeURIComponent(url)
  expect(incomingLink(path + '&id=bc-offline-trailforks')).toEqual({
    kind: 'mini-app',
    url,
    packageId: 'bc-offline-trailforks',
  })
  expect(incomingLink(path + '&id=../other')).toBeUndefined()
  const other = incomingLink('pgmaps-field://map/food')!
  const shared = incomingLink(path)!
  const queue = [other, shared]
  expect(nextIncoming(queue, false, false)).toBeUndefined()
  expect(nextIncoming(queue, 'mini-map', false)).toBe(shared)
  expect(nextIncoming(queue, true, false)).toBe(other)
  expect(incomingLink(path + '&id=other&id=another')).toBeUndefined()
  expect(incomingLink('pgmaps-field://mini-app?url=' + encodeURIComponent(url))).toEqual(link(url))
  expect(link('file:///Documents/app.zip')).toBeUndefined()
  expect(link('http://127.0.0.1:3010/map.zip')).toBeUndefined()
  expect(link('https://abc:password@example.org/file')).toBeUndefined()
  expect(incomingLink('pgmaps-field://mini-app?url=%')).toBeUndefined()
  vi.stubGlobal('__DEV__', true)
  expect(link('http://127.0.0.1:3010/map.zip')?.kind).toBe('mini-app')
  expect(link('http://example.org/file')).toBeUndefined()
  expect(get).not.toHaveBeenCalled()
})

it('validates Drive file links before prompting without fetching them', () => {
  const link = (s: string) => incomingLink('pgmaps-field://mini-map?url=' + encodeURIComponent(s))
  expect(link(drive)).toEqual({ kind: 'mini-app', url: drive })
  expect(link('https://drive.google.com/drive/folders/test_copy-123')).toBeUndefined()
  expect(link('https://drive.google.com/open?id=bad%26confirm%3Dt')).toBeUndefined()
  expect(link(drive + '&resourcekey=bad%26confirm%3Dt')).toBeUndefined()
  expect(get).not.toHaveBeenCalled()
})

it('streams a Drive ZIP through the same saved-map review as a direct download', async () => {
  const { importMiniApp, savedMiniApps } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const review = vi.fn()
  const transfer = { signal: new AbortController().signal, progress: vi.fn(), review }
  const options = { signal: transfer.signal, redirect: 'error', credentials: 'omit' }
  get.mockResolvedValueOnce(new Response(new Uint8Array(fixture)))
  const first = (await importMiniApp(drive, transfer))!
  expect(first.manifest.id).toBe('trail-sample')
  expect(get).toHaveBeenCalledExactlyOnceWith(direct + '&confirm=t', options)
  get.mockResolvedValueOnce(new Response(new Uint8Array(fixture)))
  review.mockResolvedValueOnce({ action: 'open', key: first.key })
  expect(await importMiniApp(url, { ...transfer, expectedId: 'trail-sample' })).toEqual(first)
  expect(get).toHaveBeenNthCalledWith(2, url, options)
  expect(review.mock.calls[0][1][0].status).toBe('identical')
  expect(await savedMiniApps()).toEqual([first])
})

it('rejects restricted Drive links, intermediate pages and cancelled imports without saving a copy', async () => {
  const { importMiniApp } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const controller = new AbortController()
  const transfer = { signal: controller.signal, progress: vi.fn() }
  for (const response of [new Response('', { status: 403 }), page('Sign in'), page('Download quota exceeded')]) {
    get.mockResolvedValueOnce(response)
    await expect(importMiniApp(drive, transfer)).rejects.toThrow(/Google Drive/)
  }
  controller.abort()
  await expect(importMiniApp(drive, transfer)).rejects.toThrow(/cancelled/)
  expect(get).toHaveBeenCalledTimes(3)
  expect(readdirSync(storage)).toEqual([])
})

it('opens a LAN map only from the connected development Mac and rechecks it before download', async () => {
  const { importMiniApp } = await import('../src/miniapps/files')
  const local = 'http://192.168.1.23:18986/maps/bc.pgmaps.zip'
  const link = (s: string) => incomingLink('pgmaps-field-dev://mini-map?url=' + encodeURIComponent(s))
  const transfer = { signal: new AbortController().signal, progress: vi.fn() }
  vi.stubGlobal('__DEV__', false)
  expect(link(local)).toBeUndefined()
  await expect(importMiniApp(local, transfer)).rejects.toThrow(/HTTPS/)
  vi.stubGlobal('__DEV__', true)
  expect(link(local)).toEqual({ kind: 'mini-app', url: local })
  for (const other of ['192.168.1.24', '192.168.1.23.example.org', 'user@192.168.1.23', '192.168.1.23@evil.org'])
    expect(link(local.replace('192.168.1.23', other))).toBeUndefined()
  expect(link(local.replace('18986', '8081'))).toBeUndefined()
  expect(link(local.replace('bc.pgmaps.zip', 'status'))).toBeUndefined()
  config.hostUri = '203.0.113.1:8081'
  expect(link(local.replace('192.168.1.23', '203.0.113.1'))).toBeUndefined()
  await expect(importMiniApp(local, transfer)).rejects.toThrow(/HTTPS/)
  expect(get).not.toHaveBeenCalled()
  config.hostUri = '192.168.1.23:8081'
  new Directory(storage, '.').create()
  get.mockResolvedValueOnce(new Response(new Uint8Array(fixture)))
  expect(await importMiniApp(local, transfer)).toBeDefined()
  expect(get).toHaveBeenCalledWith(local, { signal: transfer.signal, redirect: 'error', credentials: 'omit' })
})

it('rejects a shared ZIP with a different package ID before saving it or offering replacement', async () => {
  vi.stubGlobal('__DEV__', false)
  const { importMiniApp, savedMiniApps } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const review = vi.fn()
  const transfer = { signal: new AbortController().signal, progress: vi.fn(), review }
  get.mockResolvedValueOnce(new Response(new Uint8Array(fixture)))
  await expect(importMiniApp(url, { ...transfer, expectedId: 'another-map' })).rejects.toThrow(/does not match/)
  expect(await savedMiniApps()).toEqual([])
  expect(review).not.toHaveBeenCalled()
  get.mockResolvedValueOnce(new Response(new Uint8Array(fixture)))
  expect((await importMiniApp(url, { ...transfer, expectedId: 'trail-sample' }))?.manifest.id).toBe('trail-sample')
})

it('keeps only a known built-in map or a local copy identifier as the launch preference', () => {
  const saved = (defaultMap: unknown) => parseAppState(JSON.stringify({ ...EMPTY_STATE, defaultMap })).defaultMap
  expect(saved('food')).toBe('food')
  expect(saved('explorer')).toBe('explorer')
  expect(saved('unknown')).toBeUndefined()
  expect(saved({ mini: '../file' })).toBeUndefined()
  expect(saved({ mini: url })).toBeUndefined()
  expect(saved(null)).toBeUndefined()
  const mini = '65603588-09a2-4350-8242-aa881920ab32'
  expect(saved({ mini, url })).toEqual({ mini })
})

it('imports the picked ZIP, keeps its original untouched, and reopens and removes a local copy', async () => {
  const { importMiniApp, savedMiniApps, removeMiniApp } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const original = join(storage, 'picked.zip')
  writeFileSync(original, fixture)
  const saved = await importMiniApp(undefined, { signal: new AbortController().signal, progress: vi.fn() })
  expect(saved?.manifest.id).toBe('trail-sample')
  const home = { mini: saved!.key }
  expect(parseAppState(serializeAppState({ ...EMPTY_STATE, defaultMap: home })).defaultMap).toEqual(home)
  for (const search of ['', 'SAMPLE', 'local testing', 'cycling', 'cycling sample', 'mini maps']) {
    expect(matchingMiniMaps([saved!], search)).toEqual([saved])
  }
  expect(matchingMiniMaps([saved!], 'stops')).toEqual([])
  expect(readFileSync(saved!.uri).subarray(0, 7).toString()).toBe('PMTiles')
  expect(get).not.toHaveBeenCalled()
  expect(await savedMiniApps()).toEqual([saved])
  expect(() => removeMiniApp('../')).toThrow()
  removeMiniApp(saved!.key)
  expect(await savedMiniApps()).toEqual([])
  expect(readFileSync(original)).toEqual(fixture)
})

function revision(n: number, source = fixture) {
  const entries = unzipSync(source)
  const manifest = JSON.parse(strFromU8(entries['manifest.json']))
  entries['manifest.json'] = strToU8(JSON.stringify({ ...manifest, revision: n }))
  return Buffer.concat(storedZipParts(entries, MAX_MINI_APP_BYTES, 'Too large'))
}

it('checks the picked ZIP against downloaded copies before replacing only the selected copy', async () => {
  vi.stubGlobal('__DEV__', false)
  const { importMiniApp, savedMiniApps, removeMiniApp, readMiniMapIndex } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const original = join(storage, 'picked.zip')
  const review = vi.fn()
  const transfer = { signal: new AbortController().signal, progress: vi.fn(), review }
  const pick = () => importMiniApp(undefined, transfer)
  writeFileSync(original, fixture)
  const first = (await pick())!
  expect(review).not.toHaveBeenCalled()
  review.mockResolvedValueOnce({ action: 'open', key: first.key })
  expect(await pick()).toEqual(first)
  expect(review.mock.calls[0][1][0].status).toBe('identical')
  writeFileSync(original, revision(1))
  review.mockImplementationOnce(async () => {
    expect(await savedMiniApps()).toEqual([first])
    return { action: 'update', key: first.key }
  })
  const numbered = (await pick())!
  expect(review.mock.calls[1][1][0].status).toBe('numbered')
  expect(numbered.key).toBe(first.key)
  writeFileSync(original, fixture)
  review.mockResolvedValueOnce({ action: 'open', key: first.key })
  expect(await pick()).toEqual(numbered)
  expect(review.mock.calls[2][1][0].status).toBe('identical')
  writeFileSync(original, revision(2))
  review.mockResolvedValueOnce({ action: 'both' })
  const second = (await pick())!
  expect(review.mock.calls[3][1][0].status).toBe('newer')
  expect(first.key).not.toBe(second.key)
  const indexed = readFileSync(new URL('../../../tests/fixtures/indexed.pgmaps.zip', import.meta.url))
  get.mockResolvedValueOnce(new Response(new Uint8Array(revision(3, indexed))))
  review.mockResolvedValueOnce({ action: 'update', key: second.key })
  const updated = (await importMiniApp(url, transfer))!
  expect(review.mock.calls[4][1]).toContainEqual(expect.objectContaining({ key: second.key, status: 'newer' }))
  expect(updated.key).toBe(second.key)
  expect(updated.uri).not.toBe(second.uri)
  expect(updated.manifest.revision).toBe(3)
  expect(updated.previous).toMatchObject({ generation: 0, revision: 2 })
  const copies = await savedMiniApps()
  expect(copies).toHaveLength(2)
  expect(copies).toContainEqual(numbered)
  expect(copies).toContainEqual(updated)
  expect(await readMiniMapIndex(updated)).toHaveLength(2)
  review.mockResolvedValueOnce({ action: 'update', key: second.key })
  await expect(pick()).rejects.toThrow(/cannot be replaced/)
  expect(await savedMiniApps()).toEqual(copies)
  writeFileSync(original, revision(4, indexed))
  review.mockResolvedValueOnce({ action: 'update', key: second.key })
  const latest = (await pick())!
  expect(latest.key).toBe(second.key)
  expect(await readMiniMapIndex(latest)).toHaveLength(2)
  expect(get).toHaveBeenCalledTimes(1)
  // Only one replaced copy is kept: the update before last is gone.
  expect(() => readFileSync(second.uri)).toThrow()
  expect(readFileSync(updated.uri).length).toBeGreaterThan(0)
  removeMiniApp(second.key)
  expect(await savedMiniApps()).toEqual([numbered])
  expect(readFileSync(original)).toEqual(revision(4, indexed))
})

it('goes back to the version an update replaced, by hand or when the update is broken', async () => {
  const { importMiniApp, savedMiniApps, restorePrevious, removePrevious } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const original = join(storage, 'picked.zip')
  const review = vi.fn()
  const pick = (n: number, key?: string) => {
    writeFileSync(original, revision(n))
    if (key) review.mockResolvedValueOnce({ action: 'update', key })
    return importMiniApp(undefined, { signal: new AbortController().signal, progress: vi.fn(), review })
  }
  const first = (await pick(1))!
  const second = (await pick(2, first.key))!
  expect(await savedMiniApps()).toEqual([second])
  const back = await restorePrevious(second)
  expect(back.manifest.revision).toBe(1)
  expect(back.key).toBe(first.key)
  // Never an address a map may already hold tiles for.
  expect([first.uri, second.uri]).not.toContain(back.uri)
  expect(await savedMiniApps()).toEqual([back])
  await expect(restorePrevious(back)).rejects.toThrow(/no longer/)

  const third = (await pick(3, back.key))!
  writeFileSync(third.uri, 'cut')
  const [fallback] = await savedMiniApps()
  expect(fallback).toEqual(back)
  const fourth = (await pick(4, back.key))!
  expect(fourth.previous?.revision).toBe(1)
  expect(() => readFileSync(third.uri)).toThrow()
  removePrevious(fourth)
  const [alone] = await savedMiniApps()
  expect(alone).toMatchObject({ generation: fourth.generation })
  expect(alone).not.toHaveProperty('previous')
})

it('keeps the prior map intact after cancellation or a failed replacement move', async () => {
  const { importMiniApp, savedMiniApps } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const original = join(storage, 'picked.zip')
  const controller = new AbortController()
  const review = vi.fn()
  const pick = () => importMiniApp(undefined, { signal: controller.signal, progress: vi.fn(), review })
  writeFileSync(original, revision(1))
  const first = (await pick())!
  writeFileSync(original, revision(2))
  const move = vi.spyOn(Directory.prototype, 'move').mockRejectedValueOnce(Error('Disk full'))
  review.mockResolvedValueOnce({ action: 'update', key: first.key })
  await expect(pick()).rejects.toThrow('Disk full')
  move.mockRestore()
  expect(await savedMiniApps()).toEqual([first])
  review.mockImplementationOnce(() => {
    controller.abort()
    return { action: 'update', key: first.key }
  })
  await expect(pick()).rejects.toThrow(/cancelled/)
  expect(readdirSync(join(storage, 'mini-apps'))).toEqual([first.key])
  expect(await savedMiniApps()).toEqual([first])
})

it('downloads without credentials, removes temporary data and discards invalid and cancelled imports', async () => {
  vi.stubGlobal('__DEV__', false)
  const { importMiniApp, savedMiniApps } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const controller = new AbortController()
  const transfer = { signal: controller.signal, progress: vi.fn() }
  get.mockResolvedValueOnce(new Response(new Uint8Array(fixture)))
  const saved = await importMiniApp(url, transfer)
  expect(get).toHaveBeenCalledWith(url, { signal: controller.signal, redirect: 'error', credentials: 'omit' })
  get.mockResolvedValueOnce(new Response('', { headers: { 'Content-Length': String(MAX_MINI_APP_BYTES + 1) } }))
  await expect(importMiniApp(url, transfer)).rejects.toThrow(/limit/)
  const damaged = new Uint8Array(fixture)
  damaged[fixture.lastIndexOf('PK\x01\x02') - 60] ^= 1
  get.mockResolvedValueOnce(new Response(damaged))
  await expect(importMiniApp(url, transfer)).rejects.toThrow()
  get.mockResolvedValueOnce(new Response(new Uint8Array(fixture)))
  await expect(importMiniApp(url, { ...transfer, progress: () => controller.abort() })).rejects.toThrow(/cancelled/)
  expect(readdirSync(storage)).toEqual(['mini-apps'])
  expect(readdirSync(join(storage, 'mini-apps'))).toEqual([saved?.key])
  expect(await savedMiniApps()).toEqual([saved])
})

it('reconstructs hiking colours from an installed map without changing its saved listing or making a request', async () => {
  const { importMiniApp, savedMiniApps, readSavedHiking } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  writeFileSync(
    join(storage, 'picked.zip'),
    readFileSync(new URL('../../../tests/fixtures/trail.pgmaps.zip', import.meta.url)),
  )
  const saved = await importMiniApp(undefined, { signal: new AbortController().signal, progress: vi.fn() })
  const [copy] = await savedMiniApps()
  expect(copy).toEqual(saved)
  if ('issue' in copy || !saved) throw Error('Missing saved map')
  const groups = await readSavedHiking(copy)
  expect(groups?.get('paths')?.get('#15834F')).toEqual([1])
  expect(await readSavedHiking(saved)).toEqual(groups)
  expect(get).not.toHaveBeenCalled()
})

it('installs the feature index with the tiles and searches a reopened map without a network', async () => {
  const { importMiniApp, savedMiniApps, readMiniMapIndex, removeMiniApp } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const indexed = readFileSync(new URL('../../../tests/fixtures/indexed.pgmaps.zip', import.meta.url))
  writeFileSync(join(storage, 'picked.zip'), indexed)
  const result = await importMiniApp(undefined, { signal: new AbortController().signal, progress: vi.fn() })
  const [copy] = await savedMiniApps()
  expect(copy).toEqual(result)
  if ('issue' in copy) throw Error(copy.issue)
  const rows = await readMiniMapIndex(copy)
  expect(rows).toHaveLength(2)
  expect(searchMiniMap(rows!, 'loop biking intermediate')[0]).toMatchObject({
    id: 2,
    layer: 'bikes',
    name: 'Loop Trail',
    lengthM: 6123,
  })
  expect(get).not.toHaveBeenCalled()
  removeMiniApp(copy.key)
  expect(await savedMiniApps()).toEqual([])
})

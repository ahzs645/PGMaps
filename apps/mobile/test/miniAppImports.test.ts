import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Directory, File, storage } from './fileSystem'
import { incomingLink } from '../src/navigation/inbox'
import { searchMiniMap } from '@/lib/mapApps/miniMapIndex'
import { MAX_MINI_APP_BYTES } from '@/lib/mapApps/miniApp'
import { matchingMiniMaps } from '../src/miniapps/catalogue'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'

const fixture = readFileSync(new URL('../../../tests/fixtures/example.pgmaps.zip', import.meta.url))
const url = 'https://example.org/map.zip?district=A&version=2'
const get = vi.fn()
vi.mock('expo-crypto', () => import('node:crypto'))
vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: storage, cache: storage } }))
vi.mock('expo/fetch', () => ({ fetch: get }))
vi.mock('../src/native/documents', () => ({
  readDocument: (_kind: string, read: (file: File) => unknown) => read(new File(storage, 'picked.zip')),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  get.mockReset()
  rmSync(storage, { recursive: true, force: true })
})

it('accepts a shared HTTPS download form and restricts HTTP to a local development build', () => {
  const link = (s: string) => incomingLink('pgmaps-field-dev://mini-map?url=' + encodeURIComponent(s))
  expect(link(url)).toEqual({ kind: 'mini-app', url })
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

it('removes just the chosen copy when the same Mini map was imported twice', async () => {
  const { importMiniApp, savedMiniApps, removeMiniApp } = await import('../src/miniapps/files')
  new Directory(storage, '.').create()
  const original = join(storage, 'picked.zip')
  writeFileSync(original, fixture)
  const pick = () => importMiniApp(undefined, { signal: new AbortController().signal, progress: vi.fn() })
  const first = await pick()
  const second = await pick()
  expect(first!.manifest.id).toBe(second!.manifest.id)
  expect(first!.key).not.toBe(second!.key)
  removeMiniApp(second!.key)
  expect(await savedMiniApps()).toEqual([first])
  expect(readFileSync(original)).toEqual(fixture)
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

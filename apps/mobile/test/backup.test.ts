import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { File as PhoneFile } from 'expo-file-system'
import { memoryBackend, createLibraryStore } from '@/lib/library/store'
import { createEmptyPlan } from '@/maps/outdoors/planModel'
import { EMPTY_STATE, type AppState } from '../src/storage/state'
import { Directory, File, storage } from './fileSystem'

vi.mock('expo-crypto', () => import('./phoneCrypto'))
vi.mock('expo-file-system', () => ({ Directory, File, FileMode: {}, Paths: { document: storage, cache: storage } }))
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }))
const phone = vi.hoisted(() => ({ library: undefined as unknown }))
vi.mock('../src/library/fieldLibrary', () => ({ fieldLibrary: () => phone.library }))

afterEach(() => rmSync(storage, { recursive: true, force: true }))

let clock = 0
const library = () =>
  createLibraryStore(memoryBackend(), { now: () => new Date(Date.UTC(2026, 11, 1, 0, clock++)).toISOString() })
const photos = join(storage, 'field-review', 'photos')
const observation = (id: string, photo?: string) =>
  ({
    id,
    title: 'Sign',
    note: 'Bear sign',
    coordinate: [-122.8, 53.9],
    recordedAt: '2026-12-01T00:00:00.000Z',
    source: 'gps',
    issueId: null,
    checkId: null,
    ...(photo ? { photo } : {}),
  }) as unknown as AppState['observations'][number]

it('moves what a person made to another phone, and never overwrites or removes what is there', async () => {
  const { makeBackup, restoreBackup } = await import('../src/storage/backup')
  mkdirSync(photos, { recursive: true })
  const image = Buffer.alloc(1_600_000, 7)
  writeFileSync(join(photos, 'a.jpg'), image)
  const store = library()
  phone.library = store
  const [{ item }] = await store.save([
    { kind: 'waypoint', title: 'Spring', geometry: { type: 'Point', coordinates: [-122.7, 53.9] } },
  ])
  await store.checkIn(item.id, 'cold')
  const plan = { ...createEmptyPlan(), name: 'Autumn' }
  const state: AppState = {
    ...EMPTY_STATE,
    observations: [observation('a', 'a.jpg'), observation('b', 'gone.jpg')],
    outdoorsPlan: plan,
    mapList: true,
  }
  const made = await makeBackup(state, vi.fn())
  expect(made).toMatchObject({ photos: 1, missing: 1 })
  expect(readFileSync(made.uri).includes('Bear sign')).toBe(false)

  // A new phone, with one note of its own.
  rmSync(photos, { recursive: true })
  const fresh = library()
  phone.library = fresh
  let here: AppState = { ...EMPTY_STATE, observations: [observation('mine')] }
  const update = async (edit: (s: AppState) => AppState) => void (here = edit(here))
  const file = new File(storage, made.uri.slice(storage.length)) as unknown as PhoneFile
  await expect(restoreBackup(file, 'A'.repeat(26), update, vi.fn())).rejects.toThrow(/does not open/)
  expect(here.observations).toHaveLength(1)

  // Cut off after the photo: nothing is applied, and the photo does not stay behind.
  const cut = join(storage, 'cut')
  writeFileSync(cut, readFileSync(made.uri).subarray(0, -40))
  await expect(
    restoreBackup(new File(storage, 'cut') as unknown as PhoneFile, made.code, update, vi.fn()),
  ).rejects.toThrow(/damaged/)
  expect(here.observations).toHaveLength(1)
  expect(existsSync(join(photos, 'a.jpg'))).toBe(false)

  const result = await restoreBackup(file, made.code, update, vi.fn())
  expect(result).toMatchObject({ notes: 2, photos: 1, items: 1, plan: 'restored' })
  expect(here.observations.map((o) => o.id)).toEqual(['mine', 'a', 'b'])
  expect(here.outdoorsPlan?.name).toBe('Autumn')
  // The other phone's display settings are its own.
  expect(here.mapList).toBeUndefined()
  expect(readFileSync(join(photos, 'a.jpg')).equals(image)).toBe(true)
  expect((await fresh.list())[0]).toMatchObject({ title: 'Spring', visits: [{ note: 'cold' }] })

  // Restored again after edits: this phone's copies stay, a deleted place returns.
  here = { ...here, outdoorsPlan: { ...plan, name: 'Winter' } }
  await fresh.update(item.id, { title: 'Good spring' })
  expect(await restoreBackup(file, made.code, update, vi.fn())).toMatchObject({ notes: 0, items: 0, plan: 'kept' })
  expect((await fresh.list())[0].title).toBe('Good spring')
  expect(here.outdoorsPlan?.name).toBe('Winter')
  await fresh.delete([item.id])
  expect(await restoreBackup(file, made.code, update, vi.fn())).toMatchObject({ items: 1 })
  expect(await fresh.list()).toHaveLength(1)
})

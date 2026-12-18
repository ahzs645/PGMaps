import { randomUUID, webcrypto } from 'node:crypto'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { Directory, File, storage } from './fileSystem'
import { ridePackage } from '../src/ski/catalogue'

const get = vi.fn(async (url: string) => {
  const path = new URL(url).pathname.split('/public/hills/')[1]
  return new Response(
    new Uint8Array(readFileSync(new URL('../../../vendor/hart-ski-hill/public/hills/' + path, import.meta.url))),
  )
})
vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: storage, cache: storage } }))
vi.mock('expo/fetch', () => ({ fetch: get }))
vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digest: webcrypto.subtle.digest.bind(webcrypto.subtle),
  randomUUID,
}))
afterAll(() => rmSync(storage, { recursive: true, force: true }))

it('only publishes complete hills, reopens offline and removes each download independently', async () => {
  const { saveRide, savedRides } = await import('../src/ski/storage')
  const cancel = new AbortController()
  await expect(saveRide('hart', cancel.signal, () => cancel.abort())).rejects.toThrow('Cancelled')
  expect(savedRides()).toEqual([])
  expect(readdirSync(storage)).toEqual([])
  for (const id of ['hart', 'revelstoke'] as const) {
    await saveRide(id, new AbortController().signal, () => {
      expect(savedRides().some((h) => h.id === id)).toBe(false)
    })
  }
  vi.resetModules()
  get.mockClear().mockImplementation(async () => {
    throw Error('Offline')
  })
  const disk = await import('../src/ski/storage')
  expect(
    disk
      .savedRides()
      .map((h) => h.id)
      .sort(),
  ).toEqual(['hart', 'revelstoke'])
  disk.removeRide('revelstoke')
  const hart = ridePackage('hart')
  expect(disk.savedRides()).toEqual([hart])
  const name = hart.files[0].name
  const path = join(storage, 'ski-hills', 'hart-' + hart.revision, name)
  const file = readFileSync(path)
  expect(await disk.readRideFile('hart', name)).toBe(file.toString('base64'))
  await expect(disk.readRideFile('hart', '../' + name)).rejects.toThrow('Unknown hill file')
  file[0] ^= 1
  writeFileSync(path, file)
  await expect(disk.readRideFile('hart', name)).rejects.toThrow('Invalid')
  rmSync(path)
  expect(disk.savedRides()).toEqual([])
  disk.removeRide('hart')
  expect(get).not.toHaveBeenCalled()
})

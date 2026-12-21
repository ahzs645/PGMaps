import { randomUUID, webcrypto } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Directory, File, storage } from './fileSystem'
import { hills, ridePackage } from '../src/ski/catalogue'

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
beforeEach(() => {
  mkdirSync(storage, { recursive: true })
  get.mockReset()
})
afterEach(() => rmSync(storage, { recursive: true, force: true }))

it.each(hills)('starts $name online without publishing a download', async ({ id, ride }) => {
  const { openRideFiles, savedRides, removeRide } = await import('../src/ski/storage')
  const { loadRide } = await import('../src/ski/loadRide')
  const { signal } = new AbortController()
  const { pack, read, save } = openRideFiles(id)
  const { hill } = await loadRide(id, null, (name) => read(name, 'online', signal), signal)
  expect(hill.meta.id).toBe(ride.package)
  expect(get.mock.calls).toEqual(pack.files.map((file) => [pack.base + file.name, { signal }]))
  expect(savedRides()).toEqual([])
  expect(readdirSync(storage)).toEqual([])
  get.mockClear().mockRejectedValue(Error('Offline'))
  for (const file of pack.files) await read(file.name, 'online', signal)
  expect(savedRides()).toEqual([])
  await save(signal, () => {})
  expect(savedRides()).toEqual([pack])
  expect(get).not.toHaveBeenCalled()
  removeRide(id)
  await expect(openRideFiles(id).read('hill.json', 'online', signal)).rejects.toThrow('Offline')
})

it('rejects unknown, corrupt, unavailable and cancelled reads before they reach the simulator', async () => {
  const { openRideFiles } = await import('../src/ski/storage')
  const files = openRideFiles('hart')
  const controller = new AbortController()
  const read = (name = 'hill.json') => files.read(name, 'online', controller.signal)
  await expect(read('../hill.json')).rejects.toThrow('Unknown hill file')
  expect(get).not.toHaveBeenCalled()
  get.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await expect(read()).rejects.toThrow('503')
  const length = ridePackage('hart').files.find((file) => file.name === 'hill.json')!.bytes
  get.mockResolvedValueOnce(new Response(new Uint8Array(length)))
  await expect(read()).rejects.toThrow('Invalid')
  const pending = read()
  controller.abort()
  await expect(pending).rejects.toThrow('Cancelled')
  await expect(read()).rejects.toThrow('Cancelled')
  expect(get).toHaveBeenCalledTimes(3)
  expect(readdirSync(storage)).toEqual([])
})

it('only publishes complete hills, reopens offline and removes each download independently', async () => {
  const { openRideFiles, savedRides } = await import('../src/ski/storage')
  const cancel = new AbortController()
  await expect(openRideFiles('hart').save(cancel.signal, () => cancel.abort())).rejects.toThrow('Cancelled')
  expect(savedRides()).toEqual([])
  expect(readdirSync(storage)).toEqual([])
  for (const id of ['hart', 'revelstoke'] as const) {
    await openRideFiles(id).save(new AbortController().signal, () => {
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
  const files = disk.openRideFiles('hart')
  const read = (name: string) => files.read(name, 'saved', new AbortController().signal)
  expect(await read(name)).toBe(file.toString('base64'))
  await expect(read('../' + name)).rejects.toThrow('Unknown hill file')
  file[0] ^= 1
  writeFileSync(path, file)
  await expect(read(name)).rejects.toThrow('Invalid')
  rmSync(path)
  expect(disk.savedRides()).toEqual([])
  disk.removeRide('hart')
  expect(get).not.toHaveBeenCalled()
})

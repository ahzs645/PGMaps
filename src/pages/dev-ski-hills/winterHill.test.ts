import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadHill, type Hill } from '@hart-ski-hill'
import { hillItems, type SkiHill } from './skiHill'
import { rideStart } from './joinWinterHill'
import { joinWinterHill, loadWinterHill, packageFile, readRidePackage } from './winterHill'

const PACKAGE = path.resolve('vendor/hart-ski-hill/public/hills/hart-highlands')
const hart = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/hart.json', 'utf8')) as SkiHill
const items = hillItems(hart, 'Hart Ski Hill')

let hill: Hill
beforeAll(async () => {
  vi.stubGlobal('fetch', async (file: string) => new Response(new Uint8Array(readFileSync(path.join(PACKAGE, file)))))
  hill = await loadHill((file) => file)
  vi.unstubAllGlobals()
})
afterEach(() => vi.unstubAllGlobals())

it('shares the early package request with the ride and allows a retry after failure', async () => {
  const read = vi.fn(async (file: string) => {
    const name = path.basename(new URL(file, 'https://example.com').pathname)
    return new Response(new Uint8Array(readFileSync(path.join(PACKAGE, name))))
  })
  vi.stubGlobal('fetch', read)
  read.mockRejectedValueOnce(new Error('offline'))
  await expect(readRidePackage('hart-highlands')).rejects.toThrow('offline')
  const next = readRidePackage('hart-highlands')
  const winter = await loadWinterHill(items, 'hart-highlands')
  expect(winter.hill).toBe(await next)
  expect(readRidePackage('hart-highlands')).toBe(next)
  expect(read.mock.calls.filter(([url]) => url.includes('hill.json'))).toHaveLength(2)
})

describe('the drawn hill and the page’s list', () => {
  it('joins every run and lift both ways, under one name', () => {
    const winter = joinWinterHill(hill, items)
    const listed = items.filter((item) => item.type === 'run' || item.type === 'lift')
    expect(listed).toHaveLength(15)
    for (const item of listed) {
      const [id, ...more] = winter.drawn(item.id)
      expect(more).toEqual([])
      expect(winter.itemOf(id)).toBe(item.id)
      expect([...hill.runs, ...hill.lifts].find((f) => f.id === id)?.displayName).toBe(item.title)
    }
    expect(winter.itemOf('run-1')).toBeNull()
    expect(winter.drawn('boundary')).toEqual([])
  })

  it('stands the lamp posts read off the photo on the ride’s ground, each near a run or a lift', () => {
    const ride = joinWinterHill({ ...hill }, items, hart.floodlights).hill
    expect(ride.lampPosts).toHaveLength(hart.floodlights!.posts.length)
    const lines = [...hill.runs, ...hill.lifts].flatMap((feature) => feature.local)
    for (const { x, z } of ride.lampPosts!) {
      expect(ride.terrain.contains(x, z, 0)).toBe(true)
      expect(Math.min(...lines.map((p) => Math.hypot(p.x - x, p.z - z)))).toBeLessThan(75)
    }
    expect(joinWinterHill({ ...hill }, items).hill.lampPosts).toBeUndefined()
  })

  it('gives unnamed runs names of their own', () => {
    const titles = items.map((item) => item.title)
    expect(new Set(titles).size).toBe(titles.length)
    expect(titles).toContain('Terrain Park')
    expect(titles).toContain('Easy run 6')
  })

  it('plans a way from the summit to the base, with places that can be told apart', () => {
    const { places, plan } = joinWinterHill(hill, items)
    expect(new Set(places.map((place) => place.label)).size).toBe(places.length)
    const route = plan(places[0].point, places[1].point)
    expect(route?.descentM).toBeGreaterThan(40)
    expect(route?.steps.some((step) => step.kind === 'run')).toBe(true)
  })
})

describe('where a ride starts', () => {
  it('starts at the bottom of a chosen lift, waiting to go up, and at the top of a chosen run', () => {
    const winter = joinWinterHill(hill, items)
    const lift = items.find((item) => item.type === 'lift')!
    const drawn = hill.lifts.find(({ id }) => id === winter.drawn(lift.id)[0])!
    expect(drawn.startElevation).toBeLessThan(drawn.endElevation)
    expect(rideStart(winter, lift.id)).toMatchObject({ liftId: drawn.id, start: drawn.local[0], label: lift.title })
    const run = rideStart(winter, items.find((item) => item.type === 'run')!.id)
    expect(run).toHaveProperty('runId')
    expect(run).not.toHaveProperty('liftId')
    expect(rideStart(winter, 'boundary')).toEqual({})
  })
})

describe('how a lift runs', () => {
  it('reaches the ride’s lifts from the map’s own list, with station outlines in the hill’s metres', async () => {
    const folder = path.resolve('vendor/hart-ski-hill/public/hills/revelstoke')
    vi.stubGlobal('fetch', async (file: string) => new Response(new Uint8Array(readFileSync(path.join(folder, file)))))
    const revelstoke = await loadHill((file) => file)
    const data = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/revelstoke.json', 'utf8')) as SkiHill
    const { lifts } = joinWinterHill(revelstoke, hillItems(data, 'Revelstoke')).hill
    const gondola = lifts.find((lift) => lift.name?.includes('Lower'))!
    expect(gondola).toMatchObject({ seats: 8, perHour: 2000, rideMinutes: 2.8 })
    const foot = gondola.local[0]
    const nearest = Math.min(...gondola.stations!.bottom!.map((p) => Math.hypot(p.x - foot.x, p.z - foot.z)))
    expect(nearest).toBeLessThan(40)
    // A lift mapped with no building is left to what is usual for its kind.
    expect(lifts.find((lift) => lift.name === 'Stellar')?.stations).toEqual({ bottom: undefined, top: undefined })
  })
})

describe('ride packages', () => {
  it('finds a file in the package a hill names, and says which package lacks one', () => {
    const files = {
      '/vendor/hart-ski-hill/public/hills/hart-highlands/hill.json': '/assets/hart-hill.json',
      '/vendor/hart-ski-hill/public/hills/other-hill/hill.json': '/assets/other-hill.json',
    }
    expect(packageFile(files, 'other-hill', 'hill.json')).toBe('/assets/other-hill.json')
    expect(packageFile(files, 'hart-highlands', 'hill.json')).toBe('/assets/hart-hill.json')
    expect(() => packageFile(files, 'other-hill', 'terrain.bin')).toThrow('other-hill has no file called terrain.bin')
  })
})

describe('a large hill’s package and the page’s list', () => {
  const folder = path.resolve('vendor/hart-ski-hill/public/hills/revelstoke')
  const revelstoke = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/revelstoke.json', 'utf8')) as SkiHill
  const list = hillItems(revelstoke, 'Revelstoke Mountain Resort')

  it('joins every run, in all its parts, and every lift', async () => {
    vi.stubGlobal('fetch', async (file: string) => new Response(new Uint8Array(readFileSync(path.join(folder, file)))))
    const large = await loadHill((file) => file)
    vi.unstubAllGlobals()
    const winter = joinWinterHill(large, list)
    for (const item of list.filter((entry) => entry.type === 'run')) {
      const parts = item.type === 'run' ? item.run.parts.length : 0
      const drawn = winter.drawn(item.id)
      expect(drawn, item.title).toHaveLength(parts)
      for (const id of drawn) expect(winter.itemOf(id)).toBe(item.id)
    }
    for (const item of list.filter((entry) => entry.type === 'lift'))
      expect(winter.drawn(item.id), item.title).toHaveLength(1)
    // A run the page splits into sections is one run in the package's list too, under one name.
    const split = list.find((entry) => entry.type === 'run' && entry.run.parts.length > 2)!
    const names = new Set(winter.drawn(split.id).map((id) => large.runs.find((r) => r.id === id)?.displayName))
    expect([...names]).toEqual([split.title])
  })
})

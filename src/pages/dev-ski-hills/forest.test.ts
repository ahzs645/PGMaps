import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { loadHill } from '@hart-ski-hill'
import { coverPixels, farToNear, mercatorX, mercatorY, readForest, shareShown } from './forest'
import { HILLS, SKI_MAPS } from './hills'
import type { SkiHill } from './skiHill'
import { WINTER } from './winterStyle'

const bytes = (id: string) => {
  const file = readFileSync(new URL(`./data/${id}-trees.bin`, import.meta.url))
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
}

describe.each(SKI_MAPS.map(({ id }) => id))('the trees of %s', (id) => {
  const forest = readForest(bytes(id))
  const hill = JSON.parse(readFileSync(new URL(`./data/${id}.json`, import.meta.url), 'utf8')) as SkiHill

  it('are trees, on ground as high as the hill', () => {
    const heights = hill.boundary.map((p) => p[2])
    expect(forest.count).toBeGreaterThan(10_000)
    for (let i = 0; i < forest.count; i += 97) {
      expect(forest.height[i]).toBeGreaterThan(1)
      expect(forest.height[i]).toBeLessThanOrEqual(51)
      expect(forest.foot[i]).toBeGreaterThan(Math.min(...heights) - 300)
      expect(forest.foot[i]).toBeLessThan(Math.max(...heights) + 500)
    }
  })

  it('leave every run but a glade clear', () => {
    const metre = 40_075_016.7 * Math.cos((hill.boundary[0][1] * Math.PI) / 180)
    const line = hill.runs
      .filter((run) => !run.gladed)
      .flatMap((run) => run.parts.flatMap((part) => part.line))
      .filter((_, i) => i % 9 === 0)
      .map(([lng, lat]) => [mercatorX(lng) - forest.origin[0], mercatorY(lat) - forest.origin[1]])
    let nearest = Infinity
    for (const [x, y] of line)
      for (let i = 0; i < forest.count; i++)
        nearest = Math.min(nearest, Math.hypot(forest.x[i] - x, forest.y[i] - y) * metre)
    expect(nearest).toBeGreaterThan(3)
  })

  it('lie with the hill inside the picture of the woods', () => {
    const [west, south, east, north] = forest.coverBox
    for (const [lng, lat] of hill.boundary) expect(lng > west && lng < east && lat > south && lat < north).toBe(true)
  })
})

// One detection: a hill with a ride draws the ride package's own trees on the map (`build_forest.py`), less
// those on its lifts, ungladed runs and houses.
describe.each(HILLS.flatMap((hill) => (hill.ride ? [[hill.id, hill.ride.package] as const] : [])))(
  'the map trees of %s',
  (id, ridePackage) => {
    it('are the ride’s trees, at the same places and heights', async () => {
      const folder = path.resolve('vendor/hart-ski-hill/public/hills', ridePackage)
      vi.stubGlobal(
        'fetch',
        async (file: string) => new Response(new Uint8Array(readFileSync(path.join(folder, file)))),
      )
      const hill = await loadHill((file) => file)
      vi.unstubAllGlobals()
      const forest = readForest(bytes(id))
      const metre = 40_075_016.7 * Math.cos((hill.meta.center.lat * Math.PI) / 180)
      // The ride's trees by the 1 m square they stand in, in the map's Web Mercator shares.
      const cells = new Map<string, { x: number; y: number; height: number }[]>()
      const key = (x: number, y: number) => `${Math.floor(x * metre)},${Math.floor(y * metre)}`
      for (const tree of hill.trees) {
        const { lon, lat } = hill.projection.toLngLat(tree.x, tree.z)
        const at = { x: mercatorX(lon) - forest.origin[0], y: mercatorY(lat) - forest.origin[1], height: tree.heightM }
        const list = cells.get(key(at.x, at.y)) ?? []
        list.push(at)
        cells.set(key(at.x, at.y), list)
      }
      let matched = 0
      for (let i = 0; i < forest.count; i++) {
        const [cx, cy] = [Math.floor(forest.x[i] * metre), Math.floor(forest.y[i] * metre)]
        const near = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => cells.get(`${cx + dx},${cy + dy}`) ?? []))
        const same = near.find(
          (tree) =>
            Math.hypot(tree.x - forest.x[i], tree.y - forest.y[i]) * metre < 0.5 &&
            Math.abs(tree.height - forest.height[i]) < 0.01,
        )
        if (same) matched++
      }
      expect(matched).toBe(forest.count)
      expect(forest.count).toBeLessThan(hill.trees.length)
    })
  },
)

it('refuses a file that is cut short', () => {
  expect(() => readForest(bytes('hart').slice(0, 1001))).toThrow(/cut short/)
})

describe('farToNear', () => {
  // Along the map: y 0 is north, 1 is south.
  const trees = { x: new Float32Array([0, 0, 0, 1]), y: new Float32Array([0.5, 0, 1, 0.5]) }

  it('puts the far side first, whichever way the map faces', () => {
    expect([...farToNear(trees, 3, 0)]).toEqual([1, 0, 2])
    expect([...farToNear(trees, 3, 180)]).toEqual([2, 0, 1])
    expect(farToNear(trees, 4, 90)[0]).toBe(3)
  })

  it('orders only the trees asked for', () => {
    expect([...farToNear(trees, 2, 0)]).toEqual([1, 0])
    expect([...farToNear(trees, 0, 0)]).toEqual([])
  })
})

it('draws every tree close up and fewer from afar', () => {
  const forest = { perSquareMetre: 0.0016 }
  expect(shareShown(forest, 0.5, 50)).toBe(1)
  const far = shareShown(forest, 7, 50)
  expect(far).toBeGreaterThan(0.05)
  expect(far).toBeLessThan(0.3)
  expect(shareShown({ perSquareMetre: 0 }, 7, 0)).toBe(1)
})

it('paints snow where there are no trees, woods where there are, and fades at the edge', () => {
  const size = 21
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255)
  const middle = (10 * size + 10) * 4
  pixels[middle] = 0
  coverPixels(pixels, size, size)
  const hex = [...pixels.slice(middle, middle + 3)].map((value) => value.toString(16).padStart(2, '0')).join('')
  expect(`#${hex}`).toBe(WINTER.snow)
  expect(pixels[middle + 4]).toBeLessThan(pixels[middle])
  expect(pixels[middle + 7]).toBe(255)
  expect(pixels[3]).toBe(0)
})

import type { Map as MapGL } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { dropTileSides, floorFade, floorReplaced, keepOnGround, keepPathsOnDeck } from './floorLayer'

describe('campus and room transitions', () => {
  it('keeps a prepared floor invisible and reverses mid-zoom without a jump', () => {
    let time = 0
    const floor = floorFade(() => time)
    time = 500
    expect(floor.opacity()).toBe(0)
    expect(floor.settled()).toBe(true)
    floor.setShown(true)
    time += 110
    expect(floor.opacity()).toBe(0.5)
    floor.setShown(false)
    expect(floor.opacity()).toBe(0.5)
    time += 55
    expect(floor.opacity()).toBe(0.25)
    floor.setShown(true)
    time += 165
    expect(floor.settled()).toBe(true)
    expect(floor.opacity()).toBe(1)
    floor.setShown(false)
    time += 110
    expect(floor.opacity()).toBe(0.5)
    floor.setShown(false)
    time += 110
    expect(floor.opacity()).toBe(0)
    expect(floor.settled()).toBe(true)
  })
  it('fades the floor before only once the new one covers it', () => {
    let time = 0
    const before = floorFade(() => time)
    before.setShown(true)
    time = 220
    const next = floorFade(() => time)
    next.setShown(true)
    time += 110
    expect(floorReplaced(next, before)).toBe(false)
    expect(before.opacity()).toBe(1)
    time += 110
    expect(floorReplaced(next, before)).toBe(false)
    time += 110
    // Never both part way: nothing under them shows through.
    expect([next.opacity(), before.opacity()]).toEqual([1, 0.5])
    expect(floorReplaced(next, before)).toBe(false)
    time += 110
    expect(floorReplaced(next, before)).toBe(true)
  })
})

describe('outdoor paths and the raised deck', () => {
  it('draws the main floor after the paths, whenever another line is added', () => {
    let order = ['roads', 'unbc-floor-14-0', 'unbc-floor-main-0', 'line-layer-a', 'closed-area']
    const heard = new Set<() => void>()
    const map = {
      getLayersOrder: () => order,
      moveLayer: (id: string) => void (order = [...order.filter((other) => other !== id), id]),
      on: (_: string, hear: () => void) => heard.add(hear),
      off: (_: string, hear: () => void) => heard.delete(hear),
    } as unknown as MapGL
    const stop = keepPathsOnDeck(map)
    const right = ['roads', 'unbc-floor-14-0', 'line-layer-a', 'closed-area', 'unbc-floor-main-0']
    expect(order).toEqual(right)
    for (const hear of heard) hear()
    expect(order).toEqual(right)
    order = [...order, 'line-layer-b']
    for (const hear of heard) hear()
    expect(order.slice(-2)).toEqual(['line-layer-b', 'unbc-floor-main-0'])
    stop()
    expect(heard.size).toBe(0)
  })
})

describe('the parking stalls', () => {
  it('stay under everything in 3D, whenever a line is added', () => {
    let order = ['roads', 'model', 'unbc-floor-main-0', 'stalls', 'path']
    const heard = new Set<() => void>()
    const map = {
      getLayersOrder: () => order,
      getLayer: (id: string) =>
        id === 'model' || id.startsWith('unbc') ? { type: 'custom' } : { type: 'line', source: 'src-' + id },
      moveLayer: (id: string, before: string) => {
        const rest = order.filter((other) => other !== id)
        order = [...rest.slice(0, rest.indexOf(before)), id, ...rest.slice(rest.indexOf(before))]
      },
      on: (_: string, hear: () => void) => heard.add(hear),
      off: (_: string, hear: () => void) => heard.delete(hear),
    } as unknown as MapGL
    const stop = keepOnGround(map, 'src-stalls')
    expect(order).toEqual(['roads', 'stalls', 'model', 'unbc-floor-main-0', 'path'])
    order = ['roads', 'model', 'unbc-floor-main-0', 'path', 'stalls']
    for (const hear of heard) hear()
    expect(order).toEqual(['roads', 'stalls', 'model', 'unbc-floor-main-0', 'path'])
    stop()
    expect(heard.size).toBe(0)
  })
})

describe('lines drawn after a floor', () => {
  it('meet no tile sides until the frame is done, and the next frame has them again', () => {
    const heard: (() => void)[] = []
    const terrain = { getSkirtLength: (zoom: number) => zoom * 2 }
    const map = { terrain, once: (_: string, hear: () => void) => heard.push(hear) } as unknown as MapGL
    for (let frame = 0; frame < 3; frame++) {
      expect(terrain.getSkirtLength(17)).toBe(34)
      // One for each floor on screen.
      dropTileSides(map)
      dropTileSides(map)
      expect(terrain.getSkirtLength(17)).toBe(0)
      expect(heard).toHaveLength(1)
      heard.pop()!()
    }
    expect(terrain.getSkirtLength(17)).toBe(34)
    expect(() => dropTileSides({ ...map, terrain: null } as unknown as MapGL)).not.toThrow()
  })
})

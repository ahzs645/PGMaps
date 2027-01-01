import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import type { TerrainSource } from '../types'
import {
  regionalAskAtom,
  regionalAskOf,
  regionalHeldAtom,
  regionalLoadAtom,
  regionalLoaderAtom,
  type RegionalLoader,
} from './regionalGround'

const ROADS = [-122.8, 53.9, -122.79, 53.91] as const
const source = { kind: 'regional' } as unknown as TerrainSource

/** A loader recording each box asked; `refuse` names boxes it fails with that message. */
function loader(refuse: (box: readonly number[]) => string | null = () => null) {
  const asked: (readonly number[])[] = []
  const value: RegionalLoader = {
    load: (box) => {
      asked.push(box)
      const message = refuse(box)
      if (message) return Promise.reject(Error(message))
      return Promise.resolve({
        metadata: {
          bounds: [box[0], box[1], box[2], box[3]] as [number, number, number, number],
          resolutionM: 30,
          name: 'Regional DEM',
        },
        source,
      })
    },
  }
  return { value, asked }
}

const registryWith = (value: RegionalLoader) => testRegistry({ initialValues: [[regionalLoaderAtom, value]] })

describe('regional ground', () => {
  it('loads past the roads once, and a box the ground held covers reads nothing', async () => {
    const { value, asked } = loader()
    const registry = registryWith(value)
    registry.set(regionalAskAtom, regionalAskOf(ROADS))
    expect(await settledValue(registry, regionalLoadAtom)).toBeNull()
    expect(asked).toHaveLength(1)
    expect(asked[0][0]).toBeLessThan(ROADS[0])
    expect(registry.get(regionalHeldAtom)?.box).toEqual(asked[0])
    registry.set(regionalAskAtom, regionalAskOf([-122.799, 53.901, -122.791, 53.909]))
    expect(await settledValue(registry, regionalLoadAtom)).toBeNull()
    expect(asked).toHaveLength(1)
  })

  it('falls back to the roads’ own box and says when even that is too wide', async () => {
    const wide = loader((box) => (box[0] < ROADS[0] ? 'maximum 64 tiles' : null))
    const registry = registryWith(wide.value)
    registry.set(regionalAskAtom, regionalAskOf(ROADS))
    expect(await settledValue(registry, regionalLoadAtom)).toBeNull()
    expect(wide.asked.at(-1)).toEqual(ROADS)

    const none = loader(() => 'maximum 64 tiles')
    const failing = registryWith(none.value)
    const ask = regionalAskOf(ROADS)!
    failing.set(regionalAskAtom, ask)
    expect(await settledValue(failing, regionalLoadAtom)).toEqual({
      message: 'The roads span more ground than the regional DEM loads at once (64 tiles).',
      tried: ask.key,
    })
    expect(failing.get(regionalHeldAtom)).toBeNull()
  })

  it('an ask with the same rounded corners starts nothing new', () => {
    const registry = registryWith(loader().value)
    registry.set(regionalAskAtom, regionalAskOf(ROADS))
    const first = registry.get(regionalAskAtom)
    registry.set(regionalAskAtom, regionalAskOf([...ROADS]))
    expect(registry.get(regionalAskAtom)).toBe(first)
  })
})

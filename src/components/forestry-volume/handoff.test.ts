import { beforeEach, describe, expect, it } from 'vitest'
import { handOffArea, takeHandedArea } from './handoff'

const shape: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [
    [
      [-122.8, 53.9],
      [-122.79, 53.9],
      [-122.79, 53.91],
      [-122.8, 53.9],
    ],
  ],
}
const store = new Map<string, string>()

describe('handing a drawn area to the timber volume page', () => {
  beforeEach(() => {
    store.clear()
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    } as Storage
  })

  it('is taken once, and only while fresh', () => {
    handOffArea({ name: 'Drawn area 1', shape }, 1_000)
    expect(takeHandedArea(2_000)).toEqual({ name: 'Drawn area 1', shape })
    expect(takeHandedArea(2_000)).toBeNull()
    handOffArea({ name: 'Old', shape }, 0)
    expect(takeHandedArea(11 * 60 * 1000)).toBeNull()
  })

  it('ignores anything that is not a polygon', () => {
    store.set('pgmaps-timber-volume-handoff', JSON.stringify({ name: 'x', shape: { type: 'Point' }, at: 0 }))
    expect(takeHandedArea(1)).toBeNull()
    store.set('pgmaps-timber-volume-handoff', '{not json')
    expect(takeHandedArea(1)).toBeNull()
  })
})

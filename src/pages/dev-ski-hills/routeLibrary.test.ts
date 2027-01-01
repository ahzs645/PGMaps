import { describe, expect, it } from 'vitest'
import { createLibraryStore, memoryBackend } from '@/lib/library/store'
import { skiRouteItem } from './routeLibrary'

const route = {
  hill: 'Hart Highlands',
  hillId: 'hart',
  start: 'Summit',
  finish: 'Base',
  line: [
    [-122.70001234, 53.9, 1010],
    [-122.701, 53.901, 960],
    [-122.702, 53.902, 900],
  ],
  colour: '#7c3aed',
}

describe('a planned ski route in the library', () => {
  it('is saved once as a route, named for the hill and its ends', async () => {
    let i = 0
    const store = createLibraryStore(memoryBackend(), { now: () => '2026-12-19T00:00:00.000Z', newId: () => `x${++i}` })
    const [saved] = await store.save([skiRouteItem(route)], { dedupe: true })
    expect(saved.item).toMatchObject({
      kind: 'route',
      title: 'Hart Highlands: Summit to Base',
      tags: ['ski', 'hart'],
      colour: '#7c3aed',
      source: { name: 'Ski hills route planner' },
    })
    expect(saved.item.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [-122.70001, 53.9],
        [-122.701, 53.901],
        [-122.702, 53.902],
      ],
    })
    const [again] = await store.save([skiRouteItem(route)], { dedupe: true })
    expect(again.existing).toBe(true)
    expect(again.item.id).toBe(saved.item.id)
  })
})

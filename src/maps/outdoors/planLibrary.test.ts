import { describe, expect, it } from 'vitest'
import { createLibraryStore, memoryBackend } from '@/lib/library/store'
import { addItemsToPlan, planItems } from './planLibrary'
import { createEmptyPlan, type OutdoorsPlan } from './plan'

const plan: OutdoorsPlan = {
  ...createEmptyPlan(),
  name: 'Elk',
  waypoints: [{ id: 'w', name: 'Camp', kind: 'camp', lng: -122.5, lat: 54.1, notes: 'Flat' }],
  routes: [
    {
      id: 'r',
      name: 'Spur',
      kind: 'access-route',
      coordinates: [
        [-122.5, 54.1],
        [-122.49, 54.11],
      ],
    },
  ],
  areas: [
    {
      id: 'a',
      name: 'Closure',
      kind: 'closure',
      rings: [
        [
          [-122.6, 54],
          [-122.55, 54],
          [-122.55, 54.05],
          [-122.6, 54],
        ],
      ],
    },
  ],
}

describe('the plan and the library', () => {
  it('saves plan items and opens them again as the same kinds, without duplicates', async () => {
    let i = 0
    const store = createLibraryStore(memoryBackend(), { now: () => '2026-12-19T00:00:00.000Z', newId: () => `x${++i}` })
    const saved = await store.save(planItems(plan))
    expect(saved.map((s) => [s.item.kind, s.item.tags])).toEqual([
      ['waypoint', ['camp']],
      ['route', ['access-route']],
      ['area', ['closure']],
    ])
    const items = saved.map((s) => s.item)
    const opened = addItemsToPlan(createEmptyPlan(), items)
    expect(opened.added).toBe(3)
    expect(opened.plan.waypoints[0]).toMatchObject({ name: 'Camp', kind: 'camp', notes: 'Flat' })
    expect(opened.plan.routes[0].kind).toBe('access-route')
    expect(opened.plan.areas[0].kind).toBe('closure')
    expect(addItemsToPlan(opened.plan, items)).toMatchObject({ added: 0, skipped: 3 })
  })
})

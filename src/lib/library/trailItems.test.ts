import { expect, it } from 'vitest'
import { createLibraryStore, memoryBackend } from './store'
import { ALL_TRAILS, hasTrails, toggleViewpointTags, trailRows, trailShapeTags, viewpointAt } from './trailItems'

it('uses the same search and labels for saved trails and viewpoints on both clients', async () => {
  let id = 0
  const store = createLibraryStore(memoryBackend(), { newId: () => 'saved' + ++id, now: () => '2026-12-27T00:00:00Z' })
  const [{ item: path }, { item: lookout }, { item: stop }] = await store.save([
    {
      kind: 'track',
      title: 'Pine ridge',
      tags: ['walk', 'Loop'],
      geometry: {
        type: 'LineString',
        coordinates: [
          [-122, 54],
          [-122.02, 54.01],
        ],
      },
    },
    viewpointAt([-122, 54], 'Ridge lookout'),
    { kind: 'waypoint', title: 'Lunch', geometry: { type: 'Point', coordinates: [-122.02, 54.01] } },
  ])
  const original = (await store.records()).items
  expect(hasTrails(original)).toBe(true)
  expect(hasTrails([lookout, stop])).toBe(false)
  expect(trailRows(original, '', ALL_TRAILS).map((r) => r.item.id)).toEqual([path.id])
  expect(trailRows(original, 'ridge', 'Loop')).toHaveLength(1)
  expect(trailRows(original, 'pine', 'Viewpoints')).toEqual([])
  expect(trailRows(original, '', 'Viewpoints').map((r) => r.item.id)).toEqual([lookout.id])
  await store.update(path.id, { tags: trailShapeTags(path.tags, 'Out and back') })
  await store.update(lookout.id, { tags: toggleViewpointTags(lookout) })
  await store.update(stop.id, { tags: toggleViewpointTags(stop) })
  const changed = (await store.records()).items
  const [row] = trailRows(changed, 'pine', 'Out and back')
  expect(row.item.geometry).toEqual(path.geometry)
  expect(trailShapeTags(row.item.tags, '')).toEqual(['walk'])
  expect(trailRows(changed, '', 'Viewpoints').map((r) => r.item.id)).toEqual([stop.id])
})

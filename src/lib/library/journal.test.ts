import { describe, expect, it } from 'vitest'
import { itemsToGeoJson, itemsToGpx } from './files'
import { contentHash } from './hash'
import { readItem, readVisits, type LibraryItemInput } from './model'
import { listToShare } from './privacy'
import { queryItems } from './query'
import { listShareFile, planListImport, readSharedList, shareList } from './share'
import { createLibraryStore, memoryBackend } from './store'
import { PRIVATE_COPY } from '../share/privacy'
import { readShareFile } from '../share/envelope'

function library() {
  let tick = 0
  const backend = memoryBackend()
  const store = createLibraryStore(backend, {
    now: () => new Date(Date.UTC(2026, 6, 1, 0, 0, tick++)).toISOString(),
    newId: () => 'id' + tick++,
  })
  return { store, backend }
}
const lake = (lng = -122.7): LibraryItemInput => ({
  kind: 'waypoint',
  title: 'Fawn Lake',
  notes: 'Boat launch',
  geometry: { type: 'Point', coordinates: [lng, 53.9] },
})

describe('journal', () => {
  it('keeps repeat visits newest first without changing what the item shares', async () => {
    const { store } = library()
    const [{ item }] = await store.save([lake()])
    await store.checkIn(item.id, 'Loons on the east bay')
    await store.checkIn(item.id, 'Iced over', '2026-01-05T18:00:00.000Z')
    const seen = (await store.get(item.id))!
    expect(seen.visits!.map((v) => v.note)).toEqual(['Loons on the east bay', 'Iced over'])
    expect(seen.contentHash).toBe(item.contentHash)
    expect(queryItems([seen], { text: 'loons' })).toHaveLength(1)
    // Through storage and back, and through an edit.
    expect(readItem(JSON.parse(JSON.stringify(seen)), contentHash)).toEqual(seen)
    expect((await store.update(item.id, { title: 'Fawn' })).visits).toHaveLength(2)
    expect((await store.removeVisit(item.id, seen.visits![0].at)).visits).toHaveLength(1)
  })

  it('is in no link, file or export, private or not', async () => {
    const { store } = library()
    const [{ item }] = await store.save([lake()])
    await store.checkIn(item.id, 'SECRET SPOT')
    const list = await store.createList('Lakes', { itemIds: [item.id] })
    const records = await store.records()
    for (const privacy of [undefined, { ...PRIVATE_COPY, places: 'all' as const }]) {
      const { list: copy, items, shareId } = listToShare(list, records, 'share1', privacy)
      expect(items).toHaveLength(1)
      const link = shareList(copy, { items }, shareId)
      const file = listShareFile(copy, { items }, shareId)
      expect(JSON.stringify(readShareFile(file.text))).not.toMatch(/SECRET|visits/)
      expect(JSON.stringify(link)).not.toContain('SECRET')
      expect(JSON.stringify(itemsToGeoJson(items)) + itemsToGpx(items)).not.toMatch(/SECRET|visits/)
    }
  })

  it('follows a place the sender of a list corrected', async () => {
    const { store } = library()
    const sender = library().store
    const send = async (input: LibraryItemInput) => {
      const [{ item }] = await sender.save([input])
      const list = await sender.createList('Lakes', { itemIds: [item.id] })
      const file = listShareFile(list, { items: [item] }, 'sharedlakes')
      return readSharedList(readShareFile(file.text))
    }
    const first = await store.importList(planListImport(await store.records(), await send(lake())))
    await store.checkIn(first.itemIds[0], 'Good camp')
    const second = await store.importList(planListImport(await store.records(), await send(lake(-122.701))))
    expect(second.id).toBe(first.id)
    expect(second.itemIds[0]).not.toBe(first.itemIds[0])
    expect((await store.get(second.itemIds[0]))!.visits!.map((v) => v.note)).toEqual(['Good camp'])
    // Somewhere else with the same name is not the same place.
    const third = await store.importList(planListImport(await store.records(), await send(lake(-121))))
    expect((await store.get(third.itemIds[0]))!.visits).toBeUndefined()
  })

  it('reads damaged journals without trusting them', () => {
    expect(readVisits('x')).toEqual([])
    expect(readVisits([null, { at: 'yesterday' }, { at: '2026-01-01T00:00:00.000Z', note: 5 }])).toEqual([
      { at: '2026-01-01T00:00:00.000Z', note: '' },
    ])
  })
})

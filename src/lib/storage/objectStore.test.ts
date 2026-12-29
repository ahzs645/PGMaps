import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { inObjectStore } from './objectStore'

const place = { database: 'object-store-test', store: 'things' }

describe('inObjectStore', () => {
  it('keeps a value and reads it back, by request or by function', async () => {
    await inObjectStore(place, 'readwrite', (store) => store.put({ size: 3 }, 'a'))
    expect(await inObjectStore(place, 'readonly', (store) => store.get('a'))).toEqual({ size: 3 })
    const both = await inObjectStore(place, 'readonly', (store) => {
      const a = store.get('a')
      const b = store.get('b')
      return () => [a.result, b.result]
    })
    expect(both).toEqual([{ size: 3 }, undefined])
  })

  it('stores objects under their own key when told where it is', async () => {
    const files = { database: 'object-store-keyed', store: 'files', keyPath: 'key' }
    await inObjectStore(files, 'readwrite', (store) => store.put({ key: 'x', name: 'X' }))
    expect(await inObjectStore(files, 'readonly', (store) => store.getAll())).toEqual([{ key: 'x', name: 'X' }])
  })

  it('rejects a value the browser cannot store, and still works afterwards', async () => {
    await expect(inObjectStore(place, 'readwrite', (store) => store.put(() => 1, 'f'))).rejects.toThrow()
    expect(await inObjectStore(place, 'readonly', (store) => store.get('f'))).toBeUndefined()
  })

  it('rejects when the write is aborted, as a full disk does, rather than never answering', async () => {
    const write = inObjectStore({ ...place, refused: 'Not kept.' }, 'readwrite', (store) => {
      const request = store.put(1, 'late')
      store.transaction.abort()
      return request
    })
    await expect(write).rejects.toThrow('Not kept.')
  })
})

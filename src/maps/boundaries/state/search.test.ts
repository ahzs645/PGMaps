import { AsyncResult } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { lastRead } from '@/lib/state/results'
import { fakeWorkers, testRegistry, tick } from '@/lib/state/testing'
import type { BoundarySearchAsk } from '../boundarySearchProtocol'
import {
  NO_FILTERS,
  searchAttemptAtom,
  searchFacetsAtom,
  searchPageAtom,
  searchStateAtom,
  searchWorkerAtom,
} from './search'

const page = (total: number) => ({ total, page: 0, pageCount: 1, layers: [], items: [] })

function open() {
  const workers = fakeWorkers()
  const registry = testRegistry({ initialValues: [[searchWorkerAtom, { start: workers.start }]] })
  const release = [registry.mount(searchFacetsAtom), registry.mount(searchPageAtom)]
  const sent = () => (workers.made[0]?.sent ?? []) as Array<BoundarySearchAsk & { id: number }>
  return {
    registry,
    workers,
    sent,
    type: (query: string) => registry.set(searchStateAtom, { query, options: NO_FILTERS, page: 0 }),
    shown: () => lastRead(registry.get(searchPageAtom)),
    leave: () => release.forEach((stop) => stop()),
  }
}

describe('boundary search', () => {
  it('starts no worker until the search is used', async () => {
    const { registry, workers } = open()
    await tick()
    expect(workers.made).toHaveLength(0)
    registry.set(searchAttemptAtom, 1)
    await tick()
    expect(workers.made).toHaveLength(1)
  })

  it('asks for one page and keeps it while the next is found', async () => {
    const { registry, workers, sent, type, shown } = open()
    registry.set(searchAttemptAtom, 1)
    type('ne')
    await tick()
    expect(sent().map((ask) => ask.type)).toEqual(['open', 'page'])
    workers.made[0].answer({ id: sent()[0].id, type: 'open', facets: [] })
    expect(sent()[1]).toMatchObject({ type: 'page', query: 'ne', page: 0 })
    workers.made[0].answer({ id: sent()[1].id, type: 'page', result: page(7) })
    await tick()
    expect(shown()).toMatchObject({ data: { total: 7 }, loading: false })

    type('nec')
    await tick()
    expect(shown()).toMatchObject({ data: { total: 7 }, loading: true })
    type('nech')
    await tick()
    const [older, newer] = sent().slice(-2)
    // An answer to a key typed over is dropped, whenever it comes.
    workers.made[0].answer({ id: newer.id, type: 'page', result: page(1) })
    workers.made[0].answer({ id: older.id, type: 'page', result: page(5) })
    await tick()
    expect(shown()).toMatchObject({ data: { total: 1 }, loading: false })
  })

  it('asks for nothing with one letter', async () => {
    const { registry, workers, sent, type } = open()
    registry.set(searchAttemptAtom, 1)
    await tick()
    workers.made[0].answer({ id: sent()[0].id, type: 'open', facets: [] })
    type('n')
    await tick()
    expect(sent()).toHaveLength(1)
  })

  it('says why the catalogue did not load, and reads it again on a retry', async () => {
    const { registry, workers, sent } = open()
    registry.set(searchAttemptAtom, 1)
    await tick()
    workers.made[0].answer({ id: sent()[0].id, type: 'error', error: 'No network.' })
    await tick()
    expect(lastRead(registry.get(searchFacetsAtom)).error).toBe('No network.')
    registry.set(searchAttemptAtom, 2)
    await tick()
    expect(sent()).toHaveLength(2)
    workers.made[0].answer({ id: sent()[1].id, type: 'open', facets: [] })
    await tick()
    expect(AsyncResult.isSuccess(registry.get(searchFacetsAtom))).toBe(true)
  })

  it('stops the worker when the page is left', async () => {
    const { registry, workers, leave } = open()
    registry.set(searchAttemptAtom, 1)
    await tick()
    leave()
    registry.dispose()
    await tick()
    expect(workers.made[0].terminated).toBe(true)
  })
})

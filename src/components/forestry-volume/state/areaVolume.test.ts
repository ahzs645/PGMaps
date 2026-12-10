import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Shape } from '@/lib/geo/albersOverlay'
import { testRegistry } from '@/lib/state/testing'

type Reader = (
  shape: Shape,
  fetch: (url: string, init?: RequestInit) => Promise<Response>,
  options: { signal?: AbortSignal; onPage?: (count: number) => void },
) => Promise<{ features: unknown[]; truncated: boolean }>
const read = vi.hoisted(() => ({ current: null as Reader | null }))
vi.mock('@/lib/forestry/timberVolume/vriArea', () => ({
  readVriForArea: (...args: Parameters<Reader>) => read.current!(...args),
}))

const { vriAreaReadAtom } = await import('./areaVolume')
type State = import('./areaVolume').VriReadState

const shape: Shape = {
  type: 'Polygon',
  coordinates: [
    [
      [-122, 54],
      [-121.9, 54],
      [-121.9, 54.1],
      [-122, 54],
    ],
  ],
}

const until = (done: () => boolean) =>
  new Promise<void>((resolve) => {
    const check = () => (done() ? resolve() : setTimeout(check, 2))
    check()
  })

/** Every state the atom shows, from writing `ask` on. */
function watch(registry: ReturnType<typeof testRegistry>, atom: ReturnType<typeof vriAreaReadAtom>) {
  const seen: State[] = []
  const release = registry.mount(atom)
  const stop = registry.subscribe(atom, (result) => {
    const value = Option.getOrUndefined(AsyncResult.value(result))
    if (value && seen.at(-1) !== value) seen.push(value)
  })
  return { seen, close: () => (stop(), release()) }
}

afterEach(() => {
  read.current = null
})

describe('the VRI read of an area', () => {
  it('reads through the Fetch service, counts pages and ends with the stands', async () => {
    const fetch = vi.fn(async () => new Response('{}'))
    read.current = async (_shape, givenFetch, { onPage }) => {
      await givenFetch('https://example.test/wfs')
      const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
      await tick()
      onPage?.(2)
      await tick()
      onPage?.(5)
      await tick()
      return { features: [{ id: 1 }, { id: 2 }], truncated: false }
    }
    const registry = testRegistry({ fetch })
    const atom = vriAreaReadAtom()
    const { seen, close } = watch(registry, atom)
    registry.set(atom, { shape, key: 'a|0' })
    await until(() => seen.at(-1)?.loading === false)
    close()
    expect(fetch).toHaveBeenCalledWith('https://example.test/wfs')
    expect(seen.map((s) => s.count)).toEqual([0, 2, 5, 2])
    expect(seen.at(-1)).toMatchObject({ key: 'a|0', loading: false, error: null, count: 2 })
    expect(seen.at(-1)!.value!.features).toHaveLength(2)
  })

  it("names a failed read's reason", async () => {
    read.current = async () => {
      throw new Error('DataBC answered 503.')
    }
    const registry = testRegistry()
    const atom = vriAreaReadAtom()
    const { seen, close } = watch(registry, atom)
    registry.set(atom, { shape, key: 'a|0' })
    await until(() => seen.at(-1)?.loading === false)
    close()
    expect(seen.at(-1)).toMatchObject({ key: 'a|0', value: null, error: 'DataBC answered 503.', loading: false })
  })

  it('aborts a read a newer area supersedes, and one the reader resets', async () => {
    const signals: AbortSignal[] = []
    read.current = (_shape, _fetch, { signal }) => {
      signals.push(signal!)
      return new Promise(() => {})
    }
    const registry = testRegistry()
    const atom = vriAreaReadAtom()
    const { seen, close } = watch(registry, atom)
    registry.set(atom, { shape, key: 'a|0' })
    await until(() => signals.length === 1)
    registry.set(atom, { shape, key: 'b|0' })
    await until(() => signals.length === 2)
    expect(signals[0].aborted).toBe(true)
    expect(seen.at(-1)).toMatchObject({ key: 'b|0', loading: true })
    registry.set(atom, Atom.Reset)
    expect(signals[1].aborted).toBe(true)
    close()
  })

  it('gives each reader its own read', async () => {
    read.current = async () => ({ features: [], truncated: false })
    const registry = testRegistry()
    const one = vriAreaReadAtom()
    const two = vriAreaReadAtom()
    const a = watch(registry, one)
    const b = watch(registry, two)
    registry.set(one, { shape, key: 'one|0' })
    await until(() => a.seen.at(-1)?.loading === false)
    expect(b.seen).toEqual([])
    a.close()
    b.close()
  })
})

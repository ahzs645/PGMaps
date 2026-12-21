import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import type { RasterWindow } from '@/lib/rasterSources/window'
import { testRegistry } from '@/lib/state/testing'
import { biomassReadAtom, rasterReadsAtom, windowReaderAtom, type WindowReader } from './reads'

const bounds = [-122, 54, -121.9, 54.1] as [number, number, number, number]
const windowNamed = (name: string) => ({ name }) as unknown as RasterWindow

const until = (done: () => boolean) =>
  new Promise<void>((resolve) => {
    const check = () => (done() ? resolve() : setTimeout(check, 2))
    check()
  })

function seenOf<A, E>(registry: ReturnType<typeof testRegistry>, atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>) {
  const seen: A[] = []
  const release = registry.mount(atom)
  const stop = registry.subscribe(atom, (result) => {
    const value = Option.getOrUndefined(AsyncResult.value(result))
    if (value !== undefined && seen.at(-1) !== value) seen.push(value)
  })
  return { seen, close: () => (stop(), release()) }
}

describe('the biomass read', () => {
  it('reads the year asked under the area, then ends', async () => {
    const asked: unknown[] = []
    const reader: WindowReader = {
      read: async (source, box) => {
        asked.push([source, box])
        return [windowNamed('cci')]
      },
    }
    const registry = testRegistry({ initialValues: [[windowReaderAtom, reader]] })
    const { seen, close } = seenOf(registry, biomassReadAtom)
    registry.set(biomassReadAtom, { key: 'a|2024', bounds, year: 2024 })
    await until(() => seen.at(-1)?.loading === false)
    close()
    expect(asked).toEqual([[{ kind: 'biomass', year: 2024 }, bounds]])
    expect(seen[0]).toEqual({ key: 'a|2024', value: null, error: null, loading: true })
    expect(seen.at(-1)).toEqual({ key: 'a|2024', value: [windowNamed('cci')], error: null, loading: false })
  })

  it('names a failed read, and aborts one a newer year supersedes', async () => {
    const signals: AbortSignal[] = []
    const reader: WindowReader = {
      read: (source, _box, signal) => {
        signals.push(signal)
        return source.kind === 'biomass' && source.year === 2020
          ? new Promise(() => {})
          : Promise.reject(new Error('CEDA refused the page.'))
      },
    }
    const registry = testRegistry({ initialValues: [[windowReaderAtom, reader]] })
    const { seen, close } = seenOf(registry, biomassReadAtom)
    registry.set(biomassReadAtom, { key: 'a|2020', bounds, year: 2020 })
    await until(() => signals.length === 1)
    registry.set(biomassReadAtom, { key: 'a|2024', bounds, year: 2024 })
    await until(() => seen.at(-1)?.loading === false)
    close()
    expect(signals[0].aborted).toBe(true)
    expect(seen.at(-1)).toEqual({ key: 'a|2024', value: null, error: 'CEDA refused the page.', loading: false })
  })
})

describe('the brought rasters', () => {
  it('reads each side by side and reports each as it ends', async () => {
    const release: Record<string, () => void> = {}
    const reader: WindowReader = {
      read: (source) =>
        new Promise((resolve, reject) => {
          if (source.kind !== 'files') return reject(new Error('not a file'))
          release[source.name] = () =>
            source.name === 'bad.tif' ? reject(new Error('Not a GeoTIFF.')) : resolve([windowNamed(source.name)])
        }),
    }
    const registry = testRegistry({ initialValues: [[windowReaderAtom, reader]] })
    const { seen, close } = seenOf(registry, rasterReadsAtom)
    registry.set(rasterReadsAtom, {
      key: 'a',
      bounds,
      rasters: [
        { id: 'r1', name: 'good.tif', files: [] },
        { id: 'r2', name: 'bad.tif', files: [] },
      ],
    })
    await until(() => Object.keys(release).length === 2)
    expect(seen.at(-1)!.r1.loading && seen.at(-1)!.r2.loading).toBe(true)
    release['bad.tif']()
    await until(() => seen.at(-1)?.r2.loading === false)
    expect(seen.at(-1)!.r1.loading).toBe(true)
    expect(seen.at(-1)!.r2).toEqual({ key: 'a', value: null, error: 'Not a GeoTIFF.', loading: false })
    release['good.tif']()
    await until(() => seen.at(-1)?.r1.loading === false)
    expect(seen.at(-1)!.r1.value).toEqual([windowNamed('good.tif')])
    close()
  })

  it('aborts every read in hand on reset', async () => {
    const signals: AbortSignal[] = []
    const reader: WindowReader = {
      read: (_s, _b, signal) => {
        signals.push(signal)
        return new Promise(() => {})
      },
    }
    const registry = testRegistry({ initialValues: [[windowReaderAtom, reader]] })
    const { close } = seenOf(registry, rasterReadsAtom)
    registry.set(rasterReadsAtom, {
      key: 'a',
      bounds,
      rasters: [
        { id: 'r1', name: 'one.tif', files: [] },
        { id: 'r2', name: 'two.tif', files: [] },
      ],
    })
    await until(() => signals.length === 2)
    registry.set(rasterReadsAtom, Atom.Reset)
    expect(signals.every((s) => s.aborted)).toBe(true)
    close()
  })
})

import { Atom } from 'effect/reactivity'
import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry, tick } from '@/lib/state/testing'
import type { ChmTileDates } from '@/lib/forestry/canopy/chmView'
import type { CanopyGrid } from '@/lib/forestry/canopy/metaChm'
import {
  canopyCorridorAtom,
  canopyDatesAskAtom,
  canopyDatesAtom,
  canopyReaderAtom,
  corridorReadAtom,
  type CanopyReader,
} from './canopy'

const stations = [
  { chainage: 0, coordinate: [-122.8, 53.9] as [number, number], bearing: 90 },
  { chainage: 100, coordinate: [-122.799, 53.9] as [number, number], bearing: 90 },
]

describe('canopy height reads', () => {
  it('reads the view’s imagery years once per view, and null when the table cannot be read', async () => {
    let reads = 0
    const reader: CanopyReader = {
      dates: () => {
        reads++
        return Promise.resolve({} as ChmTileDates)
      },
      corridor: () => Promise.reject(Error('unused')),
    }
    const registry = testRegistry({ initialValues: [[canopyReaderAtom, reader]] })
    expect(await settledValue(registry, canopyDatesAtom)).toBeNull()
    registry.set(canopyDatesAskAtom, { bounds: [-123, 53, -122, 54], key: 'a' })
    await settledValue(registry, canopyDatesAtom)
    registry.set(canopyDatesAskAtom, { bounds: [-123, 53, -122, 54], key: 'a' })
    await settledValue(registry, canopyDatesAtom)
    expect(reads).toBe(1)

    const failing = testRegistry({
      initialValues: [[canopyReaderAtom, { ...reader, dates: () => Promise.reject(Error('no table')) }]],
    })
    failing.set(canopyDatesAskAtom, { bounds: [-123, 53, -122, 54], key: 'a' })
    expect(await settledValue(failing, canopyDatesAtom)).toBeNull()
  })

  it('records a corridor read for its road, an error with its message, and nothing after an interruption', async () => {
    const failing: CanopyReader = {
      dates: () => Promise.resolve({} as ChmTileDates),
      corridor: () => Promise.reject(Error('403 from Source Cooperative')),
    }
    const registry = testRegistry({ initialValues: [[canopyReaderAtom, failing]] })
    registry.set(canopyCorridorAtom, { key: 'road-1', stations })
    expect(registry.get(corridorReadAtom)).toEqual({ status: 'loading', key: 'road-1' })
    await tick()
    expect(registry.get(corridorReadAtom)).toEqual({
      status: 'error',
      key: 'road-1',
      message: '403 from Source Cooperative',
    })

    let finish!: (grid: CanopyGrid) => void
    const slow: CanopyReader = {
      dates: () => Promise.resolve({} as ChmTileDates),
      corridor: () => new Promise((resolve) => (finish = resolve)),
    }
    const interrupted = testRegistry({ initialValues: [[canopyReaderAtom, slow]] })
    interrupted.set(canopyCorridorAtom, { key: 'road-1', stations })
    await tick()
    interrupted.set(canopyCorridorAtom, Atom.Interrupt)
    finish({ cellM: 1 } as CanopyGrid)
    await tick()
    expect(interrupted.get(corridorReadAtom)).toEqual({ status: 'loading', key: 'road-1' })
  })
})

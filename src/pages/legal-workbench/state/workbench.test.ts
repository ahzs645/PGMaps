import { describe, expect, it } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import { defaults } from '@/lib/legal/library'
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import { libraryAtom, libraryOpenAtom, packLibraryAtom, type PackLibrary } from './workbench'

const fake = (load: () => Promise<Pack[]>): PackLibrary => ({ load, install: async () => [] })

describe('the workbench’s library atoms', () => {
  it('read this browser’s library once, as the page opens, and keep it', async () => {
    let reads = 0
    const held = defaults.slice(0, 2)
    const registry = testRegistry({
      initialValues: [
        [packLibraryAtom, fake(async () => (reads++, held))],
        [libraryAtom, defaults],
      ],
    })
    expect(registry.get(libraryAtom)).toBe(defaults)
    expect(await settledValue(registry, libraryOpenAtom)).toEqual({})
    expect(registry.get(libraryAtom)).toBe(held)
    // A later change to the library (an install) does not read it again.
    registry.set(libraryAtom, defaults)
    expect(await settledValue(registry, libraryOpenAtom)).toEqual({})
    expect(reads).toBe(1)
  })

  it('keep the bundled releases and say why when this browser’s cannot be read', async () => {
    const registry = testRegistry({
      initialValues: [
        [packLibraryAtom, fake(() => Promise.reject(Error('IndexedDB is blocked')))],
        [libraryAtom, defaults],
      ],
    })
    expect(await settledValue(registry, libraryOpenAtom)).toEqual({ error: 'IndexedDB is blocked' })
    expect(registry.get(libraryAtom)).toBe(defaults)
  })

  it('refuse to read a library nobody gave', async () => {
    const registry = testRegistry()
    expect((await settledValue(registry, libraryOpenAtom)).error).toMatch(/No rule library was given/)
  })
})

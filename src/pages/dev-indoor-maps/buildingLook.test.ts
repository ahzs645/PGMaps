import { AtomRegistry } from 'effect/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildingLookAtom } from './state/buildingLook'

afterEach(() => vi.unstubAllGlobals())
const store = (kept: Record<string, string> = {}) =>
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept[key] ?? null,
    setItem: (key: string, value: string) => void (kept[key] = value),
  })

describe('The colours of the buildings', () => {
  it('start simple, and stay as they were chosen', () => {
    store()
    const first = AtomRegistry.make()
    expect(first.get(buildingLookAtom)).toBe('simple')
    first.set(buildingLookAtom, 'real')
    expect(first.get(buildingLookAtom)).toBe('real')
    expect(AtomRegistry.make().get(buildingLookAtom)).toBe('real')
  })

  it('can be chosen where nothing may be remembered', () => {
    vi.stubGlobal('localStorage', undefined)
    const registry = AtomRegistry.make()
    expect(registry.get(buildingLookAtom)).toBe('simple')
    registry.set(buildingLookAtom, 'real')
    expect(registry.get(buildingLookAtom)).toBe('real')
  })
})

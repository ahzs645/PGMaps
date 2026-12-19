import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_MAP_OPTIONS, type MapOptions } from './mapOptions'
import { useMapOptions } from './useMapOptions'

type Hook = ReturnType<typeof useMapOptions>

/** Hands each render's hook result to `onRender`. */
function Probe({
  storageKey,
  defaults,
  onRender,
}: {
  storageKey: string
  defaults?: Partial<MapOptions>
  onRender: (hook: Hook) => void
}) {
  onRender(useMapOptions(storageKey, defaults))
  return null
}

function mount(storageKey: string, defaults?: Partial<MapOptions>) {
  const seenRef: { current: Hook | null } = { current: null }
  const see = (hook: Hook) => {
    seenRef.current = hook
  }
  let renderer!: ReactTestRenderer
  act(() => {
    renderer = create(<Probe storageKey={storageKey} defaults={defaults} onRender={see} />)
  })
  return {
    get options() {
      return seenRef.current![0]
    },
    update: (patch: Partial<MapOptions>) => act(() => seenRef.current![1](patch)),
    reset: () => act(() => seenRef.current![2]()),
    rerender: (key: string, next?: Partial<MapOptions>) =>
      act(() => renderer.update(<Probe storageKey={key} defaults={next} onRender={see} />)),
    unmount: () => act(() => renderer.unmount()),
  }
}

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  return {
    items,
    getItem: vi.fn((key: string) => items.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void items.set(key, value)),
    removeItem: vi.fn((key: string) => void items.delete(key)),
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useMapOptions', () => {
  it('opens on the page defaults over the general ones and writes nothing until a change', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    const view = mount('pgmaps-test-map-options', { terrainAnalysis: 'slope', units: 'imperial' })
    expect(view.options).toEqual({ ...DEFAULT_MAP_OPTIONS, terrainAnalysis: 'slope', units: 'imperial' })
    expect(storage.setItem).not.toHaveBeenCalled()
    view.unmount()
  })

  it('reads a stored copy, keeps each change checked, and forgets it on reset', () => {
    const storage = memoryStorage({
      'pgmaps-test-map-options': JSON.stringify({ units: 'imperial', terrainOpacity: 7, aspects: ['S', 'S'] }),
    })
    vi.stubGlobal('localStorage', storage)
    const view = mount('pgmaps-test-map-options')
    expect(view.options).toMatchObject({ units: 'imperial', terrainOpacity: 1, aspects: ['S'] })

    view.update({ minSlope: 50, maxSlope: 30 })
    expect(view.options).toMatchObject({ minSlope: 30, maxSlope: 50, units: 'imperial' })
    expect(JSON.parse(storage.items.get('pgmaps-test-map-options')!)).toMatchObject({ minSlope: 30, maxSlope: 50 })

    view.reset()
    expect(view.options).toEqual(DEFAULT_MAP_OPTIONS)
    expect(storage.items.has('pgmaps-test-map-options')).toBe(false)
    view.unmount()
  })

  it('builds two changes in one handler on each other', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    const seenRef: { current: Hook | null } = { current: null }
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        <Probe
          storageKey="pgmaps-test-map-options"
          onRender={(hook) => {
            seenRef.current = hook
          }}
        />,
      )
    })
    act(() => {
      seenRef.current![1]({ units: 'imperial' })
      seenRef.current![1]({ contours: false })
    })
    expect(seenRef.current![0]).toMatchObject({ units: 'imperial', contours: false })
    act(() => renderer.unmount())
  })

  it('works when storage throws or is missing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {
        throw new Error('SecurityError')
      },
    })
    const view = mount('pgmaps-test-map-options')
    expect(view.options).toEqual(DEFAULT_MAP_OPTIONS)
    view.update({ terrainAnalysis: 'aspect' })
    expect(view.options.terrainAnalysis).toBe('aspect')
    view.reset()
    expect(view.options.terrainAnalysis).toBeNull()
    view.unmount()

    vi.stubGlobal('localStorage', undefined)
    const bare = mount('pgmaps-test-map-options')
    bare.update({ contours: false })
    expect(bare.options.contours).toBe(false)
    bare.unmount()
  })

  it('reads another key’s copy when the key changes', () => {
    vi.stubGlobal(
      'localStorage',
      memoryStorage({
        a: JSON.stringify({ units: 'imperial' }),
        b: JSON.stringify({ units: 'metric', contours: false }),
      }),
    )
    const view = mount('a')
    expect(view.options.units).toBe('imperial')
    view.rerender('b')
    expect(view.options).toMatchObject({ units: 'metric', contours: false })
    view.unmount()
  })
})

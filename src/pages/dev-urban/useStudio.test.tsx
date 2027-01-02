import { useLayoutEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { loadCivic, loadContext, loadRoofs } from './data'
import { useStudio } from './useStudio'
import type { ContextData, SiteBuilding } from './types'

vi.mock('./data', () => ({
  CIVIC_BOUNDS: [1, 2, 1.002, 2.002],
  ROOF_BOUNDS: [1, 2, 1.002, 2.002],
  loadRoofs: vi.fn(),
  loadDowntown: vi.fn(),
  loadCivic: vi.fn(),
  loadContext: vi.fn(),
}))

const block: SiteBuilding = {
  id: '1',
  name: 'Block A',
  geometry: siteRectangle([1.001, 2.001], 20, 12),
  floors: 4,
  heightM: null,
  source: 'Test',
  use: null,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

let state: ReturnType<typeof useStudio>
let renderer: ReactTestRenderer

function Probe({ context = false }: { context?: boolean }) {
  const current = useStudio(context)
  useLayoutEffect(() => {
    state = current
  }, [current])
  return null
}
async function mount(context = false) {
  await act(async () => {
    renderer = create(<Probe context={context} />)
  })
}

beforeEach(() => {
  vi.mocked(loadRoofs).mockResolvedValue([block])
})
afterEach(() => {
  act(() => renderer.unmount())
  vi.resetAllMocks()
})

describe('shared site editing', () => {
  it('reuses measured inventories through a floor-height edit, undo and redo', async () => {
    await mount()
    expect(state.study.proposed[0].footprintM2).toBeCloseTo(240, 4)
    const start = state.study
    act(() => {
      state.commit({ ...state.scenario, floorHeightM: 4 })
    })
    expect(state.study.proposed).toBe(start.proposed)
    expect(state.study.baseline).toBe(start.baseline)
    expect(state.study.floorHeightM).toBe(4)
    act(() => state.undo?.())
    expect(state.study).toBe(start)
    act(() => {
      state.commit({ ...state.scenario, proposed: state.scenario.proposed.map((b) => ({ ...b })) })
    })
    expect(state.undo).toBeUndefined()
    expect(state.redo).toBeDefined()
    act(() => state.redo?.())
    expect(state.study.floorHeightM).toBe(4)
  })

  it('keeps stale samples from replacing newer edits and clears both histories for a loaded project', async () => {
    const first = deferred<SiteBuilding[]>()
    vi.mocked(loadRoofs).mockReturnValueOnce(first.promise)
    await mount()
    expect(state.loading).toBe(true)
    await act(async () => {
      await state.example('empty')
    })
    await act(async () => first.resolve([block]))
    expect(state.loading).toBe(false)
    expect(state.study.baseline).toEqual([])
    act(() => {
      state.commit({ ...state.scenario, proposed: [block] })
    })
    const civic = deferred<SiteBuilding[]>()
    vi.mocked(loadCivic).mockReturnValueOnce(civic.promise)
    let result!: Promise<boolean>
    act(() => {
      result = state.example('civic')
    })
    act(() => state.replace({ ...state.scenario, floorHeightM: 6 }, true))
    await act(async () => civic.resolve([block]))
    expect(await result).toBe(false)
    expect(state.study.proposed).toHaveLength(1)
    expect(state.study.baseline).toHaveLength(0)
    expect(state.study.floorHeightM).toBe(6)
    expect(state.undo).toBeUndefined()
    expect(state.redo).toBeUndefined()
  })

  it('keeps the last valid study after a failed edit or example and clears stale errors on navigation', async () => {
    await mount()
    act(() => {
      state.commit({ ...state.scenario, floorHeightM: 3.5 })
    })
    const valid = state.study
    act(() => {
      expect(state.commit({ ...state.scenario, floorHeightM: 100 })).toBe(false)
    })
    expect(state.study).toBe(valid)
    expect(state.error).toContain('height')
    vi.mocked(loadCivic).mockRejectedValueOnce(Error('Offline'))
    await act(async () => {
      expect(await state.example('civic')).toBe(false)
    })
    expect(state.study).toBe(valid)
    expect(state.loading).toBe(false)
    expect(state.error).toBe('Offline')
    act(() => state.undo?.())
    expect(state.study.floorHeightM).toBe(3.2)
    expect(state.error).toBe('')
  })

  it('defers context for a street-only visit and accepts only the latest retry', async () => {
    await mount()
    expect(loadContext).not.toHaveBeenCalled()
    const first = deferred<Awaited<ReturnType<typeof loadContext>>>()
    const current = {} as ContextData
    vi.mocked(loadContext)
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValueOnce({ data: current, unavailable: ['parks'] })
    await act(async () => renderer.update(<Probe context />))
    await act(async () => state.retry())
    expect(state.unavailable).toContain('streets')
    await act(async () => state.retry())
    expect(state.unavailable).toEqual(['parks'])
    await act(async () => first.resolve({ data: {} as ContextData, unavailable: [] }))
    expect(state.context).toBe(current)
    expect(state.unavailable).toEqual(['parks'])
  })

  it('permits a new design after the starting data fails', async () => {
    vi.mocked(loadRoofs).mockRejectedValueOnce(Error('No roofs'))
    await mount()
    expect(state.loading).toBe(false)
    expect(state.error).toContain('No roofs')
    act(() => {
      state.commit({ ...state.scenario, proposed: [block] })
    })
    expect(state.study.proposed[0].name).toBe('Block A')
    expect(state.error).toBe('')
  })
})

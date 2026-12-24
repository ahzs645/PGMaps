import { act, useEffect } from 'react'
import { create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import type { MiniAppManifest } from '@/lib/mapApps/miniApp'
import { buildLoopSearch, type Point } from '@/lib/mapApps/trailLoopGraph'
import { useLoopPlanner, type LoopPlanner } from './useLoopPlanner'

function loopRequest({ request }: LoopPlanner) {
  if (!request || 'to' in request) throw Error('Expected a loop request')
  return request
}

function withPlanner(
  test: (planner: () => LoopPlanner, search: ReturnType<typeof buildLoopSearch>, show: () => void) => void,
) {
  const origin: Point = [0, 0]
  const search = buildLoopSearch(
    [
      { name: 'East', direction: 0, path: [origin, [0.002, 0], [0.002, 0.002], [0, 0.002], origin] },
      { name: 'West', direction: 0, path: [origin, [-0.002, 0], [-0.002, -0.002], [0, -0.002], origin] },
    ],
    origin,
    1000,
  )
  const manifest: MiniAppManifest = {
    id: 'trails',
    format: 'pgmaps-minimap-v2',
    title: 'Trails',
    description: '',
    attribution: '',
    bounds: [-1, -1, 1, 1],
    layers: [
      { id: 'trails', label: 'Trails', geometry: 'line', color: '#123456', count: 2, visible: true, hiking: true },
    ],
  }
  const show = vi.fn()
  let planner!: LoopPlanner
  let root!: ReactTestRenderer
  function Probe() {
    const current = useLoopPlanner(
      manifest,
      [],
      () => {
        throw Error('Unexpected read')
      },
      async () => origin,
      show,
    )
    useEffect(() => {
      planner = current
    }, [current])
    return null
  }
  act(() => {
    root = create(<Probe />)
  })
  act(() => planner.change(1))
  try {
    test(() => planner, search, show)
  } finally {
    act(() => root.unmount())
  }
}

it('allows multiple exclusions and restores the selected option even when the last loop is blocked', () => {
  withPlanner((p, search) => {
    const options = search()
    act(() => p().plan())
    act(() => loopRequest(p()).finish({ search, options }))
    expect(p().choices).toHaveLength(2)
    act(() => p().choose('1'))
    expect(p().loop).toBe(options[1])
    function pick() {
      const point = p().loop!.path[1]
      act(() => {
        p().tap(point, 16)
      })
      expect(p().selected).toBeDefined()
    }
    pick()
    act(() => p().cancelSelection())
    expect(p().excluded).toHaveLength(0)
    pick()
    act(() => p().exclude())
    expect(p().choices).toHaveLength(1)
    expect(p().loop).toEqual(options[0])
    pick()
    act(() => p().exclude())
    expect(p().noMatch).toBe(true)
    expect(p().loop).toBeUndefined()
    expect(p().excluded).toHaveLength(2)
    act(() => p().undo())
    expect(p().loop).toEqual(options[0])
    act(() => p().undo())
    expect(p().loop).toEqual(options[1])
    expect(p().index).toBe(1)
    expect(p().request).toBeUndefined()
    pick()
    act(() => p().exclude())
    act(() => p().startAt({ point: [0, 0], name: 'Parking' }))
    expect(p().from?.name).toBe('Parking')
    expect(p().excluded).toHaveLength(0)
    expect(p().choices).toHaveLength(0)
    expect(p().loop).toBeUndefined()
  })
})

it('replans once after a drag, keeping required and blocked trails across targets and failed searches', () => {
  vi.useFakeTimers()
  try {
    withPlanner((p, search) => {
      const run = Object.assign(vi.fn(search), { sections: search.sections })
      const settle = () =>
        act(() => {
          vi.advanceTimersByTime(250)
        })
      act(() => p().setOpen(true))
      act(() => p().plan())
      act(() => loopRequest(p()).finish({ search: run, options: search() }))
      const [east, west] = search.sections()
      act(() => {
        p().tap(east.path[1], 16)
      })
      act(() => p().exclude())
      act(() => {
        p().tap(west.path[1], 16)
      })
      act(() => p().include())
      const preview = p().loop
      expect(preview?.names).toEqual(['West'])
      run.mockClear()
      act(() => p().change(2))
      act(() => {
        vi.advanceTimersByTime(140)
      })
      act(() => p().change(3))
      act(() => {
        vi.advanceTimersByTime(140)
      })
      expect(p().updating).toBe(true)
      expect(p().loop).toBe(preview)
      expect(run).not.toHaveBeenCalled()
      settle()
      expect(run).toHaveBeenCalledExactlyOnceWith([east], [west], 3000)
      expect(p().noMatch).toBe(true)
      expect(p().picking).toBe(false)
      expect(p().request).toBeUndefined()
      expect(p().editSummary).toBe('1 included · 1 excluded')
      act(() => p().setOpen(false))
      act(() => p().setOpen(true))
      act(() => p().chooseTarget('time'))
      act(() => p().change(15))
      settle()
      expect(run).toHaveBeenLastCalledWith([east], [west], 1000)
      expect(p().loop).toEqual(preview)
      expect(p().updating).toBe(false)
      act(() => p().chooseTarget('distance'))
      settle()
      expect(p().value).toBe(3)
      expect(p().noMatch).toBe(true)
      act(() => p().change(1))
      settle()
      expect(p().loop).toEqual(preview)
      act(() => p().undo())
      expect(p().included).toHaveLength(0)
      expect(p().excluded).toEqual([east])
      expect(p().loop?.names).toEqual(['West'])
      act(() => p().change(2))
      act(() => p().clear())
      run.mockClear()
      settle()
      expect(run).not.toHaveBeenCalled()
      expect(p().loop).toBeUndefined()
    })
  } finally {
    vi.useRealTimers()
  }
})

it('recovers an empty plan without edits and keeps a narrow web slider open while recalculating', () => {
  vi.useFakeTimers()
  try {
    withPlanner((p, search, show) => {
      vi.mocked(show).mockImplementation(() => 'close')
      act(() => p().setOpen(true))
      act(() => p().change(3))
      expect(p().request).toBeUndefined()
      act(() => p().plan())
      act(() => loopRequest(p()).finish({ search, options: [] }))
      expect(p().noMatch).toBe(true)
      expect(p().canUndo).toBe(false)
      act(() => p().change(1))
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(p().choices).toHaveLength(2)
      expect(p().open).toBe(true)
      expect(p().request).toBeUndefined()
    })
  } finally {
    vi.useRealTimers()
  }
})

it('picks a trail before searching and supports removing a requirement or undoing an impossible combination', () => {
  withPlanner((p, search) => {
    act(() => p().setOpen(true))
    act(() => {
      p().tap([0.002, 0.001], 16)
    })
    expect(loopRequest(p()).pickOnly).toBe(true)
    act(() => loopRequest(p()).finish({ search, options: [] }))
    expect(p().selected?.name).toBe('East')
    expect(p().canExclude).toBe(false)
    act(() => p().include())
    expect(p().loop?.names).toEqual(['East'])
    act(() => {
      p().tap([-0.002, -0.001], 16)
    })
    expect(p().selected?.name).toBe('West')
    expect(p().request).toBeUndefined()
    act(() => p().include())
    expect(p().noMatch).toBe(true)
    expect(p().included).toHaveLength(2)
    act(() => p().undo())
    expect(p().loop?.names).toEqual(['East'])
    act(() => {
      p().tap([0.002, 0.001], 16)
    })
    expect(p().marked).toBe(true)
    act(() => p().remove())
    expect(p().included).toHaveLength(0)
    expect(p().choices).toHaveLength(2)
    act(() => p().undo())
    expect(p().included).toHaveLength(1)
    act(() => p().undo())
    expect(p().loop).toBeUndefined()
    expect(p().noMatch).toBe(false)
  })
})

it('keeps the map picker on one graph, handles misses and restores the original choice', () => {
  withPlanner((p, search) => {
    act(() => p().setOpen(true))
    act(() => p().pickOnMap())
    act(() => loopRequest(p()).finish({ search, options: [] }))
    expect(p().picking).toBe(true)
    expect(p().open).toBe(false)
    act(() => {
      p().tap([0.001, 0.001], 16)
    })
    expect(p().error).toMatch(/hiking trail/)
    act(() => {
      p().tap([-0.002, -0.001], 16)
    })
    expect(p().error).toBe('')
    expect(p().request).toBeUndefined()
    act(() => p().include())
    expect(p().loop?.names).toEqual(['West'])
    expect(p().picking).toBe(false)
    act(() => p().clear())
    act(() => p().plan())
    act(() => loopRequest(p()).finish({ search, options: search() }))
    const first = p().loop!
    const other = search()[1]
    act(() => {
      p().tap(other.path[1], 16)
    })
    act(() => p().include())
    expect(p().loop).toEqual(other)
    act(() => p().undo())
    expect(p().loop).toEqual(first)
  })
})

it('plans a route between two places: taps set them, options sort and switch, and changing a place starts over', () => {
  withPlanner((p, _search, show) => {
    const route = (names: string[], path: Point[], metres: number, climb: number) => ({
      names,
      path,
      metres,
      climb,
      descent: climb,
      minutes: metres / 50 + climb / 2,
      startDistance: 0,
      endDistance: 0,
    })
    const hill = route(
      ['Hill'],
      [
        [0, 0],
        [0.01, 0],
        [0.02, 0],
      ],
      1300,
      90,
    )
    const lake = route(
      ['Lake'],
      [
        [0, 0],
        [0.01, -0.005],
        [0.02, 0],
      ],
      1700,
      10,
    )
    act(() => p().setOpen(true))
    act(() => p().chooseMode('route'))
    expect(p().missing).toBe('end')
    act(() => p().chooseStart('place'))
    expect(p().placing).toBe('start')
    act(() => p().cancelPlacing())
    expect(p().start).toBe('here')
    act(() => p().chooseStart('place'))
    act(() => p().place({ point: [0, 0], name: 'Parking' }))
    expect(p().placing).toBeUndefined()
    act(() => p().choosePlace('end'))
    act(() => p().place({ point: [0.02, 0], name: 'Lake' }))
    expect(p().missing).toBeUndefined()
    act(() => p().findRoutes())
    const request = p().request!
    if (!('to' in request)) throw Error('Expected a route request')
    expect(request.to).toEqual([0.02, 0])
    const forks = vi.fn(() => [])
    act(() => request.finish({ routes: [hill, lake], forks }))
    expect(p().route).toMatchObject(hill)
    expect(show).toHaveBeenLastCalledWith({ path: [[0, 0], ...hill.path, [0.02, 0]] })
    act(() => p().chooseSort('climb'))
    expect(p().routes.map((r) => r.names[0])).toEqual(['Lake', 'Hill'])
    expect(p().route).toMatchObject(hill)
    let hit = false
    act(() => {
      hit = p().tap([0.01, -0.005], 15)
    })
    expect(hit).toBe(true)
    expect(p().route).toMatchObject(lake)
    expect(p().walk()).toMatchObject({ kind: 'route', path: lake.path })
    expect(p().loop).toBeUndefined()
    act(() => p().goTo({ point: [0.03, 0], name: 'Elsewhere' }))
    expect(p().route).toBeUndefined()
    expect(p().routes).toEqual([])
    expect(p().from?.name).toBe('Parking')
    act(() => p().chooseMode('loop'))
    expect(p().to).toBeUndefined()
  })
})

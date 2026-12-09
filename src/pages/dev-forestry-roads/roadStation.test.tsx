import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { memoWithLatestHandlers } from '@/lib/memoWithLatestHandlers'
import {
  createStationScope,
  RoadStationProvider,
  StationValue,
  useLiveStation,
  useShownSection,
  useStationReader,
} from './roadStation'
import { createStationStore } from './stationStore'
import type { RoadStation } from './types'

describe('the sidebar station', () => {
  it('falls back to the workspace station without the page providers', () => {
    function Reader() {
      const live = useLiveStation({ station: 40 })
      const read = useStationReader({ station: 40 })
      return <output data-live={live} data-read={read()} />
    }
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<Reader />)
    })
    expect(renderer.root.findByType('output').props).toMatchObject({ 'data-live': 40, 'data-read': 40 })
  })

  it('updates what shows the station while the memoized sidebar around it skips the render', () => {
    const sidebarRenders: number[] = []
    const reads: number[] = []
    // The workspace's own station stays NaN, as the page hands it to the sidebar.
    const workspace = { station: Number.NaN }
    const Sidebar = memoWithLatestHandlers(
      function Sidebar(props: { workspace: { station: number } }) {
        sidebarRenders.push(1)
        const read = useStationReader(props.workspace)
        return (
          <>
            <StationValue workspace={props.workspace}>{(station) => <output>{station}</output>}</StationValue>
            <button onClick={() => reads.push(read())} />
          </>
        )
      },
      { bags: ['workspace'] },
    )
    function Page({ children }: { children?: ReactNode }) {
      const [station, setStation] = useState(10)
      // As the page: a stable reader of the committed station.
      const committed = useRef(station)
      useLayoutEffect(() => {
        committed.current = station
      }, [station])
      const read = useCallback(() => committed.current, [])
      return (
        <RoadStationProvider station={station} read={read}>
          <input onChange={(event) => setStation(Number(event.target.value))} />
          <Sidebar workspace={{ ...workspace }} />
          {children}
        </RoadStationProvider>
      )
    }
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<Page />)
    })
    expect(renderer.root.findByType('output').children).toEqual(['10'])
    act(() => renderer.root.findByType('input').props.onChange({ target: { value: '30' } }))
    expect(renderer.root.findByType('output').children).toEqual(['30'])
    expect(sidebarRenders).toHaveLength(1)
    act(() => renderer.root.findByType('button').props.onClick())
    expect(reads).toEqual([30])
  })
})

describe('the page station scope', () => {
  const stations = [0, 20, 40].map((chainage) => ({ chainage }) as RoadStation)
  type View = { selected: number; station: number; at: RoadStation | undefined }
  const Scope = createStationScope<View>('TestStation')
  const nearest = (selected: number) =>
    stations.reduce((a, b) => (Math.abs(b.chainage - selected) < Math.abs(a.chainage - selected) ? b : a))

  function setup() {
    const store = createStationStore(0)
    // Who rendered, in order (a push, as the lint allows inside a component).
    const rendered: string[] = []
    const renders = () => ({
      page: rendered.filter((n) => n === 'page').length,
      still: rendered.filter((n) => n === 'still').length,
      view: rendered.filter((n) => n === 'view').length,
      plan: rendered.filter((n) => n === 'plan').length,
    })
    const viewRef: { current: View | null } = { current: null }
    const view = (selected: number): View => {
      const at = nearest(selected)
      return { selected, at, station: at.chainage }
    }
    function Still() {
      rendered.push('still')
      return null
    }
    function PlanPart() {
      rendered.push('plan')
      const at = useShownSection({}, stations)
      return <span data-plan={at?.chainage} />
    }
    function SidebarPart() {
      return <StationValue workspace={{}}>{(station) => <i data-sidebar={station} />}</StationValue>
    }
    function Page() {
      rendered.push('page')
      return (
        <Scope.Root store={store} view={view} viewRef={viewRef}>
          <Still />
          <PlanPart />
          <SidebarPart />
          <Scope.View>
            {({ selected, station }) => {
              rendered.push('view')
              return <output data-selected={selected} data-station={station} />
            }}
          </Scope.View>
        </Scope.Root>
      )
    }
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<Page />)
    })
    return { store, renders, viewRef, renderer }
  }

  it('re-renders only what shows the station when it moves', () => {
    const { store, renders, viewRef, renderer } = setup()
    expect(renders()).toEqual({ page: 1, still: 1, view: 1, plan: 1 })
    act(() => store.set(22))
    expect(renderer.root.findByType('output').props).toMatchObject({ 'data-selected': 22, 'data-station': 20 })
    expect(renderer.root.findByType('span').props['data-plan']).toBe(20)
    expect(renderer.root.findByType('i').props['data-sidebar']).toBe(20)
    // The page and the part that does not show the station stay put.
    expect(renders()).toMatchObject({ page: 1, still: 1, view: 2, plan: 2 })
    expect(viewRef.current).toMatchObject({ selected: 22, station: 20 })
  })

  it('leaves a pane given its own station on that station', () => {
    function OwnPlan() {
      const at = useShownSection({ station: 39 }, stations)
      return <span data-plan={at?.chainage} />
    }
    const store = createStationStore(0)
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        <Scope.Root
          store={store}
          view={(selected) => ({ selected, at: undefined, station: selected })}
          viewRef={{ current: null }}
        >
          <OwnPlan />
        </Scope.Root>,
      )
    })
    expect(renderer.root.findByType('span').props['data-plan']).toBe(40)
  })
})

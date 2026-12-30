import { readFileSync } from 'node:fs'
import { RegistryContext } from '@effect/atom-react'
import { createRef, useImperativeHandle } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import {
  lineAcknowledgedAtom,
  lineConditionAtom,
  linePinsAtom,
  linePlansAtom,
  lineStepAtom,
  lineTowerAtom,
  resumeAtom,
} from './state/visit'
import { buildTwin, type TwinData } from './twin/sites'
import { TwinProvider, useTwin, type TwinState } from './twin/store'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const twin = buildTwin({
  shuswap: read('./twin/data/shuswap.json'),
  coldwater: read('./twin/data/coldwater.json'),
  shelley: read('./twin/data/shelley.json'),
  study: read('./prince-george.json'),
  sample: read('./lidar-sample.json'),
  history: read('./fire-history.json'),
  structures: read('./twin/data/structures.json'),
  robson: read('./twin/data/robson.json'),
  land: read('./twin/data/land.json'),
  storms: read('./twin/data/storms.json'),
  forecast: read('./twin/data/forecast.json'),
  images: {},
} as TwinData)

it('restores saved firebreaks and a paused clock only for the site just left', () => {
  const registry = testRegistry()
  const ref = createRef<TwinState>()
  function Probe() {
    const state = useTwin()
    useImperativeHandle(ref, () => state, [state])
    return null
  }
  const replay = (condition: string) => (
    <RegistryContext.Provider value={registry}>
      <MemoryRouter
        initialEntries={[`/dev/corridor?condition=${condition}&mode=simulate`]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <TwinProvider twin={twin}>
          <Probe />
        </TwinProvider>
      </MemoryRouter>
    </RegistryContext.Provider>
  )
  const state = () => ref.current!
  let view!: ReactTestRenderer
  vi.stubGlobal('window', { setInterval, clearInterval })
  vi.stubGlobal('document', { hidden: true })
  try {
    act(() => {
      view = create(replay('fire-5l072'))
    })
    act(() => {
      state().setBranch('B')
      state().setTime(24)
    })
    act(() => state().intervene('firebreak'))
    const save = { name: 'Fire line', site: state().site.id, items: state().items }
    expect(save.items).toMatchObject([{ kind: 'firebreak', at: 24 }])
    act(() => {
      state().setSaved([save])
      state().setPlaying(true)
    })
    // A ticking clock stays local until this scene unmounts.
    expect(registry.get(resumeAtom)).toBeNull()
    act(() => view.update(<div />))
    expect(ref.current).toBeNull()
    act(() => view.update(replay('fire-5l072')))
    expect(state()).toMatchObject({ branch: 'B', time: 24, playing: false, saved: [save], items: save.items })
    act(() => state().intervene('firebreak'))
    expect(new Set(state().items.map(({ id }) => id)).size).toBe(2)

    act(() => view.update(<div />))
    act(() => view.update(replay('river')))
    expect(state()).toMatchObject({ time: 0, playing: false, items: [] })
    act(() => state().startOver())
    act(() => view.update(<div />))
    act(() => view.update(replay('fire-5l072')))
    expect(state()).toMatchObject({ branch: 'A', time: 0, items: [], saved: [] })
  } finally {
    act(() => view?.unmount())
    registry.dispose()
    vi.unstubAllGlobals()
  }
})

it('keeps a pinned mission, selection and clock on their own transmission line for one visit', () => {
  const registry = testRegistry()
  const fresh = testRegistry()
  const line = 'mcbride'
  const pg = 'prince-george'
  const mission = { method: 'Field inspection', time: '14:00' }
  try {
    registry.set(linePinsAtom(line), ['fire'])
    registry.set(lineConditionAtom(line), 'fire')
    registry.set(lineAcknowledgedAtom(line), ['fire'])
    registry.set(linePlansAtom(line), { fire: mission })
    registry.set(lineStepAtom(line), 96)
    registry.set(lineTowerAtom(pg), 3)
    registry.set(lineStepAtom(pg), 0)
    expect(registry.get(linePlansAtom(pg))).toEqual({})
    expect(registry.get(linePinsAtom(pg))).toEqual([])
    expect(registry.get(lineAcknowledgedAtom(pg))).toEqual([])
    expect(registry.get(lineConditionAtom(pg))).toBeNull()
    expect(registry.get(lineStepAtom(pg))).toBe(0)

    const [pin] = registry.get(linePinsAtom(line))
    expect(registry.get(lineConditionAtom(line))).toBe(pin)
    expect(registry.get(linePlansAtom(line))[pin]).toEqual(mission)
    expect(registry.get(lineAcknowledgedAtom(line))).toContain(pin)
    expect(registry.get(lineTowerAtom(line))).toBeNull()
    expect(registry.get(lineStepAtom(line))).toBe(96)
    expect(fresh.get(linePinsAtom(line))).toEqual([])
    expect(fresh.get(linePlansAtom(line))).toEqual({})
    expect(fresh.get(lineStepAtom(line))).toBeNull()
    expect(fresh.get(lineTowerAtom(pg))).toBeNull()
  } finally {
    registry.dispose()
    fresh.dispose()
  }
})

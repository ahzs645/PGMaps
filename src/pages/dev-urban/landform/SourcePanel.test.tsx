import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SelectField } from '@/components/ui/form-field'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { useSurface } from './SourcePanel'
import { loadSurface, type Surface } from './sources'
import { ROOF_BOUNDS } from '../data'
import type { BBox } from '../types'

vi.mock('./sources', async (original) => ({
  ...(await original<typeof import('./sources')>()),
  loadSurface: vi.fn(),
}))
provideWindowTimers()

const first: BBox = [-122.75, 53.9, -122.74, 53.91]
const second: BBox = [-122.8, 53.9, -122.78, 53.92]

function Probe({ bounds, active = true }: { bounds: BBox; active?: boolean }) {
  const { surface, sourcePanel } = useSurface(active, bounds)
  return <div data-name={surface?.name}>{sourcePanel}</div>
}

let app: ReactTestRenderer
function begin() {
  act(() => {
    app = create(<Probe bounds={first} />)
  })
  const select = app.root.findByType(SelectField)
  act(() => {
    select.props.onChange({ target: { value: 'regional' } })
  })
}
const current = () => app.root.findAllByType('div')[0].props['data-name']
const trigger = (name: string) =>
  act(() => {
    app.root
      .findAllByType('button')
      .find((btn) => btn.children.includes(name))!
      .props.onClick()
  })
const regional = (name: string): Surface => ({
  kind: 'regional',
  name,
  source: { elevationAt: () => 72 },
  datum: 'test metres',
  spacing: 10,
})

afterEach(() => {
  act(() => app.unmount())
  vi.mocked(loadSurface).mockReset()
})

describe('Terrain source lifecycle', () => {
  it('invalidates obsolete fetches and never paints an old extent or an implicit synthetic fallback', async () => {
    const loads: { signal: AbortSignal; resolve: (result: Surface) => void }[] = []
    vi.mocked(loadSurface).mockImplementation(
      (_bounds, signal) => new Promise((resolve) => loads.push({ signal, resolve })),
    )
    begin()
    expect(current()).toBeUndefined()
    act(() => {
      app.update(<Probe bounds={second} />)
    })
    expect(loads[0].signal.aborted).toBe(true)
    await act(async () => loads[0].resolve(regional('obsolete')))
    expect(current()).toBeUndefined()
    await act(async () => loads[1].resolve(regional('selected')))
    expect(current()).toBe('selected')
    act(() => {
      app.update(<Probe bounds={first} />)
    })
    expect(current()).toBeUndefined()
    act(() => {
      app.update(<Probe bounds={first} active={false} />)
    })
    expect(loads[2].signal.aborted).toBe(true)
    expect(loads).toHaveLength(3)
  })
  it('cancels on request and retries only when the user asks', async () => {
    vi.mocked(loadSurface)
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(regional('recovered'))
    begin()
    const signal = vi.mocked(loadSurface).mock.calls[0][1]
    trigger('Cancel')
    expect(signal.aborted).toBe(true)
    expect(current()).toBeUndefined()
    expect(loadSurface).toHaveBeenCalledTimes(1)
    await act(async () => {
      trigger('Retry')
    })
    expect(current()).toBe('recovered')
    expect(loadSurface).toHaveBeenCalledTimes(2)
  })
  it('shows the plot medians and says so when the automatic LiDAR fails, then retries it', async () => {
    const lidar: Surface = { ...regional('1 m tile'), kind: 'lidar', spacing: 1 }
    const plots: Surface = { ...regional('50 m plots'), kind: 'plots', spacing: 50 }
    let offline = true
    vi.mocked(loadSurface).mockImplementation(async ({ kind }) => {
      if (kind !== 'lidar') return plots
      if (offline) throw Error('The tile is offline.')
      return lidar
    })
    await act(async () => {
      app = create(<Probe bounds={ROOF_BOUNDS} />)
    })
    expect(current()).toBe('50 m plots')
    expect(app.root.findByType(SelectField).props.value).toBe('plots')
    expect(JSON.stringify(app.toJSON())).toContain('The tile is offline.')
    offline = false
    await act(async () => trigger('Retry'))
    expect(current()).toBe('1 m tile')
    expect(app.root.findByType(SelectField).props.value).toBe('lidar')
  })
  it('keeps the error of a LiDAR source the person chose', async () => {
    vi.mocked(loadSurface).mockRejectedValue(Error('The tile is offline.'))
    begin()
    await act(async () => app.root.findByType(SelectField).props.onChange({ target: { value: 'lidar' } }))
    act(() => app.update(<Probe bounds={ROOF_BOUNDS} />))
    expect(current()).toBeUndefined()
    expect(app.root.findByType(SelectField).props.value).toBe('lidar')
  })
})
